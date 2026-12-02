import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
test('local preview exposes only the same public assets staged by Pages', async () => {
  assert.ok(existsSync('tools/preview.mjs'), 'a public-only local preview is required');
  const { publicFile } = await import('../tools/preview.mjs');
  assert.equal(publicFile('/'), resolve('index.html'));
  assert.equal(publicFile('/src/main.js'), resolve('src/main.js'));
  assert.equal(publicFile('/fields/deep-survey-03.json'), resolve('fields/deep-survey-03.json'));
  for (const path of [
    '/witnesses/o004.json',
    '/desk/items/o004.json',
    '/BUILD_REPORT.md',
    '/src/../witnesses/o004.json',
    '/src',
    '/orbits/',
    '/%00',
  ])
    assert.equal(publicFile(path), null);
});

test('phone blink plate keeps the selected detection and its crosshair clear of the inset', async (t) => {
  globalThis.window = { devicePixelRatio: 1 };
  t.after(() => { delete globalThis.window; });
  const { drawPlate } = await import('../src/charts.js');
  const { readFileSync } = await import('node:fs');
  const orbit = JSON.parse(readFileSync('orbits/index.json')).orbits.find((o) => o.id === 'o002');
  const field = JSON.parse(readFileSync('fields/' + orbit.field + '.json'));
  const obs = field.detections.filter((d) => orbit.detections.includes(d.id)).sort((a, b) => a.mjd - b.mjd);
  for (const width of [282, 337, 480]) {
    for (const night of new Set(obs.map((d) => d.night_idx))) {
      let marker, inset;
      const context = new Proxy({
        arc(x, y, radius) { if (radius === 8) marker = [x, y]; },
        fillRect(x, y, w, h) { inset = { x, y, w, h }; },
      }, { get: (target, key) => target[key] ?? (() => {}) });
      drawPlate({
        getBoundingClientRect: () => ({ width, height: 275 }),
        getContext: () => context,
      }, orbit, field, obs, night);
      const [x, y] = marker;
      const distance = Math.hypot(Math.max(inset.x - x, x - inset.x - inset.w, 0),
        Math.max(inset.y - y, y - inset.y - inset.h, 0));
      assert.ok(distance > 16, `active marker intersects inset at width ${width}, night ${night}`);
    }
  }
});

test('contributed map legend titles can wrap and the date can move onto a second controls row', async () => {
  const { readFileSync } = await import('node:fs');
  const css = readFileSync('src/style.css', 'utf8');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]+)\}/g)].map(([, selector, body]) => ({ selector, body }));
  assert.ok(rules.some(({ selector, body }) => selector.trim() === '.controls' && /flex-wrap:\s*wrap/.test(body)));
  assert.ok(rules.some(({ selector, body }) =>
    selector.trim() === '.map-key a' && /max-width:\s*100%/.test(body)));
  assert.ok(!rules.some(({ selector, body }) => selector.includes('.map-key a') && /white-space:\s*nowrap/.test(body)));
});

test('a nested mount keeps navigation and downloads working during a slow deep-link load', async (t) => {
  const { readFileSync } = await import('node:fs');
  const { publicFile } = await import('../tools/preview.mjs');
  const page = new URL('https://example.test/labs/arc/orbit-links/#o002');
  const mount = page.pathname;
  const load = (url) => {
    const path = new URL(url, page).pathname;
    assert.ok(path.startsWith(mount), 'resource escaped its mount: ' + path);
    const file = publicFile('/' + path.slice(mount.length));
    assert.ok(file, 'missing public resource: ' + path);
    return readFileSync(file, 'utf8');
  };
  for (const [, asset] of load('./index.html').matchAll(/(?:src|href)="(\.\/[^"]+)"/g)) load(asset);
  const index = JSON.parse(load('./orbits/index.json'));
  for (const item of [...index.orbits, ...index.open]) load(item.preview);

  const nodes = new Map();
  const element = () => ({
    textContent: '', children: [], dataset: {}, style: { setProperty() {} }, classList: { toggle() {} },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    setAttribute(key, value) { this[key] = value; }, getAttribute(key) { return this[key]; }, removeAttribute() {}, scrollIntoView() {}, focus() {},
    getBoundingClientRect: () => ({ width: 0, height: 0 }),
  });
  const get = (id) => {
    if (!nodes.has(id)) nodes.set(id, element());
    return nodes.get(id);
  };
  const callbacks = new Map();
  let beginSlowField, failSlowField;
  const requested = new Promise((resolve) => { beginSlowField = resolve; });
  const slowResponse = new Promise((_, reject) => { failSlowField = reject; });
  const media = () => ({ matches: true, addEventListener() {} });
  const globals = {
    Option: class { constructor(text,value){ this.text=text; this.value=value; } },
    matchMedia: media,
    location: page,
    window: {
      scrollTo() {}, matchMedia: media,
      addEventListener: (event, fn) => callbacks.set(event, fn),
    },
    document: {
      hidden: true, getElementById: get, createElement: element, querySelectorAll: () => [], addEventListener() {},
    },
    ResizeObserver: class { observe() {} },
    fetch: async (url) => {
      if (url.endsWith('ecliptic-north-02.json')) {
        beginSlowField();
        return slowResponse;
      }
      return { ok: true, json: async () => JSON.parse(load(url)) };
    },
  };
  const original = Object.fromEntries(Object.keys(globals).map((name) =>
    [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  t.after(() => {
    for (const [name, descriptor] of Object.entries(original)) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  await import('../src/main.js');
  await requested;
  page.hash = 'o001';
  assert.equal(typeof callbacks.get('hashchange'), 'function', 'navigation unavailable while first detail is loading');
  await callbacks.get('hashchange')();
  failSlowField(new Error('slow request failed'));
  await new Promise((resolve) => setImmediate(resolve));

  const first = index.orbits.find((item) => item.id === 'o001');
  assert.equal(get('detail').hidden, false);
  assert.equal(get('error').hidden, true, get('error').textContent);
  assert.equal(get('piece-title').textContent, first.title);
  assert.equal(JSON.parse(load(get('download').href)).id, first.id);
  assert.equal(JSON.parse(load(get('field-file').href)).name, first.field);
  get('next').onclick();
  assert.match(get('night-index').textContent, /^Night 2 /);
  page.hash = 'o002';
  await callbacks.get('hashchange')();
  assert.equal(get('landing').hidden, false);
  assert.equal(get('detail').hidden, true);
  assert.equal(get('error').textContent, 'slow request failed');
});
