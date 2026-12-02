// Serve the same public paths as the Pages artifact, including no private calibration files.
import { createServer } from 'node:http';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const { pages } = JSON.parse(readFileSync(join(root, 'desk/kit.json')));
const mime = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.webm': 'video/webm',
  '.json': 'application/json',
};
export function publicFile(url) {
  if (/^\/src\/world(?:-mobile)?\.jpg$/.test(url)) return null;
  const staged = /^\/shots\/(world(?:-mobile)?\.jpg)$/.exec(url);
  const path = staged ? 'src/' + staged[1] : url === '/' ? 'index.html' : url.slice(1);
  if (
    !/^[a-zA-Z0-9._/-]+$/.test(path) ||
    path.split('/').some((part) => !part || part.startsWith('.')) ||
    !pages.includes(path.split('/')[0])
  )
    return null;
  const file = resolve(root, path);
  try {
    return realpathSync(file) === file && statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}
if (import.meta.main) {
  const server = createServer((request, response) => {
    const file = publicFile(request.url.split('?')[0]);
    if (!file) {
      response.writeHead(404);
      response.end('File unavailable');
      return;
    }
    response.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'text/plain' });
    response.end(request.method === 'HEAD' ? undefined : readFileSync(file));
  });
  server.listen(8080, '127.0.0.1', () => console.log('Orbit Links at http://127.0.0.1:8080/'));
}
