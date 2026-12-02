// Serve the existing Pages allowlist at the same subpath as the public atlas.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname} from 'node:path';
import {publicFile} from './preview.mjs';

export async function preview() {
  const mount='/orbit-links/';
  const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.webm':'video/webm','.jpg':'image/jpeg'};
  const server=createServer(async(req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname;
    const file=path.startsWith(mount) && publicFile('/'+path.slice(mount.length));
    if(!file || req.method!=='GET'){res.writeHead(404).end();return;}
    try {res.writeHead(200,{'Content-Type':types[extname(file)]??'text/plain'}).end(await readFile(file));}
    catch {res.destroy();}
  });
  await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
  return {url:'http://127.0.0.1:'+server.address().port+mount,close:()=>new Promise(ok=>{server.close(ok);server.closeAllConnections();})};
}
if(import.meta.main)console.log((await preview()).url);
