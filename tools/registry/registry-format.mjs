import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { credit, addedCredit } from './history.mjs';
import { loadProject } from '../desk-check/lib/common.mjs';
import { ID_RE, loadField, judge, checkDistinct } from '../desk-check/orbit.mjs';
import { makeThumbs } from '../make-thumbs.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const addedBy = (file, cwd = ROOT) => addedCredit('orbits/' + file, cwd);
export const authorFrom = (record) =>
  credit(record, loadProject(join(ROOT, 'desk/project.json')).desk_bot_id);

export function buildIndex(items, entries) {
  const orbits = [],
    open = [],
    briefs = [],
    prior = [],
    fields = new Map();
  const { seedIds } = JSON.parse(readFileSync(join(ROOT, 'desk/kit.json')));
  for (const item of items) {
    const id = item.item_id,
      entry = entries.get(id),
      detail = item.detail;
    const {summary, tier, effort, preview, needs} = detail;
    briefs.push({id, title:item.title, field:item.spec.field, anchor:item.spec.anchor,
      summary, tier, effort, preview, needs, reservable:!seedIds.includes(id)});
    if (!entry) {
      if (seedIds.includes(id)) continue;
      open.push({
        id,
        title: item.title,
        field: item.spec.field,
        ...detail,
        preview: 'thumbs/slot-' + id + '.svg',
      });
      continue;
    }
    if (!fields.has(item.spec.field)) fields.set(item.spec.field, loadField(item.spec.field));
    const fit = judge(entry.text, id, item.spec, fields.get(item.spec.field));
    checkDistinct(fit, prior, item.spec);
    prior.push(fit);
    orbits.push({
      ...fit.orbit,
      author: authorFrom(entry) ?? (Number(id.slice(1)) <= 3 ? 'Loopfunder' : 'unknown'),
      stats: fit.stats,
      tier: detail.tier,
      preview: 'thumbs/' + id + '.svg',
    });
  }
  return { version: 1, orbits, open, briefs };
}

export function main() {
  const items = readdirSync(join(ROOT, 'desk/items'))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(ROOT, 'desk/items', f))));
  const entries = new Map();
  for (const f of readdirSync(join(ROOT, 'orbits'))) {
    const id = f.slice(0, -5);
    if (!ID_RE.test(id)) continue;
    entries.set(id, {
      text: readFileSync(join(ROOT, 'orbits', f), 'utf8'),
      ...(process.argv.includes('--local') ? {} : addedBy(f)),
    });
  }
  const index = buildIndex(items, entries);
  const contents = JSON.stringify(index, null, 2) + '\n',
    target = join(ROOT, 'orbits/index.json');
  if (process.argv.includes('--check')) {
    if (readFileSync(target, 'utf8') !== contents) throw new Error('orbits/index.json is out of date');
    return;
  }
  makeThumbs(index, ROOT);
  writeFileSync(target, contents);
  console.log(
    index.orbits.length +
      ' verified orbits, ' +
      index.open.length +
      ' open slots; index and thumbnails written'
  );
}
