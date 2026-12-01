import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

test('trusted stage and final verdict accept an 8192-byte receipt, refuse a stale digest and accept a verified removal', (t) => {
  const dir = mkdtempSync(resolve('.orbit-cli-')),
    existing = join(dir, 'orbits');
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(existing);
  const text = readFileSync('test/fixtures/o001.json', 'utf8').trim().padEnd(8192);
  writeFileSync(join(dir, 'submission.json'), text);
  const receipt = {
    kind: 'add',
    path: 'orbits/o001.json',
    item_id: 'o001',
    file: 'submission.json',
    bytes: 8192,
    sha256: createHash('sha256').update(text).digest('hex'),
  };
  const save = (r) => writeFileSync(join(dir, 'gate.json'), JSON.stringify(r));
  const run = (file, args) =>
    spawnSync(process.execPath, ['tools/desk-check/' + file + '.mjs', ...args], { encoding: 'utf8' });
  const stage = () =>
    run('orbit', [
      '--gate',
      join(dir, 'gate.json'),
      '--existing',
      existing,
      '--specs',
      'desk/items',
      '--out',
      dir,
    ]);
  const final = () => run('final', ['--out', dir, '--stage', 'orbit', '--verify-gate']);
  save(receipt);
  assert.equal(stage().status, 0);
  assert.equal(final().status, 0);
  save({ ...receipt, sha256: '0'.repeat(64) });
  assert.match(stage().stdout, /REJECTED: .*digest/);
  assert.equal(final().status, 1);
  save({ kind: 'remove', path: receipt.path, item_id: receipt.item_id });
  assert.match(stage().stdout, /ACCEPTED: removal/);
  assert.equal(final().status, 0);
});
