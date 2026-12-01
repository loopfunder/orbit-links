// Distances in AU, times in days. Angles at the file boundary are degrees.
export const RAD = Math.PI / 180;
export const GAUSS = 0.01720209895;
const TAU = Math.PI * 2;

export function eccentricAnomaly(mean, e) {
  const m = ((((mean + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  let E = e < 0.8 ? m : Math.sign(m) * Math.PI;
  for (let n = 0; n < 30; n++) {
    const step = (E - e * Math.sin(E) - m) / (1 - e * Math.cos(E));
    E -= step;
    if (Math.abs(step) < 1e-13) return E;
  }
  throw new Error('Kepler iteration failed to converge within 30 steps');
}

export function position(el, days) {
  const { a_au: a, e } = el;
  const E = eccentricAnomaly(el.M0_deg * RAD + (GAUSS * days) / a ** 1.5, e);
  const x = a * (Math.cos(E) - e),
    y = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const w = el.omega_deg * RAD,
    node = el.Omega_deg * RAD,
    inc = el.i_deg * RAD;
  const p = x * Math.cos(w) - y * Math.sin(w),
    q = x * Math.sin(w) + y * Math.cos(w);
  return [
    p * Math.cos(node) - q * Math.cos(inc) * Math.sin(node),
    p * Math.sin(node) + q * Math.cos(inc) * Math.cos(node),
    q * Math.sin(inc),
  ];
}

export function earthAt(t, field) {
  const day = t - field.earth_start;
  if (day < 0 || day > field.earth.length - 1)
    throw new Error('observation outside pinned Earth ephemeris');
  const i = Math.min(Math.floor(day), field.earth.length - 2),
    u = day - i;
  const left = field.earth[i],
    right = field.earth[i + 1];
  return [0, 1, 2].map(
    (j) =>
      (1 + 2 * u) * (1 - u) ** 2 * left[j] +
      u * (1 - u) ** 2 * left[j + 3] +
      u * u * (3 - 2 * u) * right[j] +
      u * u * (u - 1) * right[j + 3]
  );
}

export function predict(el, mjd, field) {
  const obs = earthAt(mjd, field),
    day = mjd - field.epoch_mjd;
  let emit = day,
    geo;
  for (let pass = 0; pass <= 2; pass++) {
    geo = position(el, emit).map((v, i) => v - obs[i]);
    const distance = Math.hypot(...geo);
    if (!distance || !Number.isFinite(distance)) throw new Error('undefined geocentric direction');
    emit = day - distance / 173.144632674;
  }
  const [x, y, z] = geo,
    ob = 23.4392911 * RAD;
  const Y = y * Math.cos(ob) - z * Math.sin(ob),
    Z = y * Math.sin(ob) + z * Math.cos(ob);
  return { ra_deg: (Math.atan2(Y, x) / RAD + 360) % 360, dec_deg: Math.atan2(Z, Math.hypot(x, Y)) / RAD };
}

export function separation(p, q) {
  const a = p.dec_deg * RAD,
    b = q.dec_deg * RAD,
    d = (p.ra_deg - q.ra_deg) * RAD;
  const h = Math.sin((a - b) / 2) ** 2 + Math.cos(a) * Math.cos(b) * Math.sin(d / 2) ** 2;
  return (7200 / RAD) * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))));
}

export function orbitPath(el, steps = 180) {
  const period = (2 * Math.PI * el.a_au ** 1.5) / GAUSS;
  return Array.from({ length: steps + 1 }, (_, i) => position(el, (period * i) / steps));
}
