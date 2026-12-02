import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { publicFile } from '../tools/preview.mjs';

test('the desk names the orbit atlas and exposes real JPEG previews at both board widths', () => {
  const words = JSON.parse(readFileSync('desk/words.json', 'utf8'));
  assert.equal(words.site_label, 'Open the orbit atlas');
  for (const file of ['world.jpg', 'world-mobile.jpg']) {
    const workflow = readFileSync('.github/workflows/main.yml', 'utf8');
    assert.ok(workflow.includes('mv _site/src/' + file + ' _site/shots/' + file), 'package ' + file);
    const image = publicFile('/shots/' + file);
    assert.ok(image, file + ' must be a public preview');
    const bytes = readFileSync(image);
    assert.deepEqual([...bytes.subarray(0, 3)], [255, 216, 255]);
    assert.deepEqual([...bytes.subarray(-2)], [255, 217]);
  }
});
