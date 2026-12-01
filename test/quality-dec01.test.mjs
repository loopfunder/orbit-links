import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { judge, loadField, loadSpec, checkDistinct } from '../tools/desk-check/orbit.mjs';
import { predict, separation } from '../src/kepler.js';
import { thumbnail } from '../tools/make-thumbs.mjs';
import { refine } from '../tools/refine-orbit.mjs';

const read = (path) => readFileSync(path, 'utf8');
const seed = JSON.parse(read('test/fixtures/o001.json'));
const field = loadField(seed.field);
const spec = (id) => loadSpec('desk/items', id);
const fit = (orbit, limits, survey = field) => judge(JSON.stringify(orbit), orbit.id, limits, survey);
const checked = fit(seed, spec(seed.id));

test('the starter floor requires the full six-night survey and a calibrated improvement over Inner Belt Arc', () => {
  for (const n of [1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]) {
    const id = 'o' + String(n).padStart(3, '0');
    const s = spec(id);
    assert.equal(s.min_detections, 6, id);
    assert.equal(s.min_nights, 6, id);
    assert.equal(s.min_arc_days, n < 9 ? 24 : 27, id);
    assert.ok(s.max_rms_arcsec <= 0.35 && s.max_single_arcsec <= 0.51, id);
    if (n !== 1) {
      assert.ok(s.max_rms_arcsec < checked.stats.rms, id);
      assert.ok(s.min_motion_deg >= 5.7 || s.max_rms_arcsec <= 0.30 || s.min_arc_days >= 27, id);
    }
  }
  const truncated = { ...seed, detections: seed.detections.slice(1) };
  assert.throws(() => fit(truncated, spec(seed.id)), /submit 6–64 detections; found 5/);
  const ds = field.detections.filter((d) => seed.detections.includes(d.id));
  const alternative = { ...seed, elements: refine(field.search[seed.id].trial, ds, field) };
  assert.notDeepEqual(alternative.elements, seed.elements);
  assert.ok(fit(alternative, spec(seed.id)).stats.rms < 0.30);
});

test('western private full link passes and dropping its last exposure fails', {
  skip: !existsSync('witnesses/o004.json') && 'private calibration excluded from distribution',
}, () => {
  const orbit = JSON.parse(read('witnesses/o004.json'));
  assert.equal(fit(orbit, spec(orbit.id)).stats.arc, 24);
  const short = { ...orbit, detections: orbit.detections.slice(0, -1) };
  assert.throws(() => fit(short, spec(orbit.id)), /submit 6–64 detections; found 5/);
});

// A printed measurement must lie on the failed side, even when conventional
// display precision would round it to the boundary. Equality still passes.
const measurements = [
  ['arc', 'min_arc_days', /([\d.e+-]+) days; need/],
  ['motion', 'min_motion_deg', /sky motion ([\d.e+-]+)°/],
  ['peak', 'max_single_arcsec', /residual ([\d.e+-]+) arcsec/],
  ['rms', 'max_rms_arcsec', /RMS ([\d.e+-]+) arcsec/],
  ['anchor', 'anchor_radius_deg', /anchor offset ([\d.e+-]+)°/],
];
for (const [name, key, message] of measurements) {
  test(name + ' diagnostic preserves a visible shortfall at the rounding boundary', () => {
    const s = spec(seed.id);
    const min = key.startsWith('min');
    const unit = name === 'arc' ? 100 : 10000;
    const survey = structuredClone(field);
    const points = seed.detections.map((id) => survey.detections.find((d) => d.id === id));
    if (name === 'peak' || name === 'rms') {
      for (const d of points) {
        const p = predict(seed.elements, d.mjd, field);
        Object.assign(d, p, { dec_deg: p.dec_deg + 0.30001 / 3600 });
      }
    } else if (name === 'motion') {
      Object.assign(points.at(-1), { ra_deg: points[0].ra_deg, dec_deg: points[0].dec_deg + 5.99999 });
      s.max_single_arcsec = s.max_rms_arcsec = 650000;
    } else if (name === 'anchor') {
      s.anchor = { ...checked.track[0], dec_deg: checked.track[0].dec_deg + 0.10001 };
    } else {
      points.at(-1).mjd -= 0.001;
      s.min_arc_days = 1;
      s.max_single_arcsec = s.max_rms_arcsec = 650000;
    }
    const result = fit(seed, s, survey);
    const measurement = name === 'anchor' ? separation(result.track[0], s.anchor) / 3600 : result.stats[name];
    assert.doesNotThrow(() => fit(seed, { ...s, [key]: measurement }, survey));
    const limit = Math.round(measurement * unit) / unit;
    assert.ok(min ? measurement < limit : measurement > limit);
    assert.throws(() => fit(seed, { ...s, [key]: limit }, survey), (error) => {
      const displayed = Number(error.message.match(message)?.[1]);
      assert.ok(min ? displayed < limit : displayed > limit, error.message);
      return true;
    });
  });
}

