import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  existsSync,
  rmSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { makeThumbs } from '../tools/make-thumbs.mjs';

test('publication retires an obsolete orbit picture and restores the open slot preview', (t) => {
  const dir = mkdtempSync(resolve('.orbit-pictures-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const path of ['fields', 'thumbs', 'desk', 'desk/items']) mkdirSync(join(dir, path));
  const item = JSON.parse(readFileSync('desk/items/o004.json'));
  copyFileSync('desk/items/o004.json', join(dir, 'desk/items/o004.json'));
  copyFileSync('desk/kit.json', join(dir, 'desk/kit.json'));
  copyFileSync('fields/' + item.spec.field + '.json', join(dir, 'fields/' + item.spec.field + '.json'));
  writeFileSync(join(dir, 'thumbs/o004.svg'), 'former orbit');
  const open = { id: item.item_id, field: item.spec.field, ...item.detail };
  makeThumbs({ orbits: [], open: [open] }, dir);
  assert.ok(existsSync(join(dir, item.detail.preview)));
  assert.equal(existsSync(join(dir, 'thumbs/o004.svg')), false);
});
