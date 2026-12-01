import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { predict, RAD } from '../src/kepler.js';
import { surveys } from '../src/appearance.js';
export function thumbnail(piece, field, open) {
  const { color, short } = surveys[piece.field],
    epoch = field.epoch_mjd;
  const last = Math.max(...field.detections.map((d) => d.mjd));
  const el = open ? field.search[piece.id].trial : piece.elements;
  const observations = open ? [] : field.detections.filter((d) => piece.detections.includes(d.id));
  const start = open ? epoch + 0.18 : Math.min(...observations.map((d) => d.mjd));
  const end = open ? last : Math.max(...observations.map((d) => d.mjd));
  const path = Array.from({ length: 55 }, (_, i) => predict(el, start + ((end - start) * i) / 54, field));
  const ra = path[0].ra_deg,
    cos = Math.cos(path[0].dec_deg * RAD);
  const plane = (p) => [(((p.ra_deg - ra + 540) % 360) - 180) * cos, p.dec_deg - path[0].dec_deg];
  const pts = path.map(plane);
  const xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]);
  const mx = (Math.max(...xs) + Math.min(...xs)) / 2,
    my = (Math.max(...ys) + Math.min(...ys)) / 2;
  const scale = Math.min(
    244 / Math.max(0.05, Math.max(...xs) - Math.min(...xs)),
    93 / Math.max(0.05, Math.max(...ys) - Math.min(...ys))
  );
  const xy = (p) => {
    const [x, y] = plane(p);
    return [(160 + (mx - x) * scale).toFixed(1), (90 + (my - y) * scale).toFixed(1)];
  };
  const dot = (x, y, r, attrs) => '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" ' + attrs + '/>';
  const segments = path.map((p, i) => (i ? 'L' : 'M') + xy(p).join(' ')).join('');
  let stars = '';
  // Real field detections with a bounded deterministic sample.
  for (const d of field.detections) {
    const [x, y] = xy(d);
    if (x > 0 && x < 320 && y > 0 && y < 180 && stars.length < 7400)
      stars += dot(x, y, d.mag < 20 ? 1.15 : 0.72, 'fill="#bac8da" opacity=".6"');
  }
  const markers = open ? path.filter((_, i) => i % 9 === 0) : observations;
  const labels = open ? piece.tier.toUpperCase() : 'MJD ' + Math.floor(start);
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180"><title>' +
    piece.id +
    ' ' +
    short +
    ' ' +
    (open ? 'search prior' : 'linked sky track') +
    '</title><defs><pattern id="g" width="32" height="30" patternUnits="userSpaceOnUse"><path d="M32 0H0V30" fill="none" stroke="#859ab4" opacity=".15"/></pattern><radialGradient id="h"><stop stop-color="' +
    color +
    '" stop-opacity=".14"/><stop offset="1" stop-color="' +
    color +
    '" stop-opacity="0"/></radialGradient></defs><rect width="320" height="180" fill="#111923"/><rect width="320" height="180" fill="url(#h)"/><rect width="320" height="180" fill="url(#g)"/>' +
    stars +
    '<path d="' +
    segments +
    '" fill="none" stroke="' +
    color +
    '" stroke-width="1.6" ' +
    (open ? 'stroke-dasharray="4 4"' : '') +
    '/>' +
    markers
      .map((d) => {
        const [x, y] = xy(d);
        return dot(x, y, 5, 'fill="' + color + '" opacity=".18"') + dot(x, y, 2.3, 'fill="' + color + '"');
      })
      .join('') +
    '<g font-family="monospace" font-size="22" fill="#d0d7e0"><text x="12" y="27">' +
    short +
    ' / ' +
    piece.id.toUpperCase() +
    '</text><text x="308" y="172" text-anchor="end">' +
    labels +
    '</text></g></svg>\n'
  );
}
export function makeThumbs(index, root) {
  mkdirSync(join(root, 'thumbs'), { recursive: true });
  const cache = new Map();
  const active = new Map(index.orbits.map((orbit) => [orbit.id, orbit]));
  const generated = new Set();
  for (const file of readdirSync(join(root, 'desk/items')).sort()) {
    const item = JSON.parse(readFileSync(join(root, 'desk/items', file)));
    const id = item.item_id,
      name = item.spec.field;
    if (!cache.has(name)) cache.set(name, JSON.parse(readFileSync(join(root, 'fields', name + '.json'))));
    const field = cache.get(name),
      orbit = active.get(id);
    if (orbit) {
      writeFileSync(join(root, orbit.preview), thumbnail(orbit, field, false));
      generated.add(orbit.preview);
    }
    if (!generated.has(item.detail.preview)) {
      const ghost = { id, field: name, tier: item.detail.tier };
      writeFileSync(join(root, item.detail.preview), thumbnail(ghost, field, true));
      generated.add(item.detail.preview);
    }
  }
  for (const name of readdirSync(join(root, 'thumbs'))) {
    const path = 'thumbs/' + name;
    if (/^(slot-)?o\d{3}\.svg$/.test(name) && !generated.has(path)) unlinkSync(join(root, path));
  }
}
if (import.meta.main) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const orbits = [];
  for (const file of readdirSync(join(root, 'orbits')).sort()) {
    if (!/^o\d{3}\.json$/.test(file)) continue;
    const orbit = JSON.parse(readFileSync(join(root, 'orbits', file)));
    orbits.push({ ...orbit, preview: 'thumbs/' + orbit.id + '.svg' });
  }
  makeThumbs({ orbits }, root);
}
