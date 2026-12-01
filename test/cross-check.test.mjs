import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

const k = 0.01720209895,
  rad = Math.PI / 180;
function bisect(M, e) {
  let lo = M - 1,
    hi = M + 1;
  for (let i = 0; i < 65; i++) {
    const x = (lo + hi) / 2;
    if (x - e * Math.sin(x) < M) lo = x;
    else hi = x;
  }
  return (lo + hi) / 2;
}
function rotate(x, y, o) {
  const turn = (x, y, angle) => [
    x * Math.cos(angle) - y * Math.sin(angle),
    x * Math.sin(angle) + y * Math.cos(angle),
  ];
  const [p, q] = turn(x, y, o.omega_deg * rad);
  return [...turn(p, q * Math.cos(o.i_deg * rad), o.Omega_deg * rad), q * Math.sin(o.i_deg * rad)];
}
// Propagate from a Cartesian epoch state using the universal anomaly and Lagrange f,g.
function reference(o, days) {
  const a = o.a_au,
    e = o.e,
    b = Math.sqrt(1 - e * e);
  const E = bisect(o.M0_deg * rad, e),
    r = a * (1 - e * Math.cos(E));
  const pos = rotate(a * (Math.cos(E) - e), a * b * Math.sin(E), o);
  const vel = rotate((-k * Math.sqrt(a) * Math.sin(E)) / r, (k * Math.sqrt(a) * b * Math.cos(E)) / r, o);
  const dot = pos.reduce((v, h, i) => v + h * vel[i], 0);
  function terms(x) {
    const u = x / Math.sqrt(a);
    return [2 * a * Math.sin(u / 2) ** 2, a ** 1.5 * (u - Math.sin(u))];
  }
  let lo = -200,
    hi = 200;
  for (let j = 0; j < 72; j++) {
    const x = (lo + hi) / 2,
      [C, S] = terms(x);
    if ((dot / k) * C + (1 - r / a) * S + r * x < k * days) lo = x;
    else hi = x;
  }
  const [C, S] = terms((hi + lo) / 2);
  return pos.map((p, i) => (1 - C / r) * p + (days - S / k) * vel[i]);
}
test('384 elliptic orbits agree with independent bisection and universal-variable propagation', async () => {
  assert.ok(existsSync(new URL('../src/kepler.js', import.meta.url)), 'shared propagator required');
  const { position, eccentricAnomaly, predict, separation } = await import('../src/kepler.js');
  let s = 777;
  const next = () => (s = (Math.imul(1664525, s) + 1013904223) >>> 0) / 2 ** 32;
  for (let j = 0; j < 384; j++) {
    const o = {
      a_au: 0.5 + 39.5 * next(),
      e: 0.85 * next(),
      i_deg: 90 * next(),
      Omega_deg: 360 * next(),
      omega_deg: 360 * next(),
      M0_deg: 360 * next(),
    };
    const dt = 90 * next() - 45,
      M = o.M0_deg * rad;
    assert.ok(Math.abs(Math.sin(eccentricAnomaly(M, o.e)) - Math.sin(bisect(M, o.e))) < 1e-12);
    const expected = reference(o, dt);
    assert.ok(Math.hypot(...position(o, dt).map((v, i) => v - expected[i])) < 2e-11);
    // Three Cartesian cubic polynomials, sampled at adjacent knots.
    const earth = (t) => [1 + 0.001 * t * t, -0.01 * t + 0.000001 * t ** 3, 0.0001 * t];
    const velocity = (t) => [0.002 * t, -0.01 + 0.000003 * t * t, 0.0001];
    const day = Math.floor(dt),
      field = {
        epoch_mjd: 0,
        earth_start: day,
        earth: [day, day + 1].map((t) => [...earth(t), ...velocity(t)]),
      };
    let emit = dt,
      geo;
    for (let h = 0; h < 3; h++) {
      geo = reference(o, emit).map((v, i) => v - earth(dt)[i]);
      emit = dt - Math.hypot(...geo) / 173.144632674;
    }
    const [x, y, z] = geo,
      ob = 23.4392911 * rad;
    const lat = Math.asin((y * Math.sin(ob) + z * Math.cos(ob)) / Math.hypot(...geo)) / rad;
    const lon = Math.atan2(y * Math.cos(ob) - z * Math.sin(ob), x) / rad;
    assert.ok(separation(predict(o, dt, field), { ra_deg: lon, dec_deg: lat }) < 0.00001);
  }
});

