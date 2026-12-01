import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
const read = (p) => JSON.parse(readFileSync(p));
test('checker accepts the calibrated track and rejects tampering with orbit, field, cadence, fit or identity', async () => {
  assert.ok(existsSync('tools/desk-check/orbit.mjs'), 'orbit checker required');
  const { judge, checkDistinct } = await import('../tools/desk-check/orbit.mjs');
  const piece = read('test/fixtures/o001.json'),
    spec = read('desk/items/o001.json').spec,
    field = read('fields/' + spec.field + '.json');
  const check = (obj, s = spec) => judge(JSON.stringify(obj), piece.id, s, field);
  assert.ok(Math.abs(check(piece).stats.rms - 0.34) < 0.00001);
  for (const [patch, msg] of [
    [(o) => (o.extra = 1), /exactly/],
    [(o) => (o.id = 'o002'), /id/],
    [(o) => o.epoch_mjd++, /epoch/],
    [(o) => (o.field = 'other'), /field/],
    [(o) => (o.title = 'x\n'), /title/],
    [(o) => (o.elements.e = 1), /e must/],
    [(o) => (o.elements.i_deg = 93), /i_deg/],
    [(o) => (o.elements.a_au = 0.3), /a_au/],
    [(o) => (o.elements.M0_deg = 360), /M0_deg/],
    [(o) => (o.elements.Omega_deg = -1), /Omega_deg/],
    [
      (o) => {
        o.elements.a_au = 0.5;
        o.elements.e = 0.8;
      },
      /perihelion/,
    ],
    [(o) => (o.elements.a_au = 3.8), /class/],
    [(o) => o.detections.pop() && o.detections.pop(), /detections/],
    [(o) => (o.detections[1] = o.detections[0]), /duplicate/],
    [(o) => (o.detections[0] = 'd9999'), /unknown/],
    [(o) => (o.elements.M0_deg += 4), /anchor/],
    [(o) => (o.elements.M0_deg += 0.01), /residual/],
    [(o) => (o.detections = Array(65).fill('d0001')), /64/],
    [(o) => (o.elements.foo = 1), /exactly/],
    [(o) => (o.elements.e = '0.1'), /e must/],
  ]) {
    const o = structuredClone(piece);
    patch(o);
    assert.throws(() => check(o), msg);
  }
  for (const [patch, msg] of [
    [{ min_nights: 7 }, /nights/],
    [{ min_arc_days: 26 }, /days/],
    [{ max_rms_arcsec: 0.2 }, /RMS/],
    [{ min_motion_deg: 80 }, /motion/],
  ]) {
    assert.throws(() => check(piece, { ...spec, ...patch }), msg);
  }
  for (const bad of [
    ' '.repeat(8193),
    JSON.stringify(piece).replace('"id":', '"id":"o001","id":'),
    '{"x":1e999}',
    '{"constructor":0}',
    '[[[]]]',
    '\uFEFF{}',
    '{}\0',
  ]) {
    assert.throws(() => judge(bad, piece.id, spec, field));
  }
  const fit = check(piece);
  assert.throws(() => checkDistinct(fit, [fit], spec), /overlap/);
  const renamed = { ...fit, orbit: { ...fit.orbit, id: 'o002', field: 'another', detections: [] } };
  assert.throws(() => checkDistinct(fit, [renamed], spec), /distance/);
});

test('night labels, repeated exposures, missing middle coverage and contaminant points fail', async () => {
  const { judge } = await import('../tools/desk-check/orbit.mjs');
  const o = read('test/fixtures/o001.json'),
    spec = read('desk/items/o001.json').spec,
    field = read('fields/' + o.field + '.json');
  const altered = (edit) => {
    const f = structuredClone(field),
      selected = o.detections
        .map((id) => f.detections.find((d) => d.id === id))
        .sort((a, b) => a.mjd - b.mjd);
    edit(selected, f);
    return () => judge(JSON.stringify(o), o.id, spec, f);
  };
  assert.throws(
    altered((ds) => ds.forEach((d) => (d.night_idx = 0))),
    /1 nights/
  );
  assert.throws(
    altered((ds) => (ds[1].mjd = ds[0].mjd)),
    /one detection per exposure/
  );
  assert.throws(
    altered((ds) => ds.forEach((d, i) => (d.mjd = field.epoch_mjd + 0.18 + [0, 1, 2, 22, 23, 24][i]))),
    /time bins/
  );
  assert.throws(
    altered((ds) => (ds[3].dec_deg += 0.005)),
    /residual/
  );
  assert.throws(
    altered((ds) => (ds[3].dec_deg = NaN)),
    /residual/
  );
  const original = o.detections[0],
    time = field.detections.find((d) => d.id === original).mjd;
  const contaminant = field.detections.find(
    (d) => d.mjd === time && !o.detections.includes(d.id) && Math.abs(d.dec_deg - spec.anchor.dec_deg) > 1
  );
  o.detections[0] = contaminant.id;
  assert.throws(() => judge(JSON.stringify(o), o.id, spec, field), /residual/);
});
test('two shared IDs suffice and a disjoint refit is rejected by sky-track distance', async () => {
  const { judge, checkDistinct } = await import('../tools/desk-check/orbit.mjs');
  const o = read('test/fixtures/o001.json'),
    spec = read('desk/items/o001.json').spec;
  const a = judge(JSON.stringify(o), o.id, spec, read('fields/' + o.field + '.json'));
  const shifted = structuredClone(a);
  shifted.orbit.id = 'o004';
  shifted.orbit.detections = o.detections.slice(0, 2);
  shifted.track.forEach((p) => (p.ra_deg += 2));
  assert.throws(() => checkDistinct(a, [shifted], spec), /2 shared/);
  shifted.orbit.detections.pop();
  assert.doesNotThrow(() => checkDistinct(a, [shifted], spec));
  shifted.orbit.detections = [];
  shifted.track = a.track.map((p) => ({ ...p, dec_deg: p.dec_deg + 0.0001 }));
  assert.throws(() => checkDistinct(a, [shifted], spec), /distance/);
});

