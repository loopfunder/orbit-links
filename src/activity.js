const endpoint = 'https://loopfunder.com/api/desk';
export const project = 'orbit-links';
export const interval = 15000;
const states = new Set(['claimed', 'submitted', 'checked', 'agreeing']);
export const handle = value => typeof value === 'string' && /^[~@]?[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/i.test(value) ? value : '';
export function statusLabel(row) {
  if (!row) return '';
  if (row.state === 'accepted') return 'Accepted · awaiting published orbit';
  const builder = handle(row.handle);
  return row.state === 'claimed' ? (builder ? 'Claimed by ' + builder : 'Claimed') :
    'Being checked' + (builder ? ' · ' + builder : '');
}

export async function readDesk(action, cursor, get = fetch, signal) {
  const query = new URLSearchParams({action, project});
  if (cursor) query.set('since', cursor);
  const response = await get(endpoint + '?' + query, {credentials:'omit', cache:'no-cache', signal});
  if (!response.ok) throw Error('Desk unavailable');
  return response.json();
}

export class Survey {
  published = new Map();
  built = new Map();
  briefs = new Map();
  live = new Map();
  accepted = new Map();
  removed = new Map();
  observed = new Map();
  arrivals = new Map();
  seq = -1;
  initialized = false;

  activity(page) {
    if (typeof page?.cursor !== 'string' || !Array.isArray(page.live) || !Array.isArray(page.events))
      throw Error('Incomplete activity');
    const firstRead = this.seq < 0;
    this.cursor = page.cursor;
    this.live = new Map(page.live.filter(r => isOrbitId(r?.item_id) && states.has(r.state)).map(r => [r.item_id,r]));
    for (const e of page.events) {
      if (!isOrbitId(e?.item_id) || !Number.isSafeInteger(e.seq) || e.seq <= this.seq) continue;
      this.seq = e.seq;
      if (e.kind === 'removed') {
        this.removed.set(e.item_id, this.published.get(e.item_id)?.signature);
        this.accepted.delete(e.item_id);
        this.observed.delete(e.item_id);
      }
      if (e.kind === 'accepted') {
        this.accepted.set(e.item_id,e);
        // A bootstrap feed includes past installations and withdrawals. The
        // last transition is the one that applies to the current publication.
        if (firstRead || this.removed.has(e.item_id) && !this.published.has(e.item_id)) this.removed.delete(e.item_id);
      }
    }
    this.reconcile();
  }

  publish({models, slots, briefs = [], listed = models}, now = Date.now()) {
    for (const slot of [...slots,...briefs]) this.briefs.set(slot.id, slot);
    this.open = new Set(slots.map(slot => slot.id));
    for (const id of this.published.keys()) {
      if (!models.has(id)) {
        this.observed.delete(id);
        if (this.open.has(id) && !this.removed.has(id)) this.accepted.delete(id);
      }
    }
    for (const [id, signature] of this.removed) {
      if (!listed.has(id)) this.removed.delete(id);
      else if (models.has(id) && this.accepted.has(id) && models.get(id).signature !== signature) this.removed.delete(id);
    }
    for (const [id,item] of models) {
      if (this.initialized && this.published.get(id)?.signature !== item.signature) {
        this.observed.set(id,new Date(now).toISOString());
        this.arrivals.set(id,now);
      }
    }
    this.published = models;
    this.initialized = true;
    this.reconcile();
  }

  reconcile() {
    this.built = new Map([...this.published].filter(([id]) => !this.removed.has(id)));
  }
  isOpen(id) {
    return this.open?.has(id) || this.removed.has(id) && this.briefs.get(id)?.reservable === true;
  }
  status(id) {
    if (this.built.has(id)) return null;
    return this.live.get(id) ?? (this.accepted.has(id) ? {state:'accepted'} : null);
  }
}

export function isOrbitId(id) {
  return typeof id === 'string' && /^o[0-9]{3}$/.test(id);
}

export function claimUrl(id) {
  return isOrbitId(id) ? 'https://loopfunder.com/help-build/orbit-links?claim=' + id : null;
}

export function publication(index) {
  if (!Array.isArray(index?.orbits) || !Array.isArray(index.open)) throw Error('Survey catalogue unavailable');
  return {
    models:new Map(index.orbits.map(entry => [entry.id,{entry,signature:JSON.stringify(entry)}])),
    slots:index.open, briefs:index.briefs ?? index.open,
  };
}

// Each source keeps its own clock. A stalled desk never delays a local arrival.
export function watcher(read, apply, failed, {schedule=setTimeout, cancel=clearTimeout, backoff=false} = {}) {
  let active = false, timer, controller, delay = interval;
  async function poll() {
    const request = controller = new AbortController();
    try {
      const data = await read(AbortSignal.any([request.signal, AbortSignal.timeout(9000)]));
      if (request.signal.aborted) return;
      apply(data);
      delay = interval;
    } catch {
      if (request.signal.aborted) return;
      failed();
      if (backoff) delay = Math.min(240000,delay * 2);
    } finally {
      if (active && controller === request) timer = schedule(poll,delay);
    }
  }
  return enabled => {
    if (active === enabled) return;
    active = enabled;
    if (enabled) { delay = interval; void poll(); }
    else { cancel(timer); controller?.abort(); }
  };
}

export function relative(at, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now-Date.parse(at))/60000));
  if (!Number.isFinite(minutes)) return 'Date unrecorded';
  if (!minutes) return 'Just now';
  if (minutes < 60) return minutes+'m ago';
  if (minutes < 1440) return Math.floor(minutes/60)+'h ago';
  return Math.floor(minutes/1440)+'d ago';
}
