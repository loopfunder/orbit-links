import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { buildIndex } from '../tools/registry/registry-format.mjs';
import { judge, checkDistinct, decodeOrbit } from '../tools/desk-check/orbit.mjs';
import { thumbnail } from '../tools/make-thumbs.mjs';

const read = (p) => JSON.parse(readFileSync(p));
const entries = [1, 2, 3].map((i) => read('test/fixtures/o00' + i + '.json'));
test('index credit and checked measurements come from the merged inventory; vacant slots are listed separately', () => {
  const items = entries.map((o) => read('desk/items/' + o.id + '.json'));
  items.push(read('desk/items/o004.json'));
  const inventory = new Map([
    [entries[0].id, { text: JSON.stringify(entries[0]), email: '123+skywatcher@users.noreply.github.com' }],
  ]);
  const index = buildIndex(items, inventory);
  assert.equal(index.orbits[0].author, 'skywatcher');
  assert.equal(index.orbits[0].stats.nights, 6);
  assert.deepEqual(
    index.open.map((p) => p.id),
    ['o004']
  );
  assert.equal(index.open[0].preview, 'thumbs/slot-o004.svg');
});
test('complete format example passes exactly as printed', () => {
  const guide = readFileSync('docs/FORMAT.md', 'utf8');
  const example = guide.match(/```json\n([\s\S]*?)\n```/)[1],
    o = JSON.parse(example);
  const item = read('desk/items/' + o.id + '.json');
  assert.equal(judge(example, o.id, item.spec, read('fields/' + o.field + '.json')).orbit.title, o.title);
});
for (const [i, fixture] of entries.entries()) {
  const tier = ['starter', 'standard', 'showcase'][i];
  test(tier + ' calibration accepts a full arc and rejects a lazy fragment or coarse trial', () => {
    const spec = read('desk/items/' + fixture.id + '.json').spec,
      field = read('fields/' + spec.field + '.json');
    const check = (o) => judge(JSON.stringify(o), fixture.id, spec, field);
    const fit = check(fixture);
    assert.throws(
      () => check(read('test/fixtures/lazy-' + tier + '.json')),
      [/detections/, /nights/, /anchor|residual/][i]
    );
    assert.ok(fit.stats.rms < spec.max_rms_arcsec);
    const fragment = { ...fixture, detections: fixture.detections.slice(0, spec.min_detections - 1) };
    assert.throws(() => check(fragment), /detections/);
    const coarse = { ...fixture, elements: field.search[fixture.id].trial };
    assert.throws(() => check(coarse), /anchor|residual/);
    const svg = thumbnail(fixture, field, false);
    assert.ok(svg.length < 20000 && svg.includes(fixture.id));
    assert.equal(svg, thumbnail(fixture, field, false));
  });
}
test(
  'private recovered witnesses occupy 30 separate slots and remain distinct together',
  {
    skip: !existsSync('witnesses/o004.json') && 'private calibration files excluded from distribution',
  },
  () => {
    const checked = [];
    for (let i = 1; i <= 33; i++) {
      const id = 'o' + String(i).padStart(3, '0'),
        spec = read('desk/items/' + id + '.json').spec;
      const text = readFileSync((i < 4 ? 'test/fixtures/' : 'witnesses/') + id + '.json', 'utf8');
      const fit = judge(text, id, spec, read('fields/' + spec.field + '.json'));
      checkDistinct(fit, checked, spec);
      checked.push(fit);
    }
  }
);
test('byte decoder rejects BOM, embedded NUL and malformed UTF-8', () => {
  for (const bytes of [
    [239, 187, 191, 123, 125],
    [123, 0, 125],
    [195, 40],
  ])
    assert.throws(() => decodeOrbit(Buffer.from(bytes)));
});
test('the public assistant refines a supplied association from its rough initial guess', async () => {
  assert.ok(existsSync('tools/refine-orbit.mjs'), 'public fitting helper required');
  const { refine } = await import('../tools/refine-orbit.mjs');
  const o = entries[0],
    field = read('fields/' + o.field + '.json'),
    spec = read('desk/items/o001.json').spec;
  const fit = refine(
    field.search[o.id].trial,
    field.detections.filter((d) => o.detections.includes(d.id)),
    field
  );
  assert.ok(judge(JSON.stringify({ ...o, elements: fit }), o.id, spec, field).stats.rms < 0.4);
});
test('a removed creator seed stays reserved while a vacant contributor slot reopens', () => {
  const items = ['o001', 'o004'].map((id) => read('desk/items/' + id + '.json'));
  assert.deepEqual(
    buildIndex(items, new Map()).open.map((p) => p.id),
    ['o004']
  );
});
test('the three calibrated seeds contain varying astrometric errors across their observations', async () => {
  const { predict, separation } = await import('../src/kepler.js');
  for (const p of entries) {
    const f = read('fields/' + p.field + '.json');
    const radii = f.detections
      .filter((d) => p.detections.includes(d.id))
      .map((d) => separation(predict(p.elements, d.mjd, f), d));
    assert.ok(Math.max(...radii) - Math.min(...radii) > 0.035);
    assert.ok(Math.min(...radii) >= 0.2 && Math.max(...radii) <= 0.5);
  }
});