// Independent model. Solve Kepler by bracketing on [M-e, M+e], use
// rotation matrices and Cartesian vector angles, and evaluate Hermite in
// polynomial form. The reference does not call the production mechanics.
const radians = Math.PI / 180;
const turn = (vector, r, axis) => {
  const next = (axis + 1) % 3;
  const last = (axis + 2) % 3;
  const rotated = vector.slice();
  rotated[next] = vector[next] * Math.cos(r) - vector[last] * Math.sin(r);
  rotated[last] = vector[next] * Math.sin(r) + vector[last] * Math.cos(r);
  return rotated;
};

function referencePosition(el, days) {
  const mean = el.M0_deg * radians + 0.01720209895 * days / Math.sqrt(el.a_au ** 3);
  let lower = mean - el.e;
  let upper = mean + el.e;
  for (let step = 0; step < 52; step++) {
    const middle = (lower + upper) / 2;
    if (middle - el.e * Math.sin(middle) < mean) lower = middle;
    else upper = middle;
  }
  const eccentric = (lower + upper) / 2;
  const flat = [
    el.a_au * (Math.cos(eccentric) - el.e),
    el.a_au * Math.sqrt((1 - el.e) * (1 + el.e)) * Math.sin(eccentric),
    0,
  ];
  return turn(
    turn(turn(flat, el.omega_deg * radians, 2), el.i_deg * radians, 0),
    el.Omega_deg * radians,
    2
  );
}

function referenceSight(el, time, field) {
  const index = Math.min(Math.floor(time - field.earth_start), field.earth.length - 2);
  assert.ok(index >= 0 && time <= field.earth_start + field.earth.length - 1);
  const u = time - field.earth_start - index;
  const left = field.earth[index];
  const right = field.earth[index + 1];
  const earth = left.slice(0, 3).map((start, axis) => {
    const difference = right[axis] - start;
    const velocity = left[axis + 3];
    const finishVelocity = right[axis + 3];
    return start + u * (velocity + u * (3 * difference - 2 * velocity - finishVelocity +
      u * (-2 * difference + velocity + finishVelocity)));
  });
  const received = time - field.epoch_mjd;
  const relative = (emitted) => referencePosition(el, emitted).map((x, axis) => x - earth[axis]);
  const estimated = received - Math.hypot(...relative(received)) / 173.144632674;
  const corrected = received - Math.hypot(...relative(estimated)) / 173.144632674;
  const vector = relative(corrected);
  if (!Math.hypot(...vector)) return null;
  return turn(vector, 23.4392911 * radians, 0);
}

function angles([x, y, z]) {
  return { ra_deg: (Math.atan2(y, x) / radians + 360) % 360, dec_deg: Math.atan2(z, Math.hypot(x, y)) / radians };
}

function unit({ ra_deg: ra, dec_deg: dec }) {
  return [Math.cos(dec * radians) * Math.cos(ra * radians), Math.cos(dec * radians) * Math.sin(ra * radians), Math.sin(dec * radians)];
}

function vectorAngle([a, b, c], [x, y, z]) {
  return Math.atan2(Math.hypot(b * z - c * y, c * x - a * z, a * y - b * x), a * x + b * y + c * z) / radians * 3600;
}

const rms = (values) => Math.hypot(...values) / Math.sqrt(values.length);

