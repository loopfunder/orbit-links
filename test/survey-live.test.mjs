import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildIndex } from '../tools/registry/registry-format.mjs';

const ticket = id => JSON.parse(readFileSync(new URL('../desk/items/'+id+'.json',import.meta.url)));
const event = (seq,kind) => ({seq,kind,item_id:'o004',handle:'~pilot-builder',at:'2026-12-01T20:00:00Z'});
const feed = (events,live=[]) => ({cursor:String(events.at(-1)?.seq || 0),events,live});
test('public registry retains the real survey coordinates and the brief across installations', () => {
  const item=ticket('o004'),seed=ticket('o001');
  const built=buildIndex([item,seed],new Map());
  assert.deepEqual(built.briefs.map(row=>row.anchor),[item.spec.anchor,seed.spec.anchor]);
  assert.equal(built.briefs[0].preview,item.detail.preview);
  assert.equal(built.briefs[1].reservable,false);
});
test('the desk supplies states and the public registry supplies real orbits', async () => {
  const {Survey,publication,claimUrl}=await import('../src/activity.js');
  const s=new Survey(), brief={id:'o004',title:'West',reservable:true}, entry={id:'o004',title:'Measured',author:'~pilot-builder'};
  const snap=orbits=>publication({orbits,open:orbits.length?[]:[brief],briefs:[brief]});
  s.publish(publication({orbits:[],open:[{id:'o004',title:'West'}],briefs:[{...brief,anchor:{ra_deg:63,dec_deg:26}}]}));
  assert.equal(s.briefs.get('o004').anchor.ra_deg,63);
  for (const state of ['claimed','submitted','checked','agreeing']) {
    s.activity(feed([],[{item_id:'o004',state,handle:'~pilot-builder'}]));
    assert.equal(s.status('o004').state,state);
  }
  s.activity(feed([event(1,'released')]));assert.equal(s.status('o004'),null);
  s.activity(feed([event(2,'rejected')]));assert.equal(s.isOpen('o004'),true);
  s.activity(feed([event(3,'accepted')]));assert.equal(s.built.size,0);
  assert.equal(s.status('o004').state,'accepted');
  s.publish(snap([entry]));assert.equal(s.built.get('o004').entry.title,'Measured');
  s.activity(feed([event(4,'removed')]));s.publish(snap([entry]));
  assert.equal(s.built.size,0);assert.equal(s.isOpen('o004'),true);
  assert.equal(claimUrl('o004'),'https://loopfunder.com/help-build/orbit-links?claim=o004');
  assert.equal(claimUrl('../x'),null);
});
test('replay distinguishes missing historical trajectories and ends at the published solution',async()=>{
  const {makeReplay}=await import('../src/replay.js');
  const final=new Map([['o001',{entry:{title:'Seed'}}]]);
  const plan=makeReplay(final,{items:[{item_id:'o004',accepted_at:'2026-12-01',removed_at:'2026-12-02',handle:'~former'}]});
  assert.equal(plan.frame(0).count,0);assert.equal(plan.frame(2).outlines.has('o004'),true);
  assert.equal(plan.frame(2).models.has('o004'),false);assert.deepEqual(plan.frame(plan.length).models,final);
});

test('optional presence keeps finite sky coordinates and ignores stale callbacks after leaving',async()=>{
  const {presence}=await import('../src/presence.js');
  let seen, callback, left=0,last;
  const peers=presence((list,count)=>{seen=[list,count];},async()=>({join(project,options){
    assert.equal(project,'orbit-links');callback=options.onChange;
    return {active:true,move(p){last=p;},leave(){left++;}};
  }}));
  peers.move({slot:'o004',x:400,y:-100});await peers.enable(true);
  assert.deepEqual(last,{x:360,y:-90,slot:'o004'});
  callback({enabled:true,count:3,selfKey:'me',visitors:[{key:'me',x:0,y:0},{x:NaN,y:2},{key:'peer',x:-2,y:200,handle:'crew'}]});
  assert.deepEqual(seen,[[{x:0,y:90,label:'crew'}],3]);await peers.enable(false);
  callback({enabled:true,count:4,visitors:[]});assert.equal(left,1);assert.deepEqual(seen,[[],null]);
});

test('the recorded public pilot installation and withdrawal return the pointing to its open brief',async()=>{
  const {Survey,publication}=await import('../src/activity.js');
  const events=JSON.parse(readFileSync(new URL('./fixtures/survey-events.json',import.meta.url)));
  const brief={id:'o004',title:'West',reservable:true},s=new Survey();
  s.publish(publication({orbits:[],open:[brief],briefs:[brief]}));
  s.activity(feed(events));assert.equal(s.isOpen('o004'),true);assert.equal(s.status('o004'),null);
  assert.ok(events.some(e=>e.kind==='accepted'));assert.equal(events.at(-1).kind,'removed');
});
