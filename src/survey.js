import {Survey, boardCounters, claimUrl, handle, publication, readDesk, relative, statusLabel, watcher} from './activity.js';
import {presence} from './presence.js';
import {replayControls} from './replay.js';
import {surveys} from './appearance.js';

const el = id => document.getElementById(id);
function node(tag, text) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}

// Project published RA/Dec anchors for this pointing sheet only. An open slot
// has no fitted elements and must never be drawn as an orbit around the Sun.
function projection(rows) {
  const origin = rows[0]?.anchor.ra_deg ?? 0;
  const unwrap = ra => ((ra - origin + 540) % 360) - 180;
  const ras = rows.map(r => unwrap(r.anchor.ra_deg)), decs = rows.map(r => r.anchor.dec_deg);
  const left = Math.min(0,...ras), right = Math.max(0,...ras);
  const low = Math.min(...decs), high = Math.max(...decs);
  return ({x,y}) => [50 + 82*((left+right)/2-unwrap(x))/Math.max(1,right-left),
    50 + 70*((low+high)/2-y)/Math.max(1,high-low)];
}

export function watchSurvey(initial, showAtlas) {
  const survey = new Survey(), reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const field = el('pointing-field'), select = el('pointing-select'), chart = el('pointings');
  let snapshot = initial, frame, chosen, peers = [], enabled = !reduced.matches, deskState='loading';
  let lastAtlas, lastChart, lastCard, lastList, lastOptions, lastStatus, arrivalTimer;
  survey.publish(publication(initial));
  field.replaceChildren(...Object.entries(surveys).map(([id, meta]) => new Option(meta.name,id)));
  function rows() {
    return [...survey.briefs.values()].filter(r => r.anchor && r.field === field.value);
  }
  function status(id) {
    if (frame) return frame.models.has(id) ? 'Linked' : frame.outlines.has(id) ? 'Historical placement' : '';
    if (survey.built.has(id)) return 'Linked';
    return statusLabel(survey.status(id)) || (survey.isOpen(id) ? 'Open' : '');
  }
  function selectPoint(id) {
    const brief = survey.briefs.get(id);
    if (!brief?.anchor) return;
    field.value = brief.field; chosen = id;
    visitors.move({x:brief.anchor.ra_deg, y:brief.anchor.dec_deg, slot:id});
    render();
  }
  function chooseLivePoint(id) {
    selectPoint(id);
    if (survey.built.has(id)) location.hash=id;
    else { el('survey-work').scrollIntoView({block:'start'}); el('pointing-title').focus({preventScroll:true}); }
  }
  function drawPeers() {
    const sheet = rows(), project = projection(sheet);
    const markers = [];
    for (const p of peers) {
      if (p.slot && survey.briefs.get(p.slot)?.field !== field.value) continue;
      const [x,y] = project(p);
      if (x<0 || x>100 || y<0 || y>100) continue;
      const marker=node('span','◇'); marker.className='visitor-mark';marker.title=p.label;
      marker.style.left=x+'%';marker.style.top=y+'%';markers.push(marker);
    }
    el('pointing-visitors').replaceChildren(...markers);
  }
  const visitors = presence((next,count) => {
    peers=next;
    el('visitor-count').textContent=count===null?'': count+(count===1?' person here':' people here');
    drawPeers();
  });
  function drawPointings() {
    const sheet=rows(), visible=sheet.filter(r=>status(r.id));
    if (!visible.some(r=>r.id===chosen)) chosen=visible[0]?.id;
    const opts=visible.map(r=>[r.id,r.title,status(r.id)]);
    const optionKey=JSON.stringify(opts);
    if (optionKey!==lastOptions) {
      select.replaceChildren(...opts.map(([id,title,state])=>new Option(title+' · '+state,id)));
      lastOptions=optionKey;
    }
    select.value=chosen ?? '';select.disabled=!visible.length;
    const stateKey=JSON.stringify([field.value,chosen,opts]);
    if (lastChart!==stateKey) {
      const focused=document.activeElement?.dataset.point;
      const project=projection(sheet);
      chart.replaceChildren(...visible.map(brief=>{
        const [x,y]=project({x:brief.anchor.ra_deg,y:brief.anchor.dec_deg});
        const state=status(brief.id), marker=node('button',state==='Linked'?'●':state==='Open'?'○':state.startsWith('Being checked')?'✓':'◇');
        marker.type='button';marker.className='point-mark';marker.dataset.point=brief.id;
        marker.dataset.state=state.split(' ')[0].toLowerCase();
        marker.setAttribute('aria-label',brief.id+' · '+brief.title+' · '+state);
        marker.title=marker.getAttribute('aria-label'); marker.setAttribute('aria-pressed',String(chosen===brief.id));
        marker.style.left=x+'%';marker.style.top=y+'%';
        marker.onclick=()=>frame ? selectPoint(brief.id) : chooseLivePoint(brief.id);
        return marker;
      }));
      if (focused) chart.querySelector('[data-point="'+focused+'"]')?.focus({preventScroll:true});
      drawPeers();lastChart=stateKey;
    }
    const brief=survey.briefs.get(chosen), item=survey.built.get(chosen)?.entry;
    const cardKey=JSON.stringify([brief,status(chosen),item?.title,player.active]);
    if(cardKey===lastCard)return;
    lastCard=cardKey;
    const title=el('pointing-title'), body=el('pointing-body');
    title.textContent=brief ? (status(chosen)==='Linked' && item ? item.title : brief.title) : 'No pointings in this field';
    body.replaceChildren();if(!brief)return;
    const image=node('img'); image.src=brief.preview;image.alt='Survey preview for '+brief.title;image.width=160;image.height=90;
    const info=node('div');
    info.append(node('p',brief.id.toUpperCase()+' · '+brief.tier+' · '+brief.effort.minutes+' min'),
      node('p','RA '+brief.anchor.ra_deg+'° · Dec '+brief.anchor.dec_deg+'°'),node('p',status(chosen)));
    if(!frame) {
      if(item){const a=node('a','Inspect linked orbit ↗');a.href='#'+chosen;info.append(a);}
      else if(survey.isOpen(chosen)&&!survey.status(chosen)){const a=node('a','Claim this survey slot ↗');a.href=claimUrl(chosen);info.append(node('p','Reserve this pointing on the desk and use your agent to fit its orbit.'),a);}
    }
    body.append(image,info);
  }
  function activityList() {
    const lines=new Map();
    for (const [id,s] of survey.live) lines.set(id,[statusLabel(s),s.since ?? s.at]);
    for (const [id,e] of survey.accepted) {
      if(lines.has(id)) continue;
      const published=survey.built.get(id);
      lines.set(id,published ? ['Placed by '+(published.entry.author || handle(e.handle) || 'a builder'),survey.observed.get(id) ?? e.at] : [statusLabel(survey.status(id)),e.at]);
    }
    for (const [id,at] of survey.observed) if(!lines.has(id)) lines.set(id,['Placed by '+(survey.built.get(id)?.entry.author||'a builder'),at]);
    const sorted=[...lines].sort(([,a],[,b])=>(Date.parse(b[1])||0)-(Date.parse(a[1])||0));
    const shown=[...sorted.filter(([id])=>survey.live.has(id)),...sorted.filter(([id])=>!survey.live.has(id)).slice(0,5)];
    const text=shown.map(([id,[label,at]])=>[id,label,at?relative(at):'']);
    const next=JSON.stringify([text,deskState]);
    if(next===lastList)return;
    lastList=next;
    el('happening').replaceChildren(...text.map(([id,label,age])=>{
      const row=node('li'),a=node('button',id.toUpperCase()+' · '+label+(age?' · '+age:''));
      a.type='button';a.onclick=()=>chooseLivePoint(id);row.append(a);return row;
    }));
    if(!text.length)el('happening').append(node('li',deskState==='loading'?'Reading recent activity…':deskState==='offline'?'Showing the published survey.':'No current activity.'));
    const statuses=JSON.stringify(text.map(([id,label])=>[id,label]));
    if(lastStatus!==undefined && statuses!==lastStatus) el('announcer').textContent=text.map(([id,label])=>id.toUpperCase()+' · '+label).join('. ') || 'No current activity.';
    lastStatus=statuses;
  }
  function render() {
    const models=frame?.models ?? survey.built;
    const open=frame ? [] : [...survey.briefs.values()].filter(r=>survey.isOpen(r.id)&&!survey.status(r.id));
    const atlas={...snapshot,orbits:[...models.values()].map(m=>m.entry),open,desk:frame?null:survey.desk??null,replay:Boolean(frame)};
    const arrivals=[...survey.arrivals].filter(([,at])=>Date.now()-at<1800).map(([id])=>id);
    if(frame)arrivals.length=0;
    const key=JSON.stringify([atlas.orbits,open.map(r=>r.id),arrivals,player.active,atlas.desk&&[atlas.desk.open,atlas.desk.merged,[...atlas.desk.ids]]]);
    if(lastAtlas!==key){lastAtlas=key;showAtlas(atlas,player.active,arrivals);}
    drawPointings();
    if(!player.active)activityList();
  }
  const local=watcher(async signal=>{
    const response=await fetch('./orbits/index.json',{cache:'no-cache',signal});
    if(!response.ok)throw Error('Survey unavailable');
    return response.json();
  }, index=>{
    const next=publication(index);snapshot=index;survey.publish(next);render();
    clearTimeout(arrivalTimer);arrivalTimer=setTimeout(render,1850);
  },()=>{});
  const desk=watcher(async signal=>{
    const [page,board]=await Promise.allSettled([readDesk('activity',survey.cursor,fetch,signal),readDesk('board','',fetch,signal)]);
    if(page.status==='rejected')throw page.reason;
    return {page:page.value,board:board.status==='fulfilled'?board.value:null};
  },({page,board})=>{survey.activity(page);survey.desk=boardCounters(board);deskState='ready';render();},()=>{survey.desk=null;deskState='offline';render();}, {backoff:true});
  const player=replayControls({survey,reduced,mode:()=>sync(),draw(next){frame=next;render();}});
  function sync(){
    const live=!document.hidden&&!player.active;
    local(live);desk(live);visitors.enable(live&&enabled);
    el('visitor-toggle').setAttribute('aria-pressed',String(enabled));
    el('visitor-toggle').textContent=enabled?'Hide visitors':'Show visitors';
    el('visitor-toggle').hidden=player.active;
  }
  field.onchange=()=>{chosen=null;render();if(chosen)selectPoint(chosen);};
  select.onchange=()=>selectPoint(select.value);
  el('visitor-toggle').onclick=()=>{enabled=!enabled;sync();};
  reduced.addEventListener('change',e=>{if(e.matches){enabled=false;sync();}});
  document.addEventListener('visibilitychange',sync);
  window.addEventListener('pagehide',()=>{local(false);desk(false);visitors.enable(false);clearTimeout(arrivalTimer);});
  window.addEventListener('pageshow',sync);
  render();void player.sync();sync();
  return {focus(id){if(survey.briefs.has(id))selectPoint(id);}, get replay(){return player.active;}};
}