function referenceJudge(o, slot, spec, field, inventory) {
  const { a_au: a, e, i_deg: i, Omega_deg: node, omega_deg: perihelion, M0_deg: anomaly } = o.elements;
  const q = a * (1 - e);
  if (
    o.id !== slot || o.field !== field.name || o.field !== spec.field || o.epoch_mjd !== field.epoch_mjd ||
    !(a >= 0.5 && a <= 40 && e >= 0 && e <= 0.85 && i >= 0 && i <= 90 && q >= 0.25) ||
    ![node, perihelion, anomaly].every((angle) => angle >= 0 && angle < 360) ||
    a < (spec.orbit_class.min_a ?? 0) || a > (spec.orbit_class.max_a ?? Infinity) ||
    i < (spec.orbit_class.min_i ?? 0) || e < (spec.orbit_class.min_e ?? 0) ||
    q > (spec.orbit_class.max_q ?? Infinity)
  ) return false;
  const ids = new Set(o.detections);
  const rows = field.detections.filter((row) => ids.has(row.id)).sort((left, right) => left.mjd - right.mjd);
  if (
    ids.size !== o.detections.length || rows.length !== ids.size ||
    ids.size < Math.max(5, spec.min_detections) || ids.size > 64 ||
    new Set(rows.map((row) => row.mjd)).size !== ids.size ||
    new Set(rows.map((row) => row.night_idx)).size < spec.min_nights
  ) return false;
  const begin = rows[0].mjd;
  const length = rows.at(-1).mjd - begin;
  if (length < spec.min_arc_days ||
      !rows.some((row) => 3 * (row.mjd - begin) >= length && 3 * (row.mjd - begin) < 2 * length)) return false;
  const mark = [0.18, 12, 24].map((delta) => referenceSight(o.elements, o.epoch_mjd + delta, field));
  if (mark.includes(null) || vectorAngle(mark[0], unit(spec.anchor)) > spec.anchor_radius_deg * 3600) return false;
  const observed = rows.map(unit);
  if (!observed.some((direction) => vectorAngle(observed[0], direction) >= 3600 * spec.min_motion_deg)) return false;
  const errors = rows.map((row, index) => {
    const predicted = referenceSight(o.elements, row.mjd, field);
    return predicted ? vectorAngle(observed[index], predicted) : Infinity;
  });
  if (errors.some((error) => error > spec.max_single_arcsec) || rms(errors) > spec.max_rms_arcsec) return false;
  return inventory.every((prior) => {
    if (o.field === prior.orbit.field && prior.orbit.detections.filter((id) => ids.has(id)).length > 1) return false;
    return rms(mark.map((position, index) => vectorAngle(position, unit(prior.track[index])))) >= spec.min_track_distance_arcsec;
  });
}

const calibration = read('fields/ecliptic-west-01.json');
const nominal = { a_au: 2.34, e: 0.09, i_deg: 4, Omega_deg: 23, omega_deg: 17, M0_deg: 12 };
function scenario(elements = nominal, { times = [0.18, 4.18, 8.18, 12.18, 24.18], earth = calibration.earth,
  earthStart = calibration.earth_start, classBounds = {}, noise = 0 } = {}) {
  const field = { name: 'synthetic-edge', epoch_mjd: 61000, earth_start: earthStart, earth, detections: [] };
  const orbit = { id: 'o004', title: 'Boundary Case', field: field.name, epoch_mjd: field.epoch_mjd, elements, detections: [] };
  for (const [index, delta] of times.entries()) {
    const mjd = field.epoch_mjd + delta;
    const u = referenceSight(elements, mjd, field);
    const point = u ? angles(u) : { ra_deg: 0, dec_deg: 0 };
    const id = 'd' + String(index).padStart(4, '0');
    field.detections.push({ ...point, dec_deg: point.dec_deg + noise / 3600, id, mjd, night_idx: index });
    orbit.detections.push(id);
  }
  const spec = {
    field: field.name, orbit_class: classBounds, min_detections: 5, min_nights: 5, min_arc_days: 18,
    max_single_arcsec: 2.2, max_rms_arcsec: 0.95, min_motion_deg: 0.0001, min_track_distance_arcsec: 60,
    anchor: angles(referenceSight(elements, field.epoch_mjd + 0.18, field)), anchor_radius_deg: 0.35,
  };
  return { orbit, spec, field };
}

