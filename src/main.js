import { predict, separation, GAUSS } from './kepler.js';
import { surveys } from './appearance.js';
import { drawMap, drawPlate } from './charts.js';

const $ = (id) => document.getElementById(id);
import { claimUrl, countLine } from './activity.js';
import { watchSurvey } from './survey.js';
let liveSurvey, replayShowing = false, resumeMapMotion = false;
const cache = new Map(),
  levels = { starter: 1, standard: 2, showcase: 3 };
const state = {
  index: null,
  orbit: null,
  field: null,
  obs: [],
  nights: [],
  night: 0,
  hits: [],
  timer: null,
  route: 0,
  limit: 3,
  mapField: null,
  mapDay: 0,
  mapTimer: null,
  mapRunning: false,
};
function tag(name, text, cls) {
  const el = document.createElement(name);
  if (text !== undefined) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function link(text, href, cls) {
  const a = tag('a', text, cls);
  a.href = href;
  return a;
}
function photo(src, alt) {
  const img = tag('img');
  img.src = src;
  img.alt = alt;
  img.width = 320;
  img.height = 180;
  img.decoding = 'async';
  return img;
}
const fmt = (n, d = 2) => n.toFixed(d);
async function data(path) {
  const r = await fetch(path);
  if (!r.ok) throw new Error('Could not load ' + path + ' (' + r.status + ')');
  return r.json();
}
async function fieldFor(name) {
  if (!cache.has(name))
    cache.set(
      name,
      data('./fields/' + name + '.json').catch((e) => {
        cache.delete(name);
        throw e;
      })
    );
  return cache.get(name);
}
function showError(e) {
  $('error').hidden = false;
  $('error').textContent = e.message;
}
function landing() {
  const { orbits, open } = state.index;
  const linked = [...orbits].sort((a, b) => levels[b.tier] - levels[a.tier] || a.id.localeCompare(b.id));
  const count = (value, label) => {
    const cell = tag('span');
    cell.append(tag('strong', String(value).padStart(2, '0')), label);
    return cell;
  };
  const line = countLine(orbits, state.index.desk);
  const cells = [state.index.replay ? count(orbits.length, 'linked orbits in the replay')
    : count(line.built, (line.built === 1 ? 'linked orbit: ' : 'linked orbits: ') + line.detail)];
  if (!state.index.replay && line.tickets !== undefined)
    cells.push(count(line.open, 'open of ' + line.tickets + ' survey slots'));
  cells.push(count(new Set([...orbits, ...open].map((o) => o.field)).size, 'survey fields'));
  $('counts').replaceChildren(...cells);
  $('catalogue-count').textContent = orbits.length + ' ' + (orbits.length === 1 ? 'ENTRY' : 'ENTRIES');
  $('cards').replaceChildren(
    ...linked.map((o) => {
      const meta = surveys[o.field],
        a = link('', '#' + o.id, 'card'),
        body = tag('div', undefined, 'card-body'),
        foot = tag('div', undefined, 'card-foot');
      a.style.setProperty('--color', meta.color);
      foot.append(
        tag('b', o.stats.nights + ' nights'),
        tag('span', fmt(o.stats.rms) + '″ RMS'),
        tag('i', 'Inspect ↗')
      );
      body.append(
        tag('p', o.id.toUpperCase() + ' / ' + o.tier, 'card-info'),
        tag('h3', o.title),
        tag('p', meta.name + ' · By ' + o.author, 'card-by'),
        foot
      );
      a.append(photo(o.preview, 'Linked sky path in ' + meta.name), body);
      return a;
    })
  );
  if (!linked.length) $('cards').append(tag('p', 'The first orbit is open for a linkage.'));
  $('map-key').replaceChildren(
    ...orbits.map((o) => {
      const a = link('', '#' + o.id);
      a.style.setProperty('--color', surveys[o.field].color);
      a.append(tag('i'), tag('span', o.title));
      return a;
    })
  );
  slots();
}
function slots() {
  const filtered = state.index.open.filter((p) => !$('tier').value || p.tier === $('tier').value);
  $('slot-list').replaceChildren(
    ...filtered.slice(0, state.limit).map((p) => {
      const row = tag('article', undefined, 'slot'),
        body = tag('div');
      body.append(
        tag(
          'p',
          p.id + ' / ' + p.tier + ' · ' + p.effort.minutes + ' min · ' + p.effort.model + ' effort',
          'slot-meta'
        ),
        tag('h3', p.title),
        tag('p', p.summary, 'slot-summary')
      );
      const details = tag('details', undefined, 'requirements');
      const needs = tag('ul');
      needs.append(...p.needs.map((need) => tag('li', need)));
      details.append(tag('summary', 'Slot requirements'), needs, tag('p', p.effort.why));
      body.append(details);
      const a = link('Claim this survey slot ↗', claimUrl(p.id));
      row.append(photo(p.preview, 'Expected sky track at ' + p.title), body, a);
      return row;
    })
  );
  if (!filtered.length) $('slot-list').append(tag('p', 'There are no open slots in this tier.'));
  $('more').hidden = state.limit >= filtered.length;
  $('more').textContent = 'Show more slots (' + Math.max(0, filtered.length - state.limit) + ')';
}
function stop() {
  clearInterval(state.timer);
  state.timer = null;
  $('play').textContent = 'Play nights';
  $('play').setAttribute('aria-pressed', 'false');
}
function showNight() {
  if (!state.orbit) return;
  const { orbit, field, nights, night, obs } = state,
    idx = nights[night];
  const d = obs.find((p) => p.night_idx === idx);
  $('night-index').textContent = 'Night ' + (night + 1) + ' / ' + nights.length;
  $('night-date').textContent = 'MJD ' + d.mjd.toFixed(3);
  [...$('night-strip').children].forEach((btn, i) =>
    i === night ? btn.setAttribute('aria-current', 'step') : btn.removeAttribute('aria-current')
  );
  [...$('log').children].forEach((tr, i) => tr.classList.toggle('current', obs[i].night_idx === idx));
  drawPlate($('blink-plate'), orbit, field, obs, idx);
  $('blink-plate').setAttribute(
    'aria-label',
    'Night ' +
      (night + 1) +
      ' of ' +
      nights.length +
      ', MJD ' +
      d.mjd +
      '. ' +
      d.id +
      ' at right ascension ' +
      fmt(d.ra_deg, 4) +
      ' degrees, declination ' +
      fmt(d.dec_deg, 4) +
      ' degrees. Offset ' +
      fmt(separation(predict(orbit.elements, d.mjd, field), d), 3) +
      ' arcseconds.'
  );
}
function step(by) {
  state.night = (state.night + by + state.nights.length) % state.nights.length;
  showNight();
}
function play() {
  if (state.timer) {
    stop();
    return;
  }
  $('play').textContent = 'Pause nights';
  $('play').setAttribute('aria-pressed', 'true');
  state.timer = setInterval(() => step(1), 1100);
}
function stats(el, rows) {
  el.replaceChildren(
    ...rows.map(([name, value]) => {
      const div = tag('div');
      div.append(tag('dt', name), tag('dd', value));
      return div;
    })
  );
}
function detail(o, field) {
  state.orbit = o;
  state.field = field;
  const ids = new Set(o.detections);
  state.obs = field.detections.filter((d) => ids.has(d.id)).sort((a, b) => a.mjd - b.mjd);
  state.nights = [...new Set(state.obs.map((d) => d.night_idx))];
  state.night = 0;
  const s = o.stats,
    e = o.elements,
    meta = surveys[o.field];
  $('piece-title').textContent = o.title;
  $('detail-tag').textContent = o.id + ' / ' + o.tier + ' / ' + meta.name;
  $('piece-sub').textContent = 'Linked by ' + o.author + ' · ' + o.field + ' · Epoch MJD ' + o.epoch_mjd;
  $('download').href = './orbits/' + o.id + '.json';
  $('field-file').href = './fields/' + o.field + '.json';
  const q = e.a_au * (1 - e.e),
    Q = e.a_au * (1 + e.e),
    period = (2 * Math.PI * e.a_au ** 1.5) / GAUSS / 365.25;
  $('notable').textContent =
    'The fitted ellipse travels from ' +
    fmt(q) +
    ' to ' +
    fmt(Q) +
    ' AU from the Sun. One revolution takes ' +
    fmt(period) +
    ' years.';
  stats($('fit-stats'), [
    ['Linked detections', s.dets],
    ['Observing nights', s.nights],
    ['Observed arc', fmt(s.arc, 1) + ' days'],
    ['Sky motion', fmt(s.motion) + '°'],
    ['RMS residual', fmt(s.rms, 3) + '″'],
    ['Largest residual', fmt(s.peak, 3) + '″'],
  ]);
  stats($('elements'), [
    ['Semimajor axis · a', fmt(e.a_au, 6) + ' AU'],
    ['Eccentricity · e', fmt(e.e, 6)],
    ['Inclination · i', fmt(e.i_deg, 5) + '°'],
    ['Ascending node · Ω', fmt(e.Omega_deg, 5) + '°'],
    ['Argument of perihelion · ω', fmt(e.omega_deg, 5) + '°'],
    ['Mean anomaly · M₀', fmt(e.M0_deg, 5) + '°'],
  ]);
  $('log-summary').textContent =
    'The frame shows one night at a time. The inset magnifies observed offsets from their predicted positions.';
  $('log').replaceChildren(
    ...state.obs.map((d) => {
      const tr = tag('tr');
      for (const v of [
        d.id,
        d.mjd.toFixed(3),
        d.mag.toFixed(2),
        fmt(separation(d, predict(e, d.mjd, field)), 3) + '″',
      ])
        tr.append(tag('td', v));
      return tr;
    })
  );
  $('detail-nav').replaceChildren(
    ...state.index.orbits
      .filter((p) => p.id !== o.id)
      .map((p) => link(p.title + ' →', '#' + p.id, 'secondary'))
  );
  $('night-strip').replaceChildren(
    ...state.nights.map((_, i) => {
      const btn = tag('button', String(i + 1).padStart(2, '0'));
      btn.setAttribute('aria-label', 'Select observing night ' + (i + 1));
      btn.onclick = () => {
        stop();
        state.night = i;
        showNight();
      };
      return btn;
    })
  );
  showNight();
}
function map() {
  if ($('landing').hidden) return;
  $('map-date').textContent = state.mapField
    ? 'MJD ' + (state.mapField.epoch_mjd + state.mapDay).toFixed(1)
    : '';
  state.hits = drawMap($('orbit-map'), state.index.orbits, state.mapField, state.mapDay);
}
function mapPlayback(running) {
  clearInterval(state.mapTimer);
  state.mapRunning = running;
  $('map-play').setAttribute('aria-pressed', String(running));
  $('map-play').textContent = running ? 'Pause orbit motion' : 'Play orbit motion';
  if (running)
    state.mapTimer = setInterval(() => {
      if (!document.hidden && !$('landing').hidden) {
        state.mapDay = (state.mapDay + 0.2) % 24;
        map();
      }
    }, 120);
}
$('map-play').onclick = () => mapPlayback(!state.mapRunning);
async function route() {
  const serial = ++state.route,
    hash = location.hash.slice(1),
    o = state.index.orbits.find((p) => p.id === hash);
  let fieldError;
  stop();
  state.orbit = null;
  $('error').hidden = true;
  document
    .querySelectorAll('header nav a')
    .forEach((a) =>
      a.hash === '#' + (!hash ? 'atlas' : hash)
        ? a.setAttribute('aria-current', 'page')
        : a.removeAttribute('aria-current')
    );
  if (o) {
    const field = await fieldFor(o.field).catch((error) => {
      fieldError = error;
    });
    if (serial !== state.route) return;
    if (!fieldError) {
      $('landing').hidden = true;
      $('detail').hidden = false;
      detail(o, field);
      liveSurvey?.focus(o.id);
      document.title = o.title + ' • Orbit Links';
      window.scrollTo(0, 0);
      $('piece-title').focus({ preventScroll: true });
      return;
    }
  }
  $('detail').hidden = true;
  $('landing').hidden = false;
  document.title = 'Orbit Links • The orbital atlas';
  map();
  if (fieldError) showError(fieldError);
  else if (['atlas', 'catalogue', 'open-slots', 'main', 'survey-work'].includes(hash)) $(hash).scrollIntoView();
  else if (hash)
    showError(new Error('This orbit is unavailable. Browse the linked orbits in the catalogue.'));
}
$('tier').onchange = () => {
  state.limit = 3;
  slots();
};
$('more').onclick = () => {
  state.limit += 6;
  slots();
};
$('play').onclick = play;
$('prev').onclick = () => {
  stop();
  step(-1);
};
$('next').onclick = () => {
  stop();
  step(1);
};
document.addEventListener('keydown', (e) => {
  if (!state.orbit || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.code === 'Space' && !e.target.closest('button,a,input,select')) {
    e.preventDefault();
    play();
  }
  if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
    e.preventDefault();
    stop();
    step(e.key === 'ArrowLeft' ? -1 : 1);
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stop();
});
$('orbit-map').onclick = (e) => {
  let best = 12,
    hit = null;
  for (const t of state.hits) {
    for (const [x, y] of t.path) {
      const dist = Math.hypot(e.offsetX - x, e.offsetY - y);
      if (dist < best) {
        best = dist;
        hit = t.id;
      }
    }
  }
  if (hit) location.hash = hit;
};
async function initialIndex() {
  while (true) {
    try {
      const index = await data('./orbits/index.json');
      if (!Array.isArray(index.orbits) || !Array.isArray(index.open)) throw Error('Incomplete survey catalogue');
      return index;
    } catch {
      showError(new Error('The published survey could not load. Retrying in 15 seconds.'));
      await new Promise(resolve => setTimeout(resolve, 15000));
      while (document.hidden) await new Promise(resolve => document.addEventListener('visibilitychange',resolve,{once:true}));
    }
  }
}
async function start() {
  state.index = await initialIndex();
  const f = state.index.orbits[0]?.field ?? state.index.open[0]?.field;
  if (f) state.mapField = await fieldFor(f).catch(() => null);
  liveSurvey = watchSurvey(state.index, (index,replay,arrivals) => {
    if (replay !== replayShowing) {
      if (replay) {
        resumeMapMotion = state.mapRunning;
        mapPlayback(false);
        stop();
      } else if (resumeMapMotion && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        mapPlayback(true);
      }
      replayShowing = replay;
      $('map-play').hidden = replay;
    }
    const prior=state.index, old=state.orbit;
    state.index=index;
    landing();
    $('open-slots').hidden=replay;
    for(const id of arrivals) {
      document.querySelector('#cards a[href="#'+id+'"]')?.classList.add('arrived');
      document.querySelector('#map-key a[href="#'+id+'"]')?.classList.add('arrived');
    }
    if ((old && !index.orbits.some(o=>o.id===old.id)) ||
        (location.hash && !prior.orbits.some(o=>'#'+o.id===location.hash) && index.orbits.some(o=>'#'+o.id===location.hash))) {
      void route().catch(showError);
    } else map();
  });
  window.addEventListener('hashchange', () => route().catch(showError));
  await route();
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  reduced.addEventListener('change', event => {
    if (event.matches) { stop(); mapPlayback(false); resumeMapMotion = false; }
  });
  if (!reduced.matches && !liveSurvey.replay) mapPlayback(true);
  new ResizeObserver(() => {
    map();
    if (state.orbit) showNight();
  }).observe(document.body);
}
start().catch(showError);