function skyReference(o, t) {
  const earth = [1, 0.014 * t, 0];
  let emit = t,
    geo;
  for (let i = 0; i < 3; i++) {
    geo = reference(o, emit).map((v, j) => v - earth[j]);
    emit = t - Math.hypot(...geo) / 173.144632674;
  }
  const [x, y, z] = geo,
    ob = 23.4392911 * rad;
  return {
    ra_deg: Math.atan2(y * Math.cos(ob) - z * Math.sin(ob), x) / rad,
    dec_deg: Math.asin((y * Math.sin(ob) + z * Math.cos(ob)) / Math.hypot(...geo)) / rad,
  };
}
function angleArcsec(a, b) {
  const unit = (p) => [
    Math.cos(p.dec_deg * rad) * Math.cos(p.ra_deg * rad),
    Math.cos(p.dec_deg * rad) * Math.sin(p.ra_deg * rad),
    Math.sin(p.dec_deg * rad),
  ];
  const x = unit(a),
    y = unit(b);
  const cross = x.map((_, i) => x[(i + 1) % 3] * y[(i + 2) % 3] - x[(i + 2) % 3] * y[(i + 1) % 3]);
  return (
    (Math.atan2(
      Math.hypot(...cross),
      x.reduce((s, v, i) => s + v * y[i], 0)
    ) *
      3600) /
    rad
  );
}
test('360 linked catalogues give the same pass/fail decision under the Cartesian reference', async () => {
  const { judge } = await import('../tools/desk-check/orbit.mjs');
  let pass = 0,
    fail = 0;
  for (let n = 0; n < 360; n++) {
    const el = {
      a_au: 0.6 + (n % 29) * 0.19,
      e: (n % 18) * 0.049,
      i_deg: n % 90,
      Omega_deg: (n * 13) % 360,
      omega_deg: (n * 7) % 360,
      M0_deg: (n * 19) % 360,
    };
    const sky = Array.from({ length: 6 }, (_, i) => skyReference(el, i * 5 + 0.18));
    const detections = sky.map((p, i) => ({
      ...p,
      id: 'd000' + i,
      mjd: i * 5 + 0.18,
      night_idx: i,
      mag: 20,
      dec_deg: p.dec_deg + (n % 3 === 0 && i === 2 ? 2.2 : n % 3 === 1 ? 0.83 : 0.35) / 3600,
    }));
    const field = {
      name: 'reference',
      epoch_mjd: 0,
      earth_start: 0,
      earth: Array.from({ length: 28 }, (_, i) => [1, i * 0.014, 0, 0, 0.014, 0]),
      detections,
    };
    const limits = {
      field: field.name,
      min_detections: 5,
      min_nights: 5,
      min_arc_days: 18,
      min_motion_deg: 0.05,
      max_single_arcsec: 2,
      max_rms_arcsec: 0.8,
      min_track_distance_arcsec: 60,
      anchor_radius_deg: 0.35,
      anchor: sky[0],
      orbit_class: {},
    };
    const piece = {
      id: 'o004',
      field: field.name,
      epoch_mjd: 0,
      detections: detections.map((d) => d.id),
      elements: el,
      title: 'Reference',
    };
    const errors = detections.map((d, i) => angleArcsec(d, sky[i]));
    const motion = Math.max(...detections.map((d) => angleArcsec(d, detections[0]))) / 3600;
    const expected =
      el.a_au * (1 - el.e) >= 0.25 &&
      motion >= 0.05 &&
      Math.max(...errors) <= 2 &&
      Math.hypot(...errors) / Math.sqrt(6) <= 0.8;
    let ok = true;
    try {
      judge(JSON.stringify(piece), piece.id, limits, field);
    } catch {
      ok = false;
    }
    assert.equal(ok, expected, 'case ' + n);
    if (ok) pass++;
    else fail++;
  }
  assert.ok(pass > 100 && fail > 200);
});