test('768 deterministic catalogues agree with an independent vector-based acceptance model', async () => {
  const { judge, checkDistinct } = await import('../tools/desk-check/orbit.mjs');
  let randomState = 0x51a6b00c;
  const random = () => ((randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  const expectedByVariant = [true, true, true, true, false, false, false, false,
    false, false, false, true, false, false, false, false, false, false, true, true,
    true, true, false, false];
  for (let n = 0; n < 768; n++) {
    const variant = n % expectedByVariant.length;
    const el = {
      a_au: 1.8 + 4.2 * random(), e: 0.85 * random(), i_deg: 90 * random(),
      Omega_deg: 360 * random(), omega_deg: 360 * random(), M0_deg: 360 * random(),
    };
    const { orbit: o, spec, field } = scenario(el, { noise: 0.12 + 0.3 * random() });
    const inventory = [];
    switch (variant) {
      case 1: o.detections.reverse(); break;
      case 2: spec.orbit_class.min_a = el.a_au; break;
      case 3: spec.orbit_class.min_e = el.e; break;
      case 4: field.detections[4].dec_deg += 3 / 3600; break;
      case 5: field.detections.forEach((d) => { d.dec_deg += 1.09 / 3600; }); break;
      case 6: o.detections[4] = o.detections[2]; break;
      case 7: o.detections[4] = 'd9999'; break;
      case 8: field.detections[1].mjd = field.detections[0].mjd; break;
      case 9: field.detections[1].night_idx = field.detections[0].night_idx; break;
      case 10: spec.min_arc_days = 24.01; break;
      case 11: spec.min_arc_days = 24; break;
      case 12: spec.anchor.dec_deg += 0.36; break;
      case 13: spec.min_motion_deg = 180; break;
      case 14: o.elements.i_deg = 90.001; break;
      case 15: spec.orbit_class.max_a = el.a_au - 0.001; break;
      case 16: o.field = 'wrong-field'; break;
      case 17: o.epoch_mjd++; break;
      case 18: spec.anchor.dec_deg -= 0.3499; break;
      case 19: spec.orbit_class.min_i = el.i_deg; break;
      default: {
        if (variant < 20) break;
        const orbit = { id: 'o005', field: o.field, detections: o.detections.slice(0, variant === 23 ? 2 : 1) };
        const track = [0.18, 12, 24].map((day) => {
          const p = angles(referenceSight(el, o.epoch_mjd + day, field));
          p.dec_deg += (variant === 22 ? 59.99 : 60.01) / 3600;
          return p;
        });
        if (variant === 20) orbit.field = 'other-field';
        inventory.push({ orbit, track });
      }
    }
    const accepted = referenceJudge(o, 'o004', spec, field, inventory);
    assert.equal(accepted, expectedByVariant[variant], 'reference control ' + n);
    let verdict;
    try {
      verdict = judge(JSON.stringify(o), 'o004', spec, field);
      checkDistinct(verdict, inventory, spec);
    } catch (error) {
      assert.equal(accepted, false, 'case ' + n + ' unexpectedly rejected: ' + error.message);
      continue;
    }
    assert.equal(accepted, true, 'case ' + n + ' unexpectedly accepted');
    const referenceErrors = field.detections.map((row) =>
      vectorAngle(unit(row), referenceSight(o.elements, row.mjd, field)));
    assert.ok(Math.abs(verdict.stats.rms - rms(referenceErrors)) < 1e-6, 'case ' + n + ' RMS');
  }
});

test('physical limits include exact decimal perihelia and exclude their strict neighbors', async () => {
  const { judge } = await import('../tools/desk-check/orbit.mjs');
  for (const [a, e, caps, accepted] of [
    [1.25, 0.8, {}, true], [1.25, 0.7999999999, {}, true], [1.25, 0.8000000001, {}, false],
    [8.125, 0.84, { max_q: 1.3 }, true], [8.125, 0.8400000001, { max_q: 1.3 }, true],
    [8.125, 0.8399999999, { max_q: 1.3 }, false],
  ]) {
    const { orbit, spec, field } = scenario({ ...nominal, a_au: a, e }, { classBounds: caps });
    const check = () => judge(JSON.stringify(orbit), orbit.id, spec, field);
    if (accepted) assert.doesNotThrow(check, `a=${a}, e=${e}`);
    else assert.throws(check, { message: caps.max_q
      ? 'orbit class max_q: submitted perihelion in AU must be at most 1.3'
      : 'perihelion from the submitted decimals is below 0.25 AU' });
  }
});

test('an exact observer coincidence has no sky position and fails the fit', async () => {
  const { judge } = await import('../tools/desk-check/orbit.mjs');
  const elements = { a_au: 1, e: 0, i_deg: 0, Omega_deg: 0, omega_deg: 0, M0_deg: 0 };
  const fit = (observerX) => {
    const { orbit, spec, field } = scenario(elements, {
      times: [0, 6, 12, 18, 24],
      earth: Array.from({ length: 25 }, () => [observerX, 0, 0, 0, 0, 0]),
      earthStart: 61000,
    });
    return judge(JSON.stringify(orbit), orbit.id, spec, field);
  };
  assert.throws(() => fit(1), {
    message: 'cannot predict detection d0000 at MJD 61000: undefined geocentric direction',
  });
  assert.equal(fit(1.000001).stats.dets, 5);
});

test('the universal five-detection floor applies even with a weaker base item', async () => {
  const { judge } = await import('../tools/desk-check/orbit.mjs');
  const { orbit, spec, field } = scenario(nominal, { times: [0.18, 6.18, 12.18, 24.18, 26.18] });
  const weak = { ...spec, min_detections: 4, min_nights: 4 };
  const original = { ...orbit, detections: orbit.detections.slice(0, 4) };
  assert.throws(() => judge(JSON.stringify(original), orbit.id, weak, field), {
    message: 'submit 5–64 detections; found 4',
  });
  assert.equal(judge(JSON.stringify(orbit), orbit.id, weak, field).stats.dets, 5);
});

test('physical and epoch comparisons use the submitted decimals before binary rounding', async () => {
  const { judge } = await import('../tools/desk-check/orbit.mjs');
  const { orbit, spec, field } = scenario({
    a_au: 40, e: 0, i_deg: 90, Omega_deg: 359.99999999999994, omega_deg: 0, M0_deg: 0,
  });
  const input = JSON.stringify(orbit);
  const check = (from, to) => () => {
    assert.ok(input.includes(from));
    return judge(input.replace(from, to), orbit.id, spec, field);
  };
  assert.ok(check('"Omega_deg":359.99999999999994', '"Omega_deg":359.9999999999999999')().orbit.elements.Omega_deg < 360);
  assert.throws(check('"a_au":40', '"a_au":40.0000000000000001'), /a_au must/);
  assert.throws(check('"i_deg":90', '"i_deg":90.0000000000000001'), /i_deg must/);
  assert.throws(check('"e":0', '"e":-1e-999999999999999999999'), /e must/);
  assert.throws(check('"epoch_mjd":61000', '"epoch_mjd":61000.0000000000000001'), { message: 'epoch_mjd must be 61000' });
  assert.throws(check('"Omega_deg":359.99999999999994', '"Omega_deg":360.0000000000000001'),
    { message: 'Omega_deg must be in [0, 360)' });
  assert.doesNotThrow(check('"e":0', '"e":0e+999999999999999999999'));
  assert.doesNotThrow(check('"epoch_mjd":61000', '"epoch_mjd":61000.0000000000000000'));
});

test('adversarial encodings, malformed structures and giant files return bounded verdicts', async (t) => {
  const { decodeOrbit, judge, loadSpec, readOrbitBytes } = await import('../tools/desk-check/orbit.mjs');
  const dir = mkdtempSync(resolve('.orbit-adversary-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'o001.json');
  const existing = join(dir, 'empty-inventory');
  mkdirSync(existing);
  const orbit = read('test/fixtures/o001.json');
  const spec = loadSpec('desk/items', orbit.id);
  const unicode = JSON.stringify({ ...orbit, title: '𐐀' + 'é'.repeat(58) + '\u0301' });
  const exact = unicode + ' '.repeat(8192 - Buffer.byteLength(unicode));
  const input = JSON.stringify(orbit);
  const numeric = (length) => input.replace('"epoch_mjd":61000', '"epoch_mjd":61000.' + '0'.repeat(length - 6));
  const cases = [
    ['8192 UTF-8 bytes and 60 code points', exact, true],
    ['8193 UTF-8 bytes', exact + ' ', false],
    ['64-character number', numeric(64), true],
    ['65-character number', numeric(65), false, /^number token exceeds 64 characters at character \d+$/],
    ['JSON whitespace', '\r\n\t' + input + '\n', true],
    ['UTF-8 BOM', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(input)]), false],
    ['overlong UTF-8', Buffer.from([0xc0, 0xaf]), false],
    ['invalid UTF-8 surrogate', Buffer.from([0xed, 0xa0, 0x80]), false],
    ['truncated UTF-8', Buffer.from([0xf0, 0x90, 0x81]), false],
    ['UTF-16LE bytes', Buffer.from(input, 'utf16le'), false],
    ['bare NUL', input + '\0', false],
    ['duplicate escaped key', input.replace('"id":', '"\\u0069d":"o001","id":'), false],
    ['forbidden escaped key', input.replace('"a_au":', '"\\u005f_proto__":0,"a_au":'), false],
    ['non-finite number', input.replace('"epoch_mjd":61000', '"epoch_mjd":1e309'), false],
    ['one level too deep', JSON.stringify({ ...orbit, elements: { ...orbit.elements, x: {} } }), false],
    ['4096 container levels', '['.repeat(4096) + ']'.repeat(4096), false],
    ['unterminated string at byte cap', '"' + 'a'.repeat(8191), false],
    ['invalid escape', input.replace('Inner Belt Arc', '\\u12GG'), false],
    ['trailing comma', input.slice(0, -1) + ',}', false],
    ['truncated document', input.slice(0, -1), false],
  ];
  let longest = { time: 0, label: '' };
  const run = (accepted, label) => {
    const start = performance.now();
    const child = spawnSync(process.execPath, ['tools/desk-check/orbit.mjs', file, '--existing', existing],
      { encoding: 'utf8', timeout: 20_000, maxBuffer: 8192 });
    const time = performance.now() - start;
    if (time > longest.time) longest = { time, label };
    assert.ifError(child.error);
    assert.equal(child.signal, null, label);
    assert.equal(child.stderr, '', label);
    assert.equal(child.status, accepted ? 0 : 1, label + ' ' + child.stdout);
    assert.match(child.stdout, accepted ? /^ACCEPTED: o001/ : /^REJECTED:/, label);
  };
  for (const [label, bytes, accepted, rejection] of cases) {
    writeFileSync(file, bytes);
    const check = () => judge(decodeOrbit(readOrbitBytes(file)), orbit.id, spec, calibration);
    if (accepted) assert.doesNotThrow(check, label);
    else if (rejection) assert.throws(check, { message: rejection }, label);
    else assert.throws(check, label);
    if (label === '8192 UTF-8 bytes and 60 code points' || label === '4096 container levels' ||
        label === 'truncated UTF-8' || label === 'unterminated string at byte cap') run(accepted, label);
  }
  writeFileSync(file, '');
  truncateSync(file, 2 ** 30);
  run(false, '1 GiB sparse input');
  rmSync(file);
  symlinkSync(resolve('test/fixtures/o001.json'), file);
  run(false, 'symlink');
  rmSync(file);
  mkdirSync(file);
  run(false, 'directory');
  rmSync(file, { recursive: true });
  if (process.platform !== 'win32') {
    const fifo = spawnSync('mkfifo', [file], { encoding: 'utf8', timeout: 5000 });
    assert.ifError(fifo.error);
    assert.equal(fifo.status, 0, fifo.stderr);
    run(false, 'unopened FIFO');
  }
  t.diagnostic(`Slowest isolated input was ${longest.label} at ${longest.time.toFixed(1)} ms`);
});

test('honest Unicode titles and schema boundaries are enforced by code point', async () => {
  const { judge } = await import('../tools/desk-check/orbit.mjs');
  const { orbit, spec, field } = scenario();
  for (const title of ['7', '𐐀', 'A\u0301', "A-B's C’s D", '𐐀'.repeat(60)]) {
    assert.doesNotThrow(() => judge(JSON.stringify({ ...orbit, title }), orbit.id, spec, field));
  }
  for (const title of ['', '𐐀'.repeat(61), '\u0301A', ' A', 'A ', 'A-', 'A’', 'A\tB', 'A\u00a0B',
    'A\u200dB', 'A\u034fB', 'A\u202eB', 'A\uFE0FB', 'A\u2028B', 'A\ud800B', 'A\0B', 'A🙂B']) {
    assert.throws(() => judge(JSON.stringify({ ...orbit, title }), orbit.id, spec, field), /title/);
  }
  for (const bad of [
    { ...orbit, title: 1 },
    { ...orbit, detections: 'd0000' },
    { ...orbit, detections: ['D0000', ...orbit.detections.slice(1)] },
    { ...orbit, detections: ['d00000', ...orbit.detections.slice(1)] },
    { ...orbit, detections: ['d0000\n', ...orbit.detections.slice(1)] },
    { ...orbit, detections: [0, ...orbit.detections.slice(1)] },
    { ...orbit, elements: [] },
    { ...orbit, elements: { ...orbit.elements, i_deg: true } },
    { ...orbit, elements: { ...orbit.elements, M0_deg: undefined } },
    { ...orbit, epoch_mjd: '61000' },
    { ...orbit, id: 'o004\n' },
  ]) assert.throws(() => judge(JSON.stringify(bad), orbit.id, spec, field));
});

test('physical element endpoints, three time bins, exposure counts and ephemeris endpoints', async () => {
  const { judge } = await import('../tools/desk-check/orbit.mjs');
  for (const elements of [
    { ...nominal, a_au: 0.5, e: 0.5, i_deg: 0, Omega_deg: 0, omega_deg: 0, M0_deg: 0 },
    { ...nominal, a_au: 40, e: 0.85, i_deg: 90, Omega_deg: 359.99999, omega_deg: 359.99999, M0_deg: 359.99999 },
    { ...nominal, a_au: 1.7, e: 0.85, i_deg: 90, omega_deg: 0, M0_deg: 0 },
  ]) {
    const { orbit, spec, field } = scenario(elements);
    assert.doesNotThrow(() => judge(JSON.stringify(orbit), orbit.id, spec, field));
  }
  const { orbit, spec, field } = scenario();
  for (const [key, values] of Object.entries({
    a_au: [0.49999999, 40.00000001], e: [-0.00000001, 0.85000001], i_deg: [-0.00000001, 90.00000001],
    Omega_deg: [-0.00000001, 360], omega_deg: [-0.00000001, 360], M0_deg: [-0.00000001, 360],
  })) {
    for (const value of values) {
      const changed = { ...orbit, elements: { ...orbit.elements, [key]: value } };
      assert.throws(() => judge(JSON.stringify(changed), orbit.id, spec, field), new RegExp(key + ' must'));
    }
  }
  const check = ({ orbit: o, spec: s, field: f }) => judge(JSON.stringify(o), o.id, s, f);
  const atBinEdge = scenario(nominal, { times: [0, 4, 8, 16, 24] });
  assert.doesNotThrow(() => check(atBinEdge));
  assert.throws(() => check(scenario(nominal, { times: [0, 4, 7.99999, 16, 24] })), /time bins/);
  const many = scenario(nominal, { times: Array.from({ length: 65 }, (_, n) => 0.6875 * n) });
  assert.throws(() => check(many), /64 detections/);
  many.orbit.detections.pop();
  const fit = check(many);
  assert.equal(fit.stats.dets, 64);
  assert.equal(many.field.detections[0].mjd, calibration.earth_start);
  const atLast = scenario(nominal, { times: [0, 8, 16, 24, calibration.earth_start + calibration.earth.length - 1 - calibration.epoch_mjd] });
  assert.doesNotThrow(() => check(atLast));
  atLast.field.detections.at(-1).mjd += 0.00001;
  assert.throws(() => check(atLast), /outside pinned Earth ephemeris/);
});

test('angular, temporal, catalogue and residual limits use the unrounded boundary values', async () => {
  const { judge, checkDistinct } = await import('../tools/desk-check/orbit.mjs');
  const { predict, separation } = await import('../src/kepler.js');
  const { orbit, spec, field } = scenario(nominal, { noise: 0.6 });
  spec.anchor.dec_deg += 0.1;
  const check = (bounds = {}) => judge(JSON.stringify(orbit), orbit.id, { ...spec, ...bounds }, field);
  const fit = check();
  const anchorDistance = separation(predict(orbit.elements, field.epoch_mjd + 0.18, field), spec.anchor) / 3600;
  for (const [key, exact, lowFails, message] of [
    ['anchor_radius_deg', anchorDistance, true, /anchor/],
    ['min_arc_days', fit.stats.arc, false, /days/],
    ['min_motion_deg', fit.stats.motion, false, /sky motion/],
    ['max_single_arcsec', fit.stats.peak, true, /residual/],
    ['max_rms_arcsec', fit.stats.rms, true, /RMS/],
  ]) {
    assert.doesNotThrow(() => check({ [key]: exact }));
    assert.throws(() => check({ [key]: exact + (lowFails ? -1e-7 : 1e-7) }), message);
  }
  const other = { ...fit, orbit: { ...orbit, id: 'o005', detections: [] },
    track: fit.track.map((p) => ({ ...p, dec_deg: p.dec_deg + 1 / 60 })) };
  const distinct = Math.sqrt(fit.track.reduce((sum, p, i) => sum + separation(p, other.track[i]) ** 2, 0) / 3);
  assert.doesNotThrow(() => checkDistinct(fit, [other], { ...spec, min_track_distance_arcsec: distinct }));
  assert.throws(() => checkDistinct(fit, [other], { ...spec, min_track_distance_arcsec: distinct + 1e-7 }), /track distance/);
  field.detections.push(...Array.from({ length: 5995 }, (_, i) => ({ id: 'extra' + i })));
  assert.doesNotThrow(() => check());
  field.detections.push({ id: 'excess' });
  assert.throws(() => check(), /6000 catalogue detections/);
});

test('pinned catalogue boundaries reject oversize or non-array data before fitting', async (t) => {
  const { loadField } = await import('../tools/desk-check/orbit.mjs');
  const name = 'qa-' + randomBytes(8).toString('hex');
  const path = join('fields', name + '.json');
  t.after(() => rmSync(path, { force: true }));
  const sample = calibration.detections[0];
  const make = (pointCount, knots) => ({
    name, epoch_mjd: 61000, earth_start: 61000,
    earth: Array.from({ length: knots }, (_, i) => calibration.earth[i % calibration.earth.length]),
    detections: Array.from({ length: pointCount }, (_, i) => ({ ...sample, id: 'd' + String(i).padStart(4, '0') })),
  });
  writeFileSync(path, JSON.stringify(make(200, 2)), { flag: 'wx' });
  assert.equal(loadField(name).detections.length, 200);
  const max = JSON.stringify(make(6000, 64)).padEnd(1_200_000);
  writeFileSync(path, max);
  assert.equal(loadField(name).earth.length, 64);
  writeFileSync(path, max + ' ');
  assert.throws(() => loadField(name), /1200000 bytes/);
  for (const [bad, reason] of [
    [make(199, 2), 'need 200–6000 catalogue detections; found 199'],
    [make(6001, 2), 'need 200–6000 catalogue detections; found 6001'],
    [make(200, 1), 'need 2–64 Earth ephemeris knots; found 1'],
    [make(200, 65), 'need 2–64 Earth ephemeris knots; found 65'],
    [{ ...make(200, 2), detections: 'x'.repeat(200) }, 'detections must be an array'],
    [{ ...make(200, 2), earth: 'xx' }, 'earth must be an array'],
  ]) {
    writeFileSync(path, JSON.stringify(bad));
    assert.throws(() => loadField(name), { message: `invalid base field ${name}: ${reason}` });
  }
});

test('disjoint observations of an equivalent circular, zero-inclination trajectory still count as a copy', async () => {
  const { judge, checkDistinct } = await import('../tools/desk-check/orbit.mjs');
  const elements = { a_au: 2.5, e: 0, i_deg: 0, Omega_deg: 20, omega_deg: 30, M0_deg: 40 };
  const { orbit, spec, field } = scenario(elements, { times: [0, 0.25, 6, 6.25, 12, 12.25, 18, 18.25, 24, 24.25] });
  const first = { ...orbit, detections: orbit.detections.filter((_, i) => i % 2 === 0) };
  const disguised = { ...orbit, title: 'Different Name', id: 'o005',
    detections: orbit.detections.filter((_, i) => i % 2 === 1).reverse(),
    elements: { ...elements, Omega_deg: 10, omega_deg: 12, M0_deg: 68 },
  };
  const a = judge(JSON.stringify(first), first.id, spec, field);
  const b = judge(JSON.stringify(disguised), disguised.id, spec, field);
  assert.throws(() => checkDistinct(b, [a], spec), /track distance/);
});

test('all pinned cross-slot relabels fail and a maximum-byte entry passes with 32 other orbits', {
  skip: !existsSync('witnesses/o033.json') && 'private calibrations excluded from distribution',
}, async (t) => {
  const { judge, loadField, loadSpec } = await import('../tools/desk-check/orbit.mjs');
  const dir = mkdtempSync(resolve('.orbit-audit-inventory-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const existing = join(dir, 'base');
  mkdirSync(existing);
  const slots = Array.from({ length: 33 }, (_, i) => {
    const id = 'o' + String(i + 1).padStart(3, '0');
    const orbit = read(join(i < 3 ? 'orbits' : 'witnesses', id + '.json'));
    if (i < 32) writeFileSync(join(existing, id + '.json'), JSON.stringify(orbit));
    return { id, spec: loadSpec('desk/items', id), orbit };
  });
  const fields = new Map([...new Set(slots.map(({ spec }) => spec.field))]
    .map((name) => [name, loadField(name)]));
  let relabelAttempts = 0;
  for (const from of slots) {
    for (const to of slots) {
      if (from.id === to.id || from.spec.field !== to.spec.field) continue;
      const relabel = { ...from.orbit, id: to.id, title: 'A New Orbit', detections: from.orbit.detections.toReversed() };
      assert.throws(() => judge(JSON.stringify(relabel), to.id, to.spec, fields.get(to.spec.field)),
        /anchor|orbit class|nights|detections|days|RMS|residual/);
      relabelAttempts++;
    }
  }
  assert.equal(relabelAttempts, 150);
  const file = join(dir, 'o033.json');
  writeFileSync(file, JSON.stringify(slots.at(-1).orbit).padEnd(8192));
  const times = [];
  for (let repetition = 0; repetition < 3; repetition++) {
    const start = performance.now();
    const child = spawnSync(process.execPath, ['tools/desk-check/orbit.mjs', file, '--existing', existing],
      { encoding: 'utf8', timeout: 20_000 });
    times.push(performance.now() - start);
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stdout + child.stderr);
    assert.match(child.stdout, /^ACCEPTED: o033/);
  }
  t.diagnostic(`8192-byte entry against 32 other orbits, including Node startup: ${times.map((time) => time.toFixed(1)).join(', ')} ms`);
});

test('the CLI accepts six catalogues and rejects a seventh before trying to read it', {
  skip: !existsSync('witnesses/o033.json') && 'private calibrations excluded from distribution',
}, (t) => {
  const dir = mkdtempSync(resolve('.orbit-field-budget-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const existing = join(dir, 'existing');
  const specs = join(dir, 'specs');
  mkdirSync(existing);
  mkdirSync(specs);
  for (const id of ['o001', 'o002', 'o003', 'o009', 'o019', 'o029']) {
    writeFileSync(join(specs, `${id}.json`), readFileSync(`desk/items/${id}.json`));
    if (id !== 'o001') {
      const source = id <= 'o003' ? 'orbits' : 'witnesses';
      writeFileSync(join(existing, `${id}.json`), readFileSync(`${source}/${id}.json`));
    }
  }
  const run = () => {
    const child = spawnSync(process.execPath, ['tools/desk-check/orbit.mjs', 'orbits/o001.json',
      '--existing', existing, '--specs', specs], { encoding: 'utf8', timeout: 20_000 });
    assert.ifError(child.error);
    assert.equal(child.stderr, '');
    return child;
  };
  const accepted = run();
  assert.equal(accepted.status, 0, accepted.stdout);
  assert.match(accepted.stdout, /^ACCEPTED: o001 /);

  const seventh = read('desk/items/o033.json');
  seventh.spec.field = 'missing-seventh-field';
  writeFileSync(join(specs, 'o033.json'), JSON.stringify(seventh));
  writeFileSync(join(existing, 'o033.json'), readFileSync('witnesses/o033.json'));
  const rejected = run();
  assert.equal(rejected.status, 1, rejected.stdout);
  assert.equal(rejected.stdout, 'REJECTED: field work budget exceeded: maximum 6 pinned catalogues; o033 requires a seventh\n');
});

test('invalid checker options return a one-line rejection', () => {
  const run = (...args) => {
    const child = spawnSync(process.execPath, ['tools/desk-check/orbit.mjs', ...args],
      { encoding: 'utf8', timeout: 20_000 });
    assert.ifError(child.error);
    assert.equal(child.stderr, '');
    return child;
  };
  const rejected = run('--unknown-option');
  assert.equal(rejected.status, 1);
  assert.match(rejected.stdout, /^REJECTED: Unknown option '--unknown-option'[^\r\n]*\n$/);
  const accepted = run('orbits/o001.json', '--id', 'o001');
  assert.equal(accepted.status, 0, accepted.stdout);
  assert.match(accepted.stdout, /^ACCEPTED: o001 /);
});
