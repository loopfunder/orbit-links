import { RAD, orbitPath, position, predict, earthAt } from './kepler.js';
import { surveys } from './appearance.js';

function surface(canvas) {
  const { width: w, height: h } = canvas.getBoundingClientRect();
  if (!w || !h) return null;
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(w * ratio);
  canvas.height = Math.round(h * ratio);
  const g = canvas.getContext('2d');
  g.scale(ratio, ratio);
  return { g, w, h };
}
function line(g, pts, color, width = 1, dash = []) {
  if (!pts.length) return;
  g.beginPath();
  pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.strokeStyle = color;
  g.lineWidth = width;
  g.setLineDash(dash);
  g.stroke();
  g.setLineDash([]);
}
function circle(g, x, y, r, fill, stroke) {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  if (fill) {
    g.fillStyle = fill;
    g.fill();
  }
  if (stroke) {
    g.strokeStyle = stroke;
    g.lineWidth = 1;
    g.stroke();
  }
}
function label(g, text, x, y, color, size = 9, align = 'left') {
  g.font = size + 'px "SFMono-Regular",Consolas,monospace';
  g.fillStyle = color;
  g.textAlign = align;
  g.fillText(text, x, y);
  g.textAlign = 'left';
}
function plotGrid(g, w, h, step) {
  for (let x = (w / 2) % step; x < w; x += step)
    line(
      g,
      [
        [x, 6],
        [x, h - 6],
      ],
      '#758eaa15'
    );
  for (let y = (h / 2) % step; y < h; y += step)
    line(
      g,
      [
        [4, y],
        [w - 4, y],
      ],
      '#758eaa15'
    );
}
const mappedPaths = new WeakMap();
export function drawMap(canvas, orbits, field, day = 0) {
  const frame = surface(canvas);
  if (!frame) return [];
  const { g, w, h } = frame,
    small = w < 430,
    paths = orbits.map((o) => {
      if (!mappedPaths.has(o)) mappedPaths.set(o, orbitPath(o.elements, 200));
      return mappedPaths.get(o);
    });
  const extent = Math.max(1.2, ...paths.map((p) => Math.max(...p.map((q) => Math.hypot(q[0], q[1])))));
  const scale = Math.min((w - 45) / (extent * 2), (h - 28) / (extent * 2)),
    cx = w * 0.49,
    cy = h * 0.5;
  const screen = ([x, y]) => [cx + x * scale, cy - y * scale];
  plotGrid(g, w, h, Math.max(23, scale));
  // Faint catalogue-paper cross ticks, kept separate from measured bodies.
  for (let n = 0; n < 80; n++) {
    const x = (n * 83.63 + 12.2) % w,
      y = (n * n * 17.41 + 5.8) % h;
    circle(g, x, y, n % 7 === 0 ? 1 : 0.52, '#9aaac652');
  }
  for (let r = 1; r <= Math.ceil(extent); r++) circle(g, cx, cy, r * scale, null, '#7a879b25');
  line(
    g,
    [
      [7, cy],
      [w - 8, cy],
    ],
    '#8494af32',
    1,
    [3, 5]
  );
  line(
    g,
    [
      [cx, 9],
      [cx, h - 10],
    ],
    '#8494af32',
    1,
    [3, 5]
  );
  if (!small)
    for (const d of [-3, -2, 2, 3])
      label(g, (d > 0 ? '+' : '') + d + ' AU', cx + d * scale + 4, cy + 13, '#8190a1', 8);
  const earth = field ? screen(earthAt(field.epoch_mjd + day, field)) : [];
  if (earth.length) {
    if (!mappedPaths.has(field)) mappedPaths.set(field, orbitPath(field.earth_elements, 160));
    line(g, mappedPaths.get(field).map(screen), '#9aafad88', 1, [3, 3]);
    circle(g, ...earth, 3.2, '#c8e8df');
    label(g, 'EARTH', earth[0] + 6, earth[1] - 4, '#b4d2c7', 8);
  }
  const glow = g.createRadialGradient(cx, cy, 0, cx, cy, 23);
  glow.addColorStop(0, '#ffe0a966');
  glow.addColorStop(1, '#f3aa5500');
  circle(g, cx, cy, 23, glow);
  circle(g, cx, cy, 3.8, '#ffdeb3');
  label(g, 'SOL', cx + 7, cy + 14, '#d7bda1', 8);
  const hits = [];
  const labels = [];
  orbits.forEach((o, i) => {
    const color = surveys[o.field].color,
      path = paths[i].map(screen);
    line(g, path, color + 'ba', 1.25);
    const tail = Array.from({ length: 24 }, (_, j) =>
      screen(position(o.elements, day - 55 + (j * 55) / 23))
    );
    line(g, tail, color, 2.4);
    const [x, y] = screen(position(o.elements, day));
    circle(g, x, y, 6, color + '22', color + '80');
    circle(g, x, y, 2.6, color);
    hits.push({ id: o.id, path, x, y });
    if (i < 6) labels.push({ o, x, y, color });
  });
  // Separate callouts vertically when bodies share a quadrant.
  let prev = -20;
  labels
    .sort((a, b) => a.y - b.y)
    .forEach(({ o, x, y, color }, i) => {
      const y2 = Math.min(h - 14 - (labels.length - i - 1) * 16, Math.max(16, prev + 16, y - 13));
      prev = y2;
      const right = x > cx,
        end = right
          ? Math.min(w - 37, Math.max(x + 23, cx + extent * scale + 12))
          : Math.max(36, Math.min(x - 23, cx - extent * scale - 16));
      line(
        g,
        [
          [x, y],
          [x + (right ? 10 : -10), y2],
          [end, y2],
        ],
        color + '88',
        0.8
      );
      label(
        g,
        o.id.toUpperCase(),
        end + (right ? 3 : -3),
        y2 + 3,
        color,
        small ? 8 : 10,
        right ? 'left' : 'right'
      );
    });
  const bx = 12,
    by = h - 17;
  line(
    g,
    [
      [bx, by - 3],
      [bx, by],
      [bx + scale, by],
      [bx + scale, by - 3],
    ],
    '#8f9aab'
  );
  label(g, '1 AU', bx, by - 6, '#a3adbc', 8);
  return hits;
}