test('independent model tracks with disjoint IDs straddle the 60 arcsecond floor', () => {
  const compare = (phase) => {
    const el = { ...seed.elements, a_au: seed.elements.a_au + 0.00001, M0_deg: seed.elements.M0_deg + phase };
    const survey = structuredClone(field);
    const orbit = { ...seed, id: 'o005', elements: el, detections: [] };
    for (const [i, id] of seed.detections.entries()) {
      const d = survey.detections.find((row) => row.id === id);
      const next = { ...d, ...predict(el, d.mjd, survey), id: 'd900' + i };
      survey.detections.push(next);
      orbit.detections.push(next.id);
    }
    const candidate = fit(orbit, spec(seed.id), survey);
    const distance = Math.sqrt(candidate.track.reduce((sum, p, i) => sum + separation(p, checked.track[i]) ** 2, 0) / 3);
    return { candidate, distance };
  };
  for (const target of [59.9999, 60.0001]) {
    let low = 0, high = 0.1;
    for (let i = 0; i < 40; i++) {
      const mid = (low + high) / 2;
      if (compare(mid).distance < target) low = mid;
      else high = mid;
    }
    const { candidate, distance } = compare(high);
    assert.ok(Math.abs(target - distance) < 1e-7);
    const check = () => checkDistinct(candidate, [checked], spec(seed.id));
    if (target < 60) assert.throws(check, (error) => {
      const displayed = Number(error.message.match(/is ([\d.e+-]+) arcsec/)?.[1]);
      assert.ok(displayed < 60, error.message);
      return true;
    });
    else assert.doesNotThrow(check);
  }
});

test('the contributor format guide prints a working public calibration', () => {
  const blocks = [...read('docs/FORMAT.md').matchAll(/^```json\n([\s\S]*?)\n```/gm)];
  const text = blocks.find((m) => JSON.parse(m[1]).elements)[1];
  const example = JSON.parse(text);
  assert.doesNotThrow(() => judge(text, example.id, spec(example.id), loadField(example.field)));
  // An already published example avoids giving away a vacant association.
  assert.ok(['o001', 'o002', 'o003'].includes(example.id));
});

test('every open detail describes its own trial motion beyond the anchor coordinates', () => {
  const index = JSON.parse(read('orbits/index.json'));
  const descriptions = new Set();
  for (const slot of index.open) {
    const item = JSON.parse(read('desk/items/' + slot.id + '.json'));
    assert.equal(slot.summary, item.detail.summary);
    assert.deepEqual(slot.needs, item.detail.needs);
    const motion = slot.summary.match(/trial moves ([\d.]+)° (east|west) and ([\d.]+)° (north|south)/);
    assert.ok(motion, slot.id);
    descriptions.add(motion[0]);
  }
  assert.equal(descriptions.size, index.open.length);
});

test('preview labels measure at least 10 CSS pixels when displayed at 160 pixels', () => {
  const index = JSON.parse(read('orbits/index.json'));
  for (const piece of [...index.orbits, ...index.open]) {
    const svg = thumbnail(piece, loadField(piece.field), !piece.elements);
    assert.equal(svg, read(piece.preview));
    const width = Number(svg.match(/viewBox="0 0 (\d+) /)[1]);
    const size = Number(svg.match(/font-size="(\d+)"/)[1]);
    assert.ok(size * 160 / width >= 10, piece.id + ' renders at ' + size * 160 / width + ' px');
  }
});

test('the documented limits match every base item and the format guide reports the verified showcase cadence', () => {
  const guide = read('docs/FORMAT.md');
  const cadence = guide.match(/Showcase assignments require at least (\d+) detections on (\d+) distinct nights/i);
  assert.ok(cadence, 'The format guide must state the current Showcase detection and night minimums');
  const showcaseMinimums = cadence.slice(1).map(Number);
  const rows = read('docs/QUALITY.md').split('\n').filter((line) => /^\| (Starter|Standard|Showcase)/.test(line));
  for (const n of [1, ...Array.from({ length: 30 }, (_, i) => i + 4)]) {
    const id = 'o' + String(n).padStart(3, '0');
    const s = spec(id);
    const row = rows.map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))
      .find((cells) => {
        const [first, last = first] = cells[2].replaceAll('o', '').split('–').map(Number);
        return n >= first && n <= last;
      });
    assert.ok(row, id);
    const item = JSON.parse(read('desk/items/' + id + '.json'));
    assert.equal(row[0].toLowerCase(), item.detail.tier + ' · ' + item.points);
    assert.equal(row[1], s.field);
    assert.equal(row[3], s.min_detections + ' / ' + s.min_nights);
    if (item.detail.tier === 'showcase') {
      assert.deepEqual(showcaseMinimums, [s.min_detections, s.min_nights], id);
    }
    assert.equal(Number(row[4]), s.min_arc_days);
    assert.equal(Number(row[5]), s.min_motion_deg);
    assert.deepEqual(row[6].split(' / ').map(Number), [s.max_rms_arcsec, s.max_single_arcsec]);
  }
  assert.doesNotMatch(guide, /guarantees every slot discovers|< 1 second on GitHub runner|Warm-up \(10 pts\)/);
});
