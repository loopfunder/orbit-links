// End-to-end gate runs against real git repositories built in a temp folder,
// the way CI uses it: a merge commit whose first parent is base, a name-status
// listing written to a file, and the gate CLI reading the repository as data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const fixture = path => JSON.parse(readFileSync(new URL('../../../' + path, import.meta.url)));

const GATE = join(dirname(fileURLToPath(import.meta.url)), '..', 'gate.mjs');
const ORBIT = join(dirname(fileURLToPath(import.meta.url)), '..', 'orbit.mjs');
const FINAL = join(dirname(fileURLToPath(import.meta.url)), '..', 'final.mjs');

const hasGit = process.env.ORBIT_LINKS_NO_GIT !== '1' && spawnSync('git', ['--version']).status === 0;

const project = {
  slug: 'test-project',
  check_name: 'desk-check',
  slots: [{ pattern: '^orbits/(?<item>o[0-9]{3})\\.json$', item_id: '{item}', max_bytes: 8192 }],
  protected: ['tools/**', '.github/**', 'desk/**', 'package.json'],
};

const GOOD_ORBIT = fixture('test/fixtures/o002.json');
const BASE_ORBIT = fixture('test/fixtures/o001.json');
const spec = fixture('desk/items/o001.json').spec;
const O002_ITEM = fixture('desk/items/o002.json');

function makeRepo(prChange, proj = project) {
  const root = mkdtempSync(join(tmpdir(), 'desk-gate-'));
  const repo = join(root, 'repo');
  mkdirSync(repo);
  const env = {
    ...process.env,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.invalid',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.invalid',
  };
  const git = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
  git('init', '-q', '-b', 'main', '--template=');
  mkdirSync(join(repo, 'orbits'));
  writeFileSync(join(repo, 'orbits', 'o001.json'), JSON.stringify(BASE_ORBIT));
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  git('checkout', '-q', '-b', 'pr');
  prChange(repo, git);
  git('add', '-A');
  git('commit', '-q', '-m', 'pr');
  git('checkout', '-q', '--detach', 'main');
  git('merge', '-q', '--no-ff', '-m', 'merge', 'pr');
  const scratch = join(root, 'scratch');
  mkdirSync(scratch);
  writeFileSync(join(scratch, 'name-status.z'), execFileSync('git', ['diff', '--name-status', '-z', '--no-renames', 'HEAD^1', 'HEAD'], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] }));
  writeFileSync(join(root, 'project.json'), JSON.stringify(proj));
  return { root, repo, scratch };
}

function runGate({ root, repo, scratch }, title, facts = {}) {
  const r = spawnSync(process.execPath, [GATE, '--repo', join(repo, '.git'), '--name-status', join(scratch, 'name-status.z'), '--project', join(root, 'project.json'), '--out', scratch], {
    env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR ?? tmpdir(), HOME: root, ...(title === undefined ? {} : { PR_TITLE: title }), ...facts },
    encoding: 'utf8',
  });
  return r;
}

// The two steps after the gate, as the workflow runs them: the orbit step only
// when the gate passed, the verdict step always.
function runRest({ root, scratch }, gateStatus, { existing, specs } = {}) {
  const opts = { env: { PATH: process.env.PATH }, encoding: 'utf8' };
  const baseOrbits = join(root, 'base-orbits');
  const baseSpecs = join(root, 'base-specs');
  mkdirSync(baseOrbits, { recursive: true });
  mkdirSync(baseSpecs, { recursive: true });
  for (const [name, text] of Object.entries(existing ?? { 'o001.json': JSON.stringify(BASE_ORBIT) })) {
    writeFileSync(join(baseOrbits, name), text);
  }
  for (const [name, text] of Object.entries(specs ?? { 'o001.json': JSON.stringify({ item_id: 'o001', slot_path: 'orbits/o001.json', spec }), 'o002.json': JSON.stringify(O002_ITEM) })) {
    writeFileSync(join(baseSpecs, name), text);
  }
  const orbit =
    gateStatus === 0
      ? spawnSync(process.execPath, [ORBIT, '--gate', join(scratch, 'gate.json'), '--existing', baseOrbits, '--specs', baseSpecs, '--out', scratch], opts)
      : null;
  const final = spawnSync(process.execPath, [FINAL, '--out', scratch, '--stage', 'orbit'], opts);
  return { orbit, final };
}

