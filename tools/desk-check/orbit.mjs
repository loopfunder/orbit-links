#!/usr/bin/env node
// The checker runs from trusted base code and reads the contribution as data.
// node tools/desk-check/orbit.mjs orbits/o004.json [--id o004] [--existing orbits] [--specs desk/items]
// node base/tools/desk-check/orbit.mjs --gate scratch/gate.json --existing base/orbits --specs base/desk/items --out scratch
import { createHash } from 'node:crypto';
import { statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { predict, separation } from '../../src/kepler.js';
import { decodeUtf8, finish, readBoundedFile } from './lib/common.mjs';
import { parseStrictJson } from './lib/strict-json.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const MAX_ORBIT_BYTES = 8192;
const MAX_FIELD_BYTES = 1_200_000;
const MAX_FIELDS = 6;
const MAX_SLOTS = 33;
const MAX_LINKED_DETECTIONS = 64;
const MAX_FIELD_DETECTIONS = 6000;
const COMPARISON_DAYS = [0.18, 12, 24];
export const ID_RE = /^o(?:00[1-9]|0[12][0-9]|03[0-3])$/;
const validId = (id) => typeof id === 'string' && id.length === 4 && ID_RE.test(id);
const fail = (message) => {
  throw new Error(message);
};
export const readOrbitBytes = (path) => readBoundedFile(path, MAX_ORBIT_BYTES);
export function decodeOrbit(bytes) {
  const { text, reason } = decodeUtf8(bytes);
  if (reason) fail(reason);
  return text;
}
function parseData(text, depth, numberTokens) {
  if (typeof text !== 'string') fail('orbit data must be text');
  if (Buffer.byteLength(text) > MAX_ORBIT_BYTES)
    fail(`too large to verify: maximum ${MAX_ORBIT_BYTES} bytes`);
  return parseStrictJson(text, { maxDepth: depth, maxLength: MAX_ORBIT_BYTES, numberTokens });
}
function keys(obj, names) {
  if (
    !obj ||
    Array.isArray(obj) ||
    typeof obj !== 'object' ||
    Object.keys(obj).length !== names.length ||
    names.some((k) => !Object.hasOwn(obj, k))
  )
    fail('use exactly these fields: ' + names.join(', '));
}
const elementKeys = ['a_au', 'e', 'i_deg', 'Omega_deg', 'omega_deg', 'M0_deg'];
const thresholds = [
  'min_detections',
  'min_nights',
  'min_arc_days',
  'max_single_arcsec',
  'max_rms_arcsec',
  'min_motion_deg',
  'min_track_distance_arcsec',
  'anchor_radius_deg',
];
function validateSpec(s) {
  keys(s, ['field', 'orbit_class', 'anchor', ...thresholds]);
  if (
    !/^[a-z][a-z0-9-]{1,40}$/.test(s.field) ||
    thresholds.some((k) => !Number.isFinite(s[k]) || s[k] <= 0)
  )
    fail('invalid base item limits');
  keys(s.anchor, ['ra_deg', 'dec_deg']);
  if (!Number.isFinite(s.anchor.ra_deg) || !Number.isFinite(s.anchor.dec_deg)) fail('invalid base anchor');
}
export function loadSpec(dir, id) {
  if (!validId(id)) fail('invalid item id: use o001 through o033');
  const item = parseData(decodeOrbit(readOrbitBytes(join(dir, id + '.json'))), 5);
  if (item.item_id !== id || item.slot_path !== 'orbits/' + id + '.json')
    fail('item_id and slot_path must match the slot');
  validateSpec(item.spec);
  return item.spec;
}
export function loadField(name) {
  if (!/^[a-z][a-z0-9-]{1,40}$/.test(name)) fail('invalid base field name');
  const field = JSON.parse(decodeOrbit(readBoundedFile(join(ROOT, 'fields', name + '.json'), MAX_FIELD_BYTES)));
  if (field?.name !== name) fail(`invalid base field: name must be ${name}`);
  if (!Array.isArray(field.earth)) fail(`invalid base field ${name}: earth must be an array`);
  if (!Array.isArray(field.detections)) fail(`invalid base field ${name}: detections must be an array`);
  if (field.earth.length < 2 || field.earth.length > 64)
    fail(`invalid base field ${name}: need 2–64 Earth ephemeris knots; found ${field.earth.length}`);
  if (field.detections.length < 200 || field.detections.length > MAX_FIELD_DETECTIONS)
    fail(`invalid base field ${name}: need 200–${MAX_FIELD_DETECTIONS} catalogue detections; found ${field.detections.length}`);
  return field;
}
// Physical bounds compare submitted decimal values. Keep the sign of
// tiny nonzero values, but cap the denominator well beyond the precision
// a 64-character semimajor axis can carry near a perihelion boundary.
function decimal(token) {
  const [mantissa, exponent = '0'] = token.toLowerCase().split('e');
  const [integer, fraction = ''] = mantissa.split('.');
  const numerator = BigInt(integer + fraction);
  if (numerator === 0n) return [0n, 1n];
  const shift = Math.max(-192, Number(exponent) - fraction.length);
  if (shift >= 0) return [numerator * 10n ** BigInt(shift), 1n];
  return [numerator, 10n ** BigInt(-shift)];
}
function compareDecimal([numerator, denominator], limit) {
  const [limitNumerator, limitDenominator] = decimal(String(limit));
  return numerator * limitDenominator - limitNumerator * denominator;
}
function physical(el, limits, numberTokens) {
  keys(el, elementKeys);
  const exact = new Map();
  for (const [i, key] of elementKeys.entries()) {
    const lo = i === 0 ? 0.5 : 0,
      hi = [40, 0.85, 90, 360, 360, 360][i];
    const rangeError = () => fail(key + ' must be in ' + (i >= 3 ? '[0, 360)' : '[' + lo + ', ' + hi + ']'));
    if (!Number.isFinite(el[key])) rangeError();
    const value = decimal(numberTokens.get(el).get(key));
    const upper = compareDecimal(value, hi);
    if (compareDecimal(value, lo) < 0n || (i >= 3 ? upper >= 0n : upper > 0n)) rangeError();
    // A valid angle immediately below 360 can round up in binary64.
    if (i >= 3 && el[key] === 360) el[key] = 359.99999999999994;
    exact.set(key, value);
  }
  const [a, aScale] = exact.get('a_au');
  const [e, eScale] = exact.get('e');
  const q = [a * (eScale - e), aScale * eScale];
  if (compareDecimal(q, 0.25) < 0n) fail('perihelion from the submitted decimals is below 0.25 AU');
  const values = { min_a: 'a_au', max_a: 'a_au', min_i: 'i_deg', min_e: 'e', max_q: 'q' };
  for (const [key, limit] of Object.entries(limits)) {
    if (!Object.hasOwn(values, key) || !Number.isFinite(limit)) fail('invalid base class bound');
    const element = values[key];
    const difference = compareDecimal(element === 'q' ? q : exact.get(element), limit);
    if (key.startsWith('min') ? difference < 0n : difference > 0n) {
      const quantity = element === 'q' ? 'perihelion in AU' : element;
      const bound = key.startsWith('min') ? 'at least' : 'at most';
      fail(`orbit class ${key}: submitted ${quantity} must be ${bound} ${limit}`);
    }
  }
}
// Preserve the side of the limit in a rejection, even one binary64 step away.
function measured(value, digits, limit) {
  const label = value.toFixed(digits);
  return Math.sign(Number(label) - limit) === Math.sign(value - limit) ? label : String(value);
}
export function judge(text, id, spec, field) {
  if (!validId(id)) fail('invalid slot id');
  validateSpec(spec);
  const numberTokens = new WeakMap();
  const orbit = parseData(text, 2, numberTokens);
  keys(orbit, ['id', 'field', 'title', 'epoch_mjd', 'detections', 'elements']);
  if (orbit.id !== id) fail('id must match ' + id);
  if (orbit.field !== spec.field || field.name !== spec.field) fail('field must be ' + spec.field);
  if (orbit.epoch_mjd !== field.epoch_mjd ||
      compareDecimal(decimal(numberTokens.get(orbit).get('epoch_mjd')), field.epoch_mjd) !== 0n)
    fail('epoch_mjd must be ' + field.epoch_mjd);
  if (
    typeof orbit.title !== 'string' ||
    [...orbit.title].length > 60 ||
    !/^[\p{L}\p{N}](?:[\p{L}\p{M}\p{N} '’-]*[\p{L}\p{M}\p{N}])?$/u.test(orbit.title) ||
    /[\p{Default_Ignorable_Code_Point}\p{C}\p{Zl}\p{Zp}]/u.test(orbit.title)
  )
    fail('title needs 1–60 plain letters, numbers, marks, spaces, apostrophes or hyphens');
  physical(orbit.elements, spec.orbit_class, numberTokens);
  const ids = orbit.detections;
  const minimum = Math.max(5, spec.min_detections);
  if (!Array.isArray(ids) || ids.length > MAX_LINKED_DETECTIONS || ids.length < minimum)
    fail(
      `submit ${minimum}–${MAX_LINKED_DETECTIONS} detections; found ${Array.isArray(ids) ? ids.length : 0}`
    );
  if (new Set(ids).size !== ids.length) fail('duplicate detection id; use each exposure point once');
  if (field.detections.length > MAX_FIELD_DETECTIONS)
    fail(`too large to verify: maximum ${MAX_FIELD_DETECTIONS} catalogue detections`);
  const lookup = new Map(field.detections.map((d) => [d.id, d]));
  const obs = ids
    .map((id) => {
      if (typeof id !== 'string' || !/^d[0-9]{4}$/.test(id) || !lookup.has(id))
        fail('unknown detection id; use an id from ' + field.name);
      return lookup.get(id);
    })
    .sort((a, b) => a.mjd - b.mjd);
  const nights = new Set(obs.map((d) => d.night_idx)).size;
  if (nights < spec.min_nights) fail(nights + ' nights; need ' + spec.min_nights);
  if (new Set(obs.map((d) => d.mjd)).size !== obs.length)
    fail('use at most one detection per exposure time');
  const start = obs[0].mjd,
    arc = obs.at(-1).mjd - start;
  if (arc < spec.min_arc_days) fail(measured(arc, 2, spec.min_arc_days) + ' days; need ' + spec.min_arc_days);
  const bins = new Set(obs.map((d) => Math.min(2, Math.floor((3 * (d.mjd - start)) / arc))));
  if (bins.size < 3)
    fail('observations occupy ' + bins.size + ' of 3 time bins; recover a middle-arc detection');
  // At most 64 detection predictions and three comparison predictions per fit.
  const prediction = (mjd, label) => {
    try {
      return predict(orbit.elements, mjd, field);
    } catch (error) {
      fail(`cannot predict ${label} at MJD ${mjd}: ${error.message}`);
    }
  };
  const track = COMPARISON_DAYS.map((day) => prediction(field.epoch_mjd + day, `comparison day +${day}`));
  const offset = separation(track[0], spec.anchor) / 3600;
  if (!(offset <= spec.anchor_radius_deg))
    fail('anchor offset ' + measured(offset, 4, spec.anchor_radius_deg) + '°; maximum ' + spec.anchor_radius_deg + '°');
  const motion = Math.max(...obs.map((d) => separation(obs[0], d))) / 3600;
  if (motion < spec.min_motion_deg)
    fail('sky motion ' + measured(motion, 4, spec.min_motion_deg) + '°; need ' + spec.min_motion_deg + '°');
  const residuals = obs.map((d) => {
    const r = separation(d, prediction(d.mjd, `detection ${d.id}`));
    if (!(r <= spec.max_single_arcsec))
      fail(d.id + ' residual ' + measured(r, 4, spec.max_single_arcsec) + ' arcsec; maximum ' + spec.max_single_arcsec);
    return r;
  });
  const rms = Math.sqrt(residuals.reduce((a, b) => a + b * b, 0) / obs.length);
  if (!(rms <= spec.max_rms_arcsec))
    fail('RMS ' + measured(rms, 4, spec.max_rms_arcsec) + ' arcsec; maximum ' + spec.max_rms_arcsec);
  return {
    orbit,
    track,
    stats: {
      field: field.name,
      nights,
      dets: obs.length,
      arc,
      motion,
      rms,
      peak: Math.max(...residuals),
      a: orbit.elements.a_au,
      e: orbit.elements.e,
    },
  };
}
export function checkDistinct(candidate, existing, spec) {
  if (existing.length > MAX_SLOTS) fail(`too large to verify: inventory exceeds ${MAX_SLOTS} slots`);
  for (const other of existing) {
    const o = other.orbit;
    const shared =
      candidate.orbit.field === o.field
        ? candidate.orbit.detections.filter((id) => o.detections.includes(id)).length
        : 0;
    if (shared >= 2)
      fail('overlap with orbits/' + o.id + '.json: ' + shared + ' shared detection IDs, maximum 1');
    const distance = Math.sqrt(
      candidate.track.reduce((sum, p, i) => sum + separation(p, other.track[i]) ** 2, 0) /
        COMPARISON_DAYS.length
    );
    if (!(distance >= spec.min_track_distance_arcsec))
      fail(
        'track distance from orbits/' +
          o.id +
          '.json is ' +
          measured(distance, 3, spec.min_track_distance_arcsec) +
          ' arcsec; need ' +
          spec.min_track_distance_arcsec
      );
  }
}
export function checkAgainstBase({ text, itemId, existing, specs, skipId }) {
  const legacy = parseData(decodeOrbit(readOrbitBytes(join(ROOT, 'desk/legacy.json'))), 1);
  if (!Array.isArray(legacy) || legacy.length)
    fail('invalid base legacy list: all Orbit Links slots require the quality floor');
  if (!statSync(existing).isDirectory()) fail('missing merged orbit folder');
  const fields = new Map();
  const fit = (input, id) => {
    const spec = loadSpec(specs, id);
    if (!fields.has(spec.field)) {
      if (fields.size >= MAX_FIELDS)
        fail(`field work budget exceeded: maximum ${MAX_FIELDS} pinned catalogues; ${id} requires a seventh`);
      fields.set(spec.field, loadField(spec.field));
    }
    return { result: judge(input, id, spec, fields.get(spec.field)), spec };
  };
  const { result, spec } = fit(text, itemId);
  const prior = [];
  for (let n = 1; n <= MAX_SLOTS; n++) {
    const id = 'o' + String(n).padStart(3, '0');
    if (id === skipId) continue;
    let bytes;
    try {
      bytes = readOrbitBytes(join(existing, id + '.json'));
    } catch (e) {
      if (e.code === 'ENOENT') continue;
      throw e;
    }
    const base = fit(decodeOrbit(bytes), id);
    checkDistinct(base.result, prior, base.spec);
    prior.push(base.result);
  }
  checkDistinct(result, prior, spec);
  return result;
}
export function statsSummary(id, s) {
  return (
    id +
    ' (field=' +
    s.field +
    ', nights=' +
    s.nights +
    ', dets=' +
    s.dets +
    ', rms=' +
    s.rms.toFixed(3) +
    'arcsec, a=' +
    s.a.toFixed(4) +
    'AU, e=' +
    s.e.toFixed(4) +
    ')'
  );
}
function main() {
  let out;
  let itemId;
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: Object.fromEntries(
        ['gate', 'out', 'id', 'existing', 'specs'].map((name) => [name, { type: 'string' }])
      ),
    });
    out = values.out ? resolve(values.out) : null;
    let file;
    let metadata;
    let skipId;
    if (values.gate) {
      if (!out || positionals.length || values.id)
        fail('use --gate and --out without a positional file or --id');
      metadata = parseData(decodeOrbit(readOrbitBytes(values.gate)), 4);
      itemId = metadata?.item_id;
      if (!validId(itemId) || metadata.path !== `orbits/${itemId}.json`)
        fail('gate.json needs a valid matching item id and slot path');
      if (metadata.kind === 'remove') {
        // The gate verified desk identity and the deletion. No contribution is read.
        return finish(out, {
          stage: 'orbit',
          kind: 'remove',
          accepted: true,
          item_id: itemId,
          summary: `removal of orbits/${itemId}.json by the desk`,
        });
      }
      if (metadata.kind !== 'add') fail('gate.json has an unknown kind');
      if (metadata.file !== 'submission.json') fail('gate.json must name the fixed submission.json file');
      if (!values.existing || !values.specs) fail('CI needs --existing and --specs from the base checkout');
      file = join(dirname(values.gate), 'submission.json');
    } else {
      if (positionals.length !== 1) {
        console.log(
          'usage: node tools/desk-check/orbit.mjs <orbit.json> [--id o004] [--existing orbits] [--specs desk/items]'
        );
        return 2;
      }
      [file] = positionals;
      itemId = values.id ?? basename(file, '.json');
      if (!validId(itemId) || basename(file) !== itemId + '.json')
        fail('the file name must be the slot ID followed by .json');
    }

    const existing = resolve(values.existing ?? join(ROOT, 'orbits'));
    if (!metadata && validId(itemId) && resolve(file) === join(existing, `${itemId}.json`)) skipId = itemId;
    const bytes = readOrbitBytes(file);
    if (
      metadata &&
      (metadata.bytes !== bytes.length ||
        metadata.sha256 !== createHash('sha256').update(bytes).digest('hex'))
    ) {
      fail('submission.json does not match the size and digest recorded by the gate');
    }
    const { stats } = checkAgainstBase({
      text: decodeOrbit(bytes),
      itemId,
      existing,
      skipId,
      specs: resolve(values.specs ?? join(ROOT, 'desk', 'items')),
    });
    return finish(out, {
      stage: 'orbit',
      accepted: true,
      item_id: itemId,
      summary: statsSummary(itemId, stats),
    });
  } catch (error) {
    return finish(out, {
      stage: 'orbit',
      accepted: false,
      reason: error.code === 'ENOENT' ? 'the gate or orbit file was not found' : error.message,
    });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.exitCode = main();
