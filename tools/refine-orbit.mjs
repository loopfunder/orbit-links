// Damped least squares for a contributor's proposed association. No catalogue search.
import { readFileSync } from 'node:fs';
import { predict, RAD } from '../src/kepler.js';
import { loadField, ID_RE } from './desk-check/orbit.mjs';

function offset(d, p) {
  return [
    (((d.ra_deg - p.ra_deg + 540) % 360) - 180) * Math.cos(p.dec_deg * RAD) * 3600,
    (d.dec_deg - p.dec_deg) * 3600,
  ];
}
function solve(A, b) {
  const a = A.map((r, i) => [...r, b[i]]);
  for (let j = 0; j < 6; j++) {
    let pivot = j;
    for (let i = j + 1; i < 6; i++) if (Math.abs(a[i][j]) > Math.abs(a[pivot][j])) pivot = i;
    [a[j], a[pivot]] = [a[pivot], a[j]];
    const scale = a[j][j];
    if (Math.abs(scale) < 1e-18) throw new Error('singular normal equation');
    for (let k = j; k < 7; k++) a[j][k] /= scale;
    for (let i = 0; i < 6; i++)
      if (i !== j) {
        const factor = a[i][j];
        for (let k = j; k < 7; k++) a[i][k] -= factor * a[j][k];
      }
  }
  return a.map((r) => r[6]);
}
export function refine(el, points, field) {
  const keys = Object.keys(el),
    scale = [0.002, 0.002, 0.1, 0.1, 0.1, 0.1];
  let damping = 0.0001;
  const residuals = (o) => points.flatMap((d) => offset(d, predict(o, d.mjd, field)));
  const norm = (v) => v.reduce((s, x) => s + x * x, 0);
  for (let j = 0; j < 40; j++) {
    const b = residuals(el);
    const cols = keys.map((k, i) => {
      const delta = scale[i] * 0.0001,
        pert = residuals({ ...el, [k]: el[k] + delta });
      return pert.map((x, k) => (b[k] - x) / 0.0001);
    });
    const dot = (x, y) => x.reduce((s, v, i) => s + v * y[i], 0);
    const A = cols.map((x, i) => cols.map((y, j) => dot(x, y) + (i === j ? damping + 1e-5 : 0)));
    const step = solve(
      A,
      cols.map((x) => dot(x, b))
    );
    const trial = Object.fromEntries(keys.map((k, i) => [k, el[k] + step[i] * scale[i]]));
    if (trial.e < 0 || trial.e > 0.85 || trial.a_au < 0.5) {
      damping *= 8;
      continue;
    }
    if (norm(residuals(trial)) < norm(b)) {
      el = trial;
      damping = Math.max(1e-5, damping / 2);
    } else damping *= 4;
  }
  return el;
}

if (import.meta.main) {
  const [id, ...ids] = process.argv.slice(2);
  try {
    if (!ID_RE.test(id) || ids.length < 3 || ids.length > 64 || new Set(ids).size !== ids.length)
      throw new Error('usage: node tools/refine-orbit.mjs o004 dNNNN dNNNN dNNNN ... (3–64 distinct IDs)');
    const item = JSON.parse(readFileSync(new URL('../desk/items/' + id + '.json', import.meta.url)));
    const field = loadField(item.spec.field);
    const points = ids.map((key) => {
      const d = field.detections.find((p) => p.id === key);
      if (!d) throw new Error('unknown detection ' + key);
      return d;
    });
    const elements = refine(field.search[id].trial, points, field);
    const proposed = {
      id,
      field: field.name,
      title: 'Survey Arc ' + id.slice(1),
      epoch_mjd: field.epoch_mjd,
      detections: ids,
      elements,
    };
    console.log(JSON.stringify(proposed, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