test('real git: a single added orbit passes gate and is extracted as data', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'orbits', 'o002.json'), '{"id":"o002"}'));
  try {
    const r = runGate(ctx, 'o002');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^GATE OK: orbits\/o002\.json -> o002/m);
    assert.equal(readFileSync(join(ctx.scratch, 'submission.json'), 'utf8'), '{"id":"o002"}');
    const gate = JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8'));
    assert.equal(gate.item_id, 'o002');
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a symlink in the slot is rejected', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const ctx = makeRepo((repo) => symlinkSync('/etc/passwd', join(repo, 'orbits', 'o002.json')));
  try {
    const r = runGate(ctx, 'o002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*regular file/m);
    assert.equal(existsSync(join(ctx.scratch, 'submission.json')), false);
    const v = JSON.parse(readFileSync(join(ctx.scratch, 'verdict.json'), 'utf8'));
    assert.equal(v.accepted, false);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: modifying an existing orbit is rejected', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'orbits', 'o001.json'), '{"id":"o001","x":1}'));
  try {
    const r = runGate(ctx, 'o001');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*must be added/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a file name with a command substitution is rejected and nothing runs', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'orbits', '$(touch PWNED).json'), '{}'));
  try {
    const r = runGate(ctx, 'o002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*path/m);
    assert.equal(existsSync(join(ctx.root, 'PWNED')), false);
    assert.equal(existsSync(join(ctx.scratch, 'PWNED')), false);
    assert.equal(r.stdout.trim().split('\n').filter((l) => l.startsWith('REJECTED')).length, 1);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: two files are rejected', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const ctx = makeRepo((repo) => {
    writeFileSync(join(repo, 'orbits', 'o002.json'), '{}');
    writeFileSync(join(repo, 'package.json'), '{}');
  });
  try {
    const r = runGate(ctx, 'o002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*exactly one file/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('gate CLI fails closed when the title is missing', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'orbits', 'o002.json'), '{}'));
  try {
    const r = runGate(ctx, undefined);
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: /m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

// Removals by the desk.
const DESK_BOT_ID = '363262555';
const withBot = { ...project, desk_bot_id: Number(DESK_BOT_ID) };
const deskEnv = () => ({ PR_AUTHOR_ID: DESK_BOT_ID, PR_HEAD_REPO: 'loopfunder/orbit-links', PR_BASE_REPO: 'loopfunder/orbit-links', PR_HEAD_REF: 'desk/remove-o001-0a1b2c3d' });
const removeO001 = (repo) => rmSync(join(repo, 'orbits', 'o001.json'));

test('real git: a removal by the desk is accepted end to end (gate, orbit step, verdict)', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const ctx = makeRepo(removeO001, withBot);
  try {
    const r = runGate(ctx, 'remove o001', deskEnv());
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^GATE OK: removal of orbits\/o001\.json -> o001$/m);
    const gate = JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8'));
    assert.equal(gate.kind, 'remove');
    assert.equal(gate.path, 'orbits/o001.json');
    assert.equal(gate.item_id, 'o001');
    assert.equal(gate.file, undefined, 'nothing is extracted for a removal');
    assert.equal(existsSync(join(ctx.scratch, 'submission.json')), false);
    const { orbit, final } = runRest(ctx, r.status);
    assert.equal(orbit.status, 0, orbit.stdout + orbit.stderr);
    assert.match(orbit.stdout, /^ACCEPTED: removal of orbits\/o001\.json by the desk$/m);
    const v = JSON.parse(readFileSync(join(ctx.scratch, 'verdict.json'), 'utf8'));
    assert.deepEqual([v.stage, v.accepted, v.kind], ['orbit', true, 'remove']);
    assert.equal(final.status, 0, final.stdout + final.stderr);
    assert.match(final.stdout, /^ACCEPTED: o001$/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a removal fails the check when any one condition fails', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const cases = [
    ['wrong author id', withBot, { PR_AUTHOR_ID: '1' }, /author/],
    ['missing desk_bot_id', project, {}, /desk_bot_id/],
    ['a fork as head', withBot, { PR_HEAD_REPO: 'mallory/orbit-links' }, /head repository/],
    ['a branch not starting with desk/remove-', withBot, { PR_HEAD_REF: 'remove-o001' }, /branch/],
    ['facts missing from env', withBot, { PR_AUTHOR_ID: undefined, PR_HEAD_REPO: undefined, PR_BASE_REPO: undefined, PR_HEAD_REF: undefined }, /author/],
    ['a malformed author id', withBot, { PR_AUTHOR_ID: `${DESK_BOT_ID}\n::error::forged` }, /author/],
    ['a malformed branch', withBot, { PR_HEAD_REF: 'desk/remove-$(touch PWNED)' }, /branch/],
  ];
  for (const [name, proj, override, reason] of cases) {
    const ctx = makeRepo(removeO001, proj);
    try {
      const env = { ...deskEnv(), ...override };
      for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
      const r = runGate(ctx, 'o001', env);
      assert.notEqual(r.status, 0, name);
      assert.match(r.stdout, reason, name);
      assert.equal(r.stdout.trim().split('\n').filter((l) => l.startsWith('REJECTED')).length, 1, name);
      assert.ok(!/^::/m.test(r.stdout), `${name}: no workflow command can be started from the output`);
      assert.equal(existsSync(join(ctx.scratch, 'gate.json')), false, name);
      assert.equal(existsSync(join(ctx.root, 'PWNED')), false);
      const { final } = runRest(ctx, r.status);
      assert.notEqual(final.status, 0, name);
      assert.match(final.stdout, /^REJECTED: /m);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: two deleted files, a deleted non-slot file, and a delete plus an add are rejected', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const cases = [
    ['two deleted files', (repo) => (writeFileSync(join(repo, 'orbits', 'o002.json'), '{}'), null), (repo) => (rmSync(join(repo, 'orbits', 'o001.json')), rmSync(join(repo, 'orbits', 'o002.json'))), /exactly one file/],
    ['a deleted file outside a slot', (repo) => writeFileSync(join(repo, 'NOTES.md'), 'x'), (repo) => rmSync(join(repo, 'NOTES.md')), /not a slot/],
    ['a delete plus an add', null, (repo) => (rmSync(join(repo, 'orbits', 'o001.json')), writeFileSync(join(repo, 'orbits', 'o002.json'), '{}')), /exactly one file/],
  ];
  for (const [name, extraBase, change, reason] of cases) {
    const ctx = makeRepo((repo, git) => {
      if (extraBase) {
        extraBase(repo);
        git('add', '-A');
        git('commit', '-q', '-m', 'more base');
        git('checkout', '-q', 'main');
        git('merge', '-q', '--ff-only', 'pr');
        git('checkout', '-q', 'pr');
      }
      change(repo);
    }, withBot);
    try {
      const r = runGate(ctx, 'o001', deskEnv());
      assert.notEqual(r.status, 0, name);
      assert.match(r.stdout, reason, name);
      const { final } = runRest(ctx, r.status);
      assert.notEqual(final.status, 0, name);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: an ordinary added orbit passes end to end (gate, orbit check, final)', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const text = JSON.stringify(GOOD_ORBIT);
  for (const facts of [{}, deskEnv(), { PR_AUTHOR_ID: 'junk', PR_HEAD_REPO: 'mallory/fork', PR_BASE_REPO: '', PR_HEAD_REF: 'main' }]) {
    const ctx = makeRepo((repo) => writeFileSync(join(repo, 'orbits', 'o002.json'), text), withBot);
    try {
      const r = runGate(ctx, 'o002', facts);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /^GATE OK: orbits\/o002\.json -> o002/m);
      assert.equal(JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8')).kind, 'add');
      const rest = runRest(ctx, r.status);
      assert.equal(rest.orbit.status, 0, rest.orbit.stdout + rest.orbit.stderr);
      assert.match(rest.orbit.stdout, /^ACCEPTED: o002 \(field=ecliptic-north-02, nights=6, dets=7,/m);
      assert.equal(rest.final.status, 0, rest.final.stdout + rest.final.stderr);
      assert.match(rest.final.stdout, /^ACCEPTED: o002$/m);
      // and the title rule still applies
      const bad = runGate(ctx, 'o003', facts);
      assert.notEqual(bad.status, 0);
      assert.match(bad.stdout, /title/);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: a relabelled copy of a merged orbit passes the gate but fails the check', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const original = BASE_ORBIT;
  const copy = { ...original, id: 'o002', title: 'Relabelled orbit' };
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'orbits', 'o002.json'), JSON.stringify(copy)));
  try {
    const r = runGate(ctx, 'o002');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const { orbit, final } = runRest(ctx, r.status, { existing: { 'o001.json': JSON.stringify(original) }, specs: { 'o001.json': JSON.stringify({item_id:'o001',slot_path:'orbits/o001.json',spec}), 'o002.json': JSON.stringify({...O002_ITEM,spec}) } });
    assert.notEqual(orbit.status, 0, orbit.stdout);
    assert.match(orbit.stdout, /^REJECTED: .*orbits\/o001\.json/m);
    assert.notEqual(final.status, 0);
    assert.match(final.stdout, /^REJECTED: .*orbits\/o001\.json/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('the orbit step refuses a gate.json of an unknown kind', () => {
  const root = mkdtempSync(join(dirname(ORBIT), '..', '..', 'scratch-orbit-'));
  try {
    for (const gate of [{ kind: 'weird', item_id: 'o001' }, { kind: 'remove', item_id: 'o001' }, { kind: 'remove', path: 'orbits/o001.json' }]) {
      writeFileSync(join(root, 'gate.json'), JSON.stringify(gate));
      const r = spawnSync(process.execPath, [ORBIT, '--gate', join(root, 'gate.json'), '--out', root], { env: { PATH: process.env.PATH }, encoding: 'utf8' });
      assert.notEqual(r.status, 0, JSON.stringify(gate));
      assert.match(r.stdout, /^REJECTED: /m);
      assert.equal(JSON.parse(readFileSync(join(root, 'verdict.json'), 'utf8')).accepted, false);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('real git: the same western slot admits a full recovery and rejects its 19-day fragment', {
  skip: !hasGit || !existsSync(new URL('../../../witnesses/o004.json', import.meta.url)),
}, () => {
  const full = fixture('witnesses/o004.json');
  const short = { ...full, detections: full.detections.slice(0, -1) };
  const specs = Object.fromEntries(['o001', 'o004'].map(id =>
    [id + '.json', JSON.stringify(fixture('desk/items/' + id + '.json'))]));
  for (const [piece, expectedStatus, expectedMessage] of [
    [full, 0, /ACCEPTED: o004/],
    [short, 1, /submit 6–64 detections; found 5/],
  ]) {
    const ctx = makeRepo(repo => writeFileSync(join(repo, 'orbits/o004.json'), JSON.stringify(piece)));
    try {
      const gate = runGate(ctx, 'o004');
      assert.equal(gate.status, 0, gate.stdout + gate.stderr);
      const { orbit, final } = runRest(ctx, gate.status, { specs });
      for (const stage of [orbit, final]) {
        assert.equal(stage.status, expectedStatus, stage.stdout + stage.stderr);
        assert.match(stage.stdout, expectedMessage);
      }
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});