export function drawPlate(canvas, orbit, field, obs, night) {
  const frame = surface(canvas);
  if (!frame) return;
  const { g, w, h } = frame,
    inset = w > 480 ? 99 : 77,
    insetTop = 9;
  const start = obs[0].mjd,
    end = obs.at(-1).mjd,
    color = surveys[orbit.field].color;
  const path = Array.from({ length: 96 }, (_, i) =>
    predict(orbit.elements, start + ((end - start) * i) / 95, field)
  );
  const first = path[0],
    cos = Math.cos(first.dec_deg * RAD);
  const tangent = (p) => [(((p.ra_deg - first.ra_deg + 540) % 360) - 180) * cos, p.dec_deg - first.dec_deg];
  const coords = path.map(tangent),
    xs = coords.map((p) => p[0]),
    ys = coords.map((p) => p[1]);
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys);
  const left = 24,
    top = insetTop + inset + 18,
    aw = w - 48,
    ah = h - top - 30;
  const scale = Math.min((aw / Math.max(0.02, x1 - x0)) * 0.92, (ah / Math.max(0.02, y1 - y0)) * 0.84);
  const screen = (p) => {
    const [x, y] = tangent(p);
    return [left + aw / 2 + ((x0 + x1) / 2 - x) * scale, top + ah / 2 + ((y0 + y1) / 2 - y) * scale];
  };
  plotGrid(g, w, h, 36);
  const seen = field.detections.filter((d) => d.night_idx === night);
  for (const d of seen) {
    const [x, y] = screen(d);
    if (x >= 0 && x < w && y >= 0 && y < h) circle(g, x, y, d.mag < 20 ? 1.55 : 1, '#c5d3e3bc');
  }
  line(g, path.map(screen), color + 'a6', 1.4, [4, 4]);
  for (const d of obs) {
    const [x, y] = screen(d);
    circle(g, x, y, 2.3, d.night_idx === night ? '#ffe9c7' : color + '88');
  }
  const current = obs.filter((d) => d.night_idx === night),
    active = current[0],
    [x, y] = screen(active);
  circle(g, x, y, 8, null, color);
  for (const sign of [-1, 1]) {
    line(
      g,
      [
        [x + sign * 10, y],
        [x + sign * 16, y],
      ],
      color
    );
    line(
      g,
      [
        [x, y + sign * 10],
        [x, y + sign * 16],
      ],
      color
    );
  }
  label(g, 'N ↑   E ←', 12, 18, '#8f9fb3', 9);
  label(
    g,
    'RA ' + active.ra_deg.toFixed(4) + '°   DEC ' + active.dec_deg.toFixed(4) + '°',
    12,
    h - 13,
    '#b5c0cf',
    9
  );
  // Plot observed minus predicted angular offset on its own arcsecond scale.
  const bx = w - inset - 10,
    by = insetTop,
    cx = bx + inset / 2,
    cy = by + inset / 2;
  g.fillStyle = '#101825f3';
  g.fillRect(bx, by, inset, inset);
  g.strokeStyle = '#4b5668';
  g.strokeRect(bx + 0.5, by + 0.5, inset - 1, inset - 1);
  const radius = inset * 0.25,
    range = Math.max(1, Math.ceil(orbit.stats.peak));
  circle(g, cx, cy, radius, null, '#68768b88');
  line(
    g,
    [
      [cx - radius, cy],
      [cx + radius, cy],
    ],
    '#69768b'
  );
  line(
    g,
    [
      [cx, cy - radius],
      [cx, cy + radius],
    ],
    '#69768b'
  );
  for (const d of current) {
    const p = predict(orbit.elements, d.mjd, field);
    const dx = (((d.ra_deg - p.ra_deg + 540) % 360) - 180) * Math.cos(p.dec_deg * RAD) * 3600,
      dy = (d.dec_deg - p.dec_deg) * 3600;
    circle(g, cx - (dx / range) * radius, cy - (dy / range) * radius, 2.7, color);
  }
  label(g, 'RESIDUAL', cx, by + 12, '#cbd2dc', 8, 'center');
  label(g, 'R = ' + range + '″', cx, by + inset - 6, '#aeb9c8', 8, 'center');
}
