// Optional headless interaction check. No hosted writes or external reservations.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import {preview} from './preview-survey.mjs';
const {values}=parseArgs({options:{playwright:{type:'string',default:'playwright'},browser:{type:'string'}}});
const {chromium}=await import(values.playwright);
const index=JSON.parse(await readFile(new URL('../orbits/index.json',import.meta.url)));
const brief=index.briefs.find(r=>r.reservable && index.open.some(s=>s.id===r.id));
const id=brief.id, start=index.orbits[0], origin='https://loopfunder.com';
const date='2026-12-01T12:00:00Z',before='2026-11-30T12:00:00Z';
const history={project:'orbit-links',items:[{item_id:id,title:brief.title,accepted_at:before,removed_at:date,handle:'~prior'}]};
const site=await preview(),browser=await chromium.launch({headless:true,executablePath:values.browser});
try {
 for(const width of [375,1440]){
  const page=await browser.newPage({viewport:{width,height:900},reducedMotion:width===375?'reduce':'no-preference'});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  let state='offline',seq=0,added=false,cold=true,timelineReads=0,requests=0,failCatalogue=false;
  await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   assert.equal(req.method(),'GET');
   if(url.origin===new URL(site.url).origin){
    if(url.pathname.endsWith('orbits/index.json')){
     if(failCatalogue)return route.abort();
     const placed={...start,id,title:'Test survey linkage',author:'~pilot-builder'};
     const orbits=cold?[]:added?[...index.orbits,placed]:index.orbits;
     return route.fulfill({json:{...index,orbits,open:added?index.open.filter(b=>b.id!==id):index.open}});
    }
    return route.continue();
   }
   assert.equal(url.origin,origin);
   const headers={'Access-Control-Allow-Origin':'*'};
   if(url.pathname==='/js/world-presence.js')return route.fulfill({headers,contentType:'text/javascript',body:`export function join(p,o){window.joins=(window.joins||0)+1;o.onChange({enabled:true,selfKey:'me',count:2,visitors:[{key:'peer',slot:'${id}',x:${brief.anchor.ra_deg},y:${brief.anchor.dec_deg},handle:'crew'}]});return {active:true,move(q){window.where=q},leave(){window.leaves=(window.leaves||0)+1}}}`});
   assert.equal(url.pathname,'/api/desk');assert.equal(url.searchParams.get('project'),'orbit-links');
   if(url.searchParams.get('action')==='timeline'){timelineReads++;return route.fulfill({json:history,headers});}
   assert.equal(url.searchParams.get('action'),'activity');requests++;
   if(state==='offline')return route.abort();
   const act=['claimed','submitted','checked','agreeing'].includes(state);
   const event={seq,kind:state,at:date,item_id:id,handle:'~pilot-builder',title:brief.title};
   return route.fulfill({headers,json:{cursor:String(seq),live:act?[{item_id:id,title:brief.title,handle:'~pilot-builder',state,since:date}]:[],events:seq?[event]:[]}});
  });
  const $=q=>page.locator(q);
  const wait=async(fn,arg)=>page.waitForFunction(fn,arg);
  const refresh=()=>page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new Event('visibilitychange'));});
  await page.goto(site.url);
  await wait(()=>document.querySelector('#catalogue-count').textContent==='0 ENTRIES');
  assert.equal(await $('#pointing-select option').count()>0,true);
  await $('#pointing-field').selectOption(brief.field);
  await $('#pointing-select').selectOption(id);
  const card=$('#pointing-body');
  await card.locator('a').waitFor();assert.equal(await card.locator('a').getAttribute('href'),origin+'/help-build/orbit-links?claim='+id);
  assert.equal(await card.locator('img').evaluate(e=>e.complete&&e.naturalWidth>0),true);
  assert.match(await card.innerText(),new RegExp(brief.effort.minutes+' min'));
  assert.equal(await $('#slot-list a').first().getAttribute('href'),origin+'/help-build/orbit-links?claim='+index.open[0].id);
  cold=false;await refresh();await wait(n=>document.querySelectorAll('#cards .card').length===n,index.orbits.length);
  await $('#cards a[href="#'+start.id+'"]').click();
  await $('#fit-stats dt').first().waitFor();const initial=await $('#night-index').innerText();
  await $('#next').click();assert.notEqual(await $('#night-index').innerText(),initial);
  assert.match(await $('#download').getAttribute('href'),new RegExp(start.id+'.json'));
  await $('.back').click();await $('#landing').waitFor();
  await $('#pointing-field').selectOption(brief.field);await $('#pointing-select').selectOption(id);
  state='claimed';seq++;await refresh();
  const marker=$('[data-point="'+id+'"]');
  await wait(id=>document.querySelector('[data-point="'+id+'"]').getAttribute('aria-label').includes('Claimed by ~pilot-builder'),id);
  assert.match(await $('#happening').innerText(),/Claimed by ~pilot-builder.*ago/);
  assert.equal(await card.locator('a').count(),0);
  if(width===375){assert.equal(await page.evaluate(()=>window.joins||0),0);await $('#visitor-toggle').click();}
  await wait(()=>document.querySelector('#visitor-count').textContent==='2 people here');
  await $('#pointing-select').selectOption(id);await wait(id=>window.where?.slot===id,id);
  assert.equal(await $('.visitor-mark').count(),1);
  await $('#visitor-toggle').click();await wait(()=>!document.querySelector('.visitor-mark'));
  for(const next of ['submitted','checked','agreeing']){
   state=next;seq++;await refresh();
   await wait(id=>document.querySelector('[data-point="'+id+'"]').dataset.state==='being',id);
  }
  state='accepted';seq++;await refresh();await wait(()=>document.querySelector('#pointing-body').textContent.includes('awaiting published orbit'));
  assert.equal(await $('#cards a[href="#'+id+'"]').count(),0);
  added=true;state='offline';failCatalogue=true;await refresh();
  assert.equal(await $('#cards a[href="#'+id+'"]').count(),0);
  failCatalogue=false;await refresh();await $('#cards a[href="#'+id+'"]').waitFor();
  assert.match(await $('#happening').innerText(),/Placed by ~pilot-builder/);
  state='removed';seq++;await refresh();
  await wait(id=>!document.querySelector('#cards a[href="#'+id+'"]'),id);
  await marker.focus();await marker.press('Enter');
  await card.locator('a').waitFor();assert.match(await card.locator('a').getAttribute('href'),new RegExp('claim='+id));
  added=false;await refresh();
  await page.emulateMedia({reducedMotion:'reduce'});
  await wait(()=>document.querySelector('#map-play').getAttribute('aria-pressed')==='false');
  await $('#replay').click();
  await $('#replay-panel[data-ready=true]').waitFor();assert.equal(await $('#map-play').isHidden(),true);assert.match(await $('#replay-event').innerText(),/0 linked/);
  await $('#scrubber').focus();await $('#scrubber').press('End');
  assert.match(await $('#replay-event').innerText(),new RegExp(index.orbits.length+' linked'));
  for(const speed of ['4','16','1'])await $('#speed').selectOption(speed);
  await $('#back-live').click();await $('#replay').waitFor();assert.equal(await $('#replay').evaluate(e=>e===document.activeElement),true);
  await $('#replay').click();await $('#replay-panel[data-ready=true]').waitFor();
  assert.equal(timelineReads,1);assert.ok(requests>2);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);await page.close();
  const retry=await browser.newPage({viewport:{width,height:900},reducedMotion:'reduce'});
  let transient=true;
  await retry.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin!==new URL(site.url).origin)return route.abort();
    if(transient && u.pathname.endsWith('orbits/index.json'))return route.fulfill({status:503,body:'Building'});
    return route.continue();
  });
  await retry.clock.install();
  await retry.goto(site.url);
  await retry.locator('#error').filter({hasText:'Retrying'}).waitFor();
  transient=false;
  await retry.clock.fastForward(15000);
  await retry.locator('#cards a').first().waitFor();
  assert.equal(await retry.locator('#error').isHidden(),true);
  await retry.close();
  console.log(width+' px passed: empty and populated registry, desk offline, named links, publication lag, removal, visits, astrometry, replay and layout.');
 }
} finally {await browser.close();await site.close();}
