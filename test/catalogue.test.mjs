import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const load = (p) => JSON.parse(readFileSync(p));
test('33 deterministic items include 10 open slots per tier and illustrated field-specific instructions', async () => {
  const items = await import('../tools/desk-check/make-items.mjs');
  const all = items.buildAllItems();
  assert.equal(all.length, 33);
  for (const [i, item] of all.entries()) {
    assert.deepEqual(item, load('desk/items/' + item.item_id + '.json'));
    if (i >= 3) assert.equal(item.points, [1, 3, 6][Math.floor((i - 3) / 10)]);
    assert.ok(item.detail.summary.includes(item.spec.field));
    const { thumbnail } = await import('../tools/make-thumbs.mjs');
    const ghost = thumbnail(
      { id: item.item_id, field: item.spec.field, tier: item.detail.tier },
      load('fields/' + item.spec.field + '.json'),
      true
    );
    assert.ok(ghost.includes(item.item_id) && Buffer.byteLength(ghost) < 20000);
    assert.equal(item.detail.preview, 'thumbs/' + (i < 3 ? '' : 'slot-') + item.item_id + '.svg');
  }
});
test('site contains the orbit map, blink inspector and catalogue entry points', () => {
  const html = readFileSync('index.html', 'utf8');
  for (const id of ['orbit-map', 'blink-plate', 'catalogue', 'open-slots'])
    assert.ok(html.includes('id="' + id + '"'), id);
});
test('the orbital map has an accessible playback control and a dated frame', () => {
  const html = readFileSync('index.html', 'utf8');
  assert.match(html, /id="map-play"[^>]+aria-pressed/);
  assert.match(html, /id="map-date"/);
});
test('Earth reference ellipse reproduces every bundled daily position knot', async () => {
  const { position } = await import('../src/kepler.js');
  const field = load('fields/ecliptic-west-01.json');
  assert.ok(field.earth_elements, 'map needs a full Earth ellipse');
  for (const [i, knot] of field.earth.entries()) {
    const p = position(field.earth_elements, field.earth_start + i - field.epoch_mjd);
    assert.ok(p.every((v, j) => Math.abs(v - knot[j]) < 1e-11));
  }
});
