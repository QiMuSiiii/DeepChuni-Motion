import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {fork,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {existsSync,mkdtempSync,readFileSync,rmSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {catalog,loadCatalog,parseRaw} from '../tools/labeler-server.mjs';
import {extractNoteFeatures} from '../runtime/feature-extractor.mjs';
import {prefill,loadLabelDocument} from '../labeler/core/prefill.mjs';
import {normalizeAirHands,noteTransaction,restoreNotes,setHand} from '../labeler/core/note-edits.mjs';
import {sameStack,groundStacks} from '../labeler/core/ground-stacks.mjs';
import {validateLabelDocument,exportJSONL,importJSONL,splitRelay,segment,primitives,sections} from '../labeler/core/schema.mjs';
import {wristCurve,pchip} from '../labeler/core/interp.mjs';
import {createPoseSynth,deckHeightCm} from '../labeler/core/pose-synth.mjs';
import {createJudgment,timingTier} from '../labeler/core/judgment.mjs';
import {tierFor,windows} from '../labeler/core/arcade-spec.mjs';
import {createSensorStream,readSensors,sensorFrame,spanMask,warped} from '../labeler/core/arcade-sensors.mjs';
import {moveRelay,nearestRelay,relayCandidates,relayContacts,takeOver,takeoverNotes} from '../labeler/core/relays.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {chartCanvas} from '../labeler/ui/chart-canvas.mjs';
import {command,inspector,syncFirst,syncStackHand} from '../labeler/ui/inspector.mjs';
import {wristCanvas} from '../labeler/ui/wrist-canvas.mjs';
import {spanAt} from '../runtime/v2/group-planner.mjs';
import {onDeck,IR,dt,flightTime} from '../air-physics/air-sensor-refined.mjs';
import {ABD_CAP,FREE_LEN,U_ROOT} from '../runtime/v2/digit-ik.mjs';
import {limits} from '../runtime/v2/motion-limits.mjs';

// CI normally allocates a free port. A constrained local run can pin both
// sequential labeler instances to the allowed loopback port.
const testPort=process.env.LABELER_TEST_PORT??'0';
const parseLines=text=>text.trim().split('\n').map(line=>JSON.parse(line));
const synth=(m,mode)=>createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
const issues=(m,mode)=>diagnose(m.pc,m.activeNotes,m.doc,synth(m,mode));
const anchor=(ms,x,zCm=.885,id='a'+ms)=>({id,ms,x,zCm,deckV:.62,groupId:null,interp:'pchip',verified:true,comment:''});
const tiny='bpm 0 200\nbeat 0 4/4\ntap 96 3-4\ntap 120 3-4\ntap 144 3-4\ntap 168 3-4\nslide 288 2-4 -> 480 10-12\ntap 672 5-6';
const fixture=()=>prefill({chartText:tiny});
function label(n,hand='L',sub='press',fingers=[hand+'2']){
  Object.assign(n,{verified:true,source:'human_edited',hand,primitive:sub==='press'?'INDEP_PRESS':'SWEEP_BLADE',
    subPrimitive:sub,fingers,slideRelays:[],airAction:null,gestureGroupId:null,row:'upper'});
}
function masked(r){
  assert.equal(r.train_mask,0);
  for(const k of ['hand_id','primitive_id','primary_finger_id','row_id','parity_id'])assert.equal(r[k],-100);
  assert.deepEqual(r.finger_mask_10,Array(10).fill(0));
  assert.equal(r.hand,null);assert.deepEqual(r.slide_relays,[]);assert.equal(r.air_action,null);
}
for(const key of ['3-2','2241-3','2999-4'])test(key+' / DCM1 → solver → dense and sparse supervision',async()=>{
  const {input}=await loadCatalog(key),m=await prefill(input);
  const {doc,pc,parsed}=m,n=doc.notes;
  assert.equal(n.length,extractNoteFeatures(pc).count);
  assert.equal(doc.chart.geometrySha256,catalog.tracks.find(t=>t.id===input.id&&t.d===input.d).geometry);
  assert.ok(n.every((a,i)=>a.eventIndex===i&&a.noteId===m.activeNotes[i].id&&!a.verified&&!a.ambiguous&&a.source==='solver_prefill'));
  assert.ok(n.some(a=>a.slideRelays.length>=2));
  assert.equal(doc.sections.reduce((sum,s)=>sum+s.noteCount,0),n.length);
  for(const mode of ['hybrid','solver_only']){
    const t=synth(m,mode);
    // Hybrid now synthesizes isolated prefilled Holds. Guard every raw
    // frame on each hand, including the raw intervals between those Holds.
    for(const h of ['L','R'])for(const tip of t.tracks[h].tips){
      for(const key of ['note','x','v'])tip[key]=new Proxy(tip[key],{get(a,k){
        if(t.masks[h][k]===0)throw Error('synthetic tips read at '+h+' '+k);
        return a[k];
      }});
    }
    const spans=diagnose(pc,m.activeNotes,doc,t).filter(i=>i.code==='FINGER_SPAN_OVERFLOW');
    if(key==='3-2')assert.deepEqual(spans,[]);
    else assert.ok(spans.length>0,'real overextended grips are still reported');
    for(const issue of spans){
      const involved=new Set();
      for(let k=Math.round(issue.ms/dt);k<=Math.round(issue.endMs/dt);k++){
        const f=m.timeline.evalPoseAt(k*dt)[issue.hand].fingers.filter(onDeck);
        for(const a of f)for(const b of f){
          if(a.tip.x-b.tip.x<=4.35||a.noteId===b.noteId)continue;
          const left=pc.notes.find(n=>n.id===b.noteId),right=pc.notes.find(n=>n.id===a.noteId);
          if(left&&right&&spanAt(right,k*dt)[0]-spanAt(left,k*dt)[1]>4.35){
            involved.add(a.noteId);involved.add(b.noteId);
          }
        }
      }
      assert.ok(issue.noteIds.length>=2&&issue.noteIds.every(id=>involved.has(id)),JSON.stringify(issue));
    }
  }
  const all=parseLines(exportJSONL(doc,synth(m)));
  assert.equal(all.length,n.length+1);
  assert.equal(all[0].chart_key,key.replace('-',':'));
  all.slice(1).forEach(masked);
  const data=[['join',0,'L',['L2','L3']],['palm',0,'R',['R2','R3','R4','R5']],['flick',1,'R',['R3']],
    ['rub_protect',2,'L',['L2']],['press',3,'L',['L2']],['press',3,'R',['R4']],['cloth',4,'BOTH',['L2','R3']]];
  data.forEach(([sub,id,h,f],i)=>{
    label(n[i],h,sub,f);n[i].primitive=primitives[id];n[i].crossIntent='none';
  });
  n[7].verified=true;n[7].ambiguous=true;
  const slide=n.find(a=>a.eventIndex>7&&a.kind==='slide'&&a.endMs>a.ms);
  label(slide,'L','glide',['L2','L3']);assert.ok(splitRelay(slide,(slide.ms+slide.endMs)/2));
  doc.wristAnchors.L.push(anchor(200,3),{...anchor(300,6),verified:false});
  const copy=JSON.parse(JSON.stringify(doc));
  assert.deepEqual(validateLabelDocument(copy,parsed),doc);
  copy.chart.geometrySha256='0'.repeat(64);
  assert.throws(()=>validateLabelDocument(copy,parsed),/geometrySha256/);
  copy.chart.geometrySha256=doc.chart.geometrySha256;
  copy.notes[slide.eventIndex].slideRelays[1].startMs+=1;
  assert.throws(()=>validateLabelDocument(copy,parsed),/slideRelays/);
  const timeline=synth(m),rows=parseLines(exportJSONL(doc,timeline));
  data.forEach(([sub,id,h,f],i)=>{
    const r=rows[i+1];
    assert.equal(r.train_mask,1);assert.equal(r.hand_id,['L','R','BOTH'].indexOf(h));
    assert.equal(r.primitive_id,id);assert.equal(r.sub_primitive,sub);assert.equal(r.primary_finger_id,+f[0][1]-1);
    assert.equal(r.row_id,0);assert.equal(r.parity_id,0);
    assert.deepEqual(r.finger_mask_10,['L1','L2','L3','L4','L5','R1','R2','R3','R4','R5'].map(d=>+f.includes(d)));
  });
  for(const r of rows.slice(8,-2))if(r.event_index!==slide.eventIndex)masked(r);
  assert.deepEqual(rows[slide.eventIndex+1].slide_relays,slide.slideRelays);
  const sparse=parseLines(exportJSONL(doc,timeline,{verifiedOnly:true}));
  assert.equal(sparse.length,10);assert.equal(sparse.at(-1).record_type,'wrist_anchor');
  assert.ok(sparse.slice(1).every(r=>r.train_mask===1));
  if(key==='2999-4'){
    const mines=pc.notes.filter(q=>q.kind==='mine');assert.equal(mines.length,814);
    const mine=mines.find(q=>n.some(a=>a.kind==='tap'&&Math.abs(a.ms-q.ms)<2));
    const target=n.find(a=>a.kind==='tap'&&Math.abs(a.ms-mine.ms)<2);
    label(target);target.contactX=(mine.l+mine.r+1)/2;
    doc.wristAnchors.L.push(anchor(target.ms,Math.max(0,target.contactX-1.02)));
    assert.ok(issues(m).some(i=>i.code==='MINE_HIT'&&i.noteIds.includes(mine.id)&&i.severity==='error'));
  }
});

test('raw text, multi-difficulty source and sparse JSONL reimport',async()=>{
  const raw=await parseRaw({text:'\ufeff&title=Example\r\n&chart_2=lxchu/1\r\n'+tiny+'\n&chart_3=bad',diff:2});
  assert.equal(raw.chartText,tiny);assert.equal(raw.title,'Example');
  assert.equal(raw.geometrySha256,(await parseRaw({text:'lxchu/1\n'+tiny})).geometrySha256);
  await assert.rejects(parseRaw({text:'#music forbidden\n'+tiny}));
  const m=await prefill(raw),base=structuredClone(m.doc);
  assert.equal(m.doc.prefill.modelVersion,'neutral-raw');
  label(m.doc.notes[1]);m.doc.wristAnchors.L.push(anchor(200,6));
  base.sections=sections(m.pc,base.notes,1);
  const restored=importJSONL(exportJSONL(m.doc,synth(m),{verifiedOnly:true}),base);
  assert.equal(restored.notes[1].verified,true);assert.equal(restored.notes[0].verified,false);
  assert.equal(restored.wristAnchors.L[0].x,6);
  assert.deepEqual(restored.sections,sections(m.pc,restored.notes,1));
  assert.equal(base.sections[0].verifiedCount,0);
  assert.equal(sections(m.pc,restored.notes,1).reduce((sum,s)=>sum+s.verifiedCount,0),1);
});

test('span uses reachable edges, explicit contacts, and finger abduction',async()=>{
  const chord=async keys=>{
    const m=await prefill({chartText:'bpm 0 200\nbeat 0 4/4\n'+keys.map(key=>'tap 96 '+key).join('\n')+'\ntap 288 4-6'});
    label(m.doc.notes[0],'L','press',['L5']);label(m.doc.notes[1],'L','press',['L1']);
    return m;
  };
  const spans=m=>issues(m,'annotations_only').filter(i=>i.code==='FINGER_SPAN_OVERFLOW');
  const wide=await chord(['4-7','12-15']);
  assert.deepEqual(spans(wide),[]);
  wide.doc.notes[0].contactX=6;
  assert.deepEqual(spans(wide)[0].noteIds,[0,1]);
  const far=await chord(['0-1','10-11']);
  assert.deepEqual(spans(far)[0].noteIds,[0,1]);
  const sweep=await prefill({chartText:'bpm 0 200\nbeat 0 4/4\ntap 96 2-3\ntap 192 11-12\ntap 384 4-6'});
  for(const n of sweep.doc.notes.slice(0,2)){
    label(n,'L','sweep',['L2','L3']);n.gestureGroupId='sweep';
  }
  assert.deepEqual(spans(sweep),[]);
  const single=await fixture();label(single.doc.notes[0]);
  single.doc.wristAnchors.L=[anchor(300,14)];
  assert.ok(spans(single).some(i=>i.noteIds.length===1&&i.noteIds[0]===0));
});

test('air_dip approaches smoothly, lands and re-triggers IR before descending',async()=>{
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 384 4-6\n  air up\ntap 768 4-6'});
  const n=m.doc.notes.find(n=>n.kind==='air');
  label(n,'L','air_dip',['L2','L3']);n.primitive='CLOTH_AIR';
  n.airAction={motion:'dip',dir:'up',peakCm:IR.peak,targetX:5.5};
  const {rise,fall}=flightTime(.30*IR.zScale,IR.peak,.30*IR.zScale);
  const up=Math.ceil(rise/dt),down=Math.ceil(fall/dt);
  for(const mode of ['annotations_only','hybrid']){
    const t=synth(m,mode),hand=k=>t.evalPoseAt(n.ms+k*dt).L;
    assert.ok(hand(-down-up).palmHeightCm<1);
    assert.ok(hand(-down).palmHeightCm>=IR.peak-.5);
    assert.ok(hand(0).contact);assert.equal(hand(0).irMask,0);
    assert.ok(hand(Math.floor(rise/dt)).palmHeightCm>=IR.peak-.5);
    assert.ok(hand(up).irMask!==0);
    assert.ok(Math.abs(hand(up+2).palmHeightCm-IR.peak)<1e-5);
    assert.ok(hand(up+2+down).palmHeightCm<1);
    assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t).filter(i=>i.code==='OVERSPEED_ARM'),[]);
  }
});

test('air_dip follows an overlapping AIR hold at a different lane and height',async()=>{
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 192 6-8\n  airhold -> 576\ntap 384 4-6\n  air up\ntap 768 4-6'});
  const hold=m.doc.notes.find(n=>n.kind==='airhold'),dip=m.doc.notes.find(n=>n.kind==='air');
  for(const n of m.doc.notes){
    if(n.kind==='tap')label(n,'R','press',['R3']);
    else Object.assign(n,{hand:'L',fingers:['L2','L3'],verified:true,source:'human_edited',slideRelays:[]});
  }
  dip.subPrimitive='air_dip';dip.airAction.motion='air_dip';
  for(const peak of [16,IR.peak,21]){
    hold.airAction.peakCm=peak;
    const t=synth(m,'annotations_only');
    assert.ok(t.evalPoseAt(dip.ms).L.contact);
    for(const delta of [-200,200])assert.equal(t.evalPoseAt(dip.ms+delta).L.palmHeightCm,peak);
    assert.ok(t.evalPoseAt(dip.ms+100).L.palmHeightCm>=IR.peak-.5);
    assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t).filter(i=>i.code==='OVERSPEED_ARM'),[]);
  }
});

test('PCHIP hits knots, no overshoot, isolated and grouped cosine fades',()=>{
  const a=[anchor(200,3,.9),anchor(300,3,.9),anchor(600,9,17.25),anchor(900,13,17.25)];
  const f=wristCurve(a),base={x:2,zCm:1,deckV:.55};
  for(const p of a)for(const k of ['x','zCm','deckV'])assert.ok(Math.abs(f(p.ms,base)[k]-p[k])<1e-6);
  for(let t=200;t<=900;t++){const p=f(t,base);assert.ok(p.zCm>=.9&&p.zCm<=17.25);assert.ok(p.x>=3&&p.x<=13)}
  for(const list of [a,[a[0]]]){
    const g=wristCurve(list);
    assert.deepEqual(g(80,base),base);assert.deepEqual(g(list.at(-1).ms+120,base),base);
    assert.ok(Math.abs(g(140,base).x-2.5)<1e-6);
  }
  assert.equal(pchip([{...a[1],interp:'hold'},a[2]])(450),3);
  assert.equal(pchip([{...a[1],interp:'linear'},a[2]])(450),6);
});
function checkRig(hand){
  assert.equal(hand.fingers.length,5);
  for(const [i,f] of hand.fingers.entries()){
    let length=0,prev;
    for(const j of [f.mcp,f.pip,f.dip,f.tip]){
      assert.ok(Object.values(j).every(Number.isFinite));
      if(prev)length+=Math.hypot(j.x-prev.x,3*(j.deckV-prev.deckV),j.z-prev.z);
      prev=j;
    }
    assert.ok(Math.abs(length-FREE_LEN[i])<1e-5);
  }
}
test('120 Hz rigid chain, reassignment, relay, IR and solver A/B',async()=>{
  const m=await fixture(),[tap,,,,slide]=m.doc.notes;
  label(tap);assert.ok(synth(m).evalPoseAt(tap.ms).L.contact);
  label(tap,'R');label(slide,'L','glide');assert.ok(splitRelay(slide,1200));
  const t=synth(m),p=t.evalPoseAt(tap.ms);
  assert.ok(p.R.fingers.some(f=>onDeck(f)&&f.tip.x>=tap.l&&f.tip.x<=tap.r+1));
  assert.ok(t.evalPoseAt(1050).L.contact);assert.ok(t.evalPoseAt(1350).R.contact);
  assert.ok(t.evalPoseAt(1200).L.contact&&t.evalPoseAt(1200).R.contact);
  m.doc.wristAnchors.R.push(anchor(1200,8,20));t.updateAnchors();
  const q=t.evalPoseAt(1200);assert.ok(q.R.palmHeightCm>=19.5&&q.R.irMask!==0);
  assert.deepEqual(synth(m,'solver_only').evalPoseAt(1200),m.timeline.evalPoseAt(1200));
  for(const ms of [0,300,1050,1200,1350]){
    const p=synth(m,'annotations_only').evalPoseAt(ms);
    for(const k of ['ms','xBody','L','R','wristCrossed','irMask'])assert.ok(k in p);
    for(const h of [p.L,p.R])checkRig(h);
  }
});
test('physical limits, jack, crossing, hand collision and invalid relay',async()=>{
  const m=await fixture();
  m.doc.notes.slice(0,4).forEach(n=>label(n));
  m.doc.wristAnchors.L=[anchor(100,1),anchor(140,15)];
  const slide=m.doc.notes[4];slide.slideRelays=[{...segment(slide),endMs:slide.endMs-1}];
  const codes=new Set(issues(m).map(i=>i.code));
  for(const code of ['OVERSPEED_X','OVERSPEED_ARM','SINGLE_FINGER_JACK','SLIDE_RELAY_INVALID','RAPID_REV'])assert.ok(codes.has(code),code);
  const b=await prefill({chartText:'bpm 0 200\nbeat 0 4/4\ntap 96 6-7\ntap 96 8-9\ntap 192 1-2'});
  for(const [i,h] of ['L','R'].entries()){
    const n=b.doc.notes[i];label(n,h,'press',[h+'3']);n.contactX=8;
    b.doc.wristAnchors[h]=[anchor(300,h==='L'?8.1:7.9,.885,h)];
  }
  assert.ok(issues(b).some(i=>i.code==='HAND_COLLISION'));
  for(const h of ['L','R'])b.doc.wristAnchors[h][0].zCm=0;
  const grounded=synth(b),pose=grounded.evalPoseAt(300);
  for(const h of ['L','R']){
    const f=pose[h].fingers[2];
    assert.ok(f.tip.z>=0&&onDeck(f)&&pose[h].contact);
    assert.equal(pose[h].palm.z,.30);
    assert.deepEqual(pose[h].fingers.filter(onDeck).map(d=>d.id),[h+'3']);
    assert.ok(onDeck(grounded.evalDigit(h,Math.round(300/dt),2,grounded.sample(h,300))));
    assert.equal(b.doc.wristAnchors[h][0].zCm,0);
  }
  assert.ok(issues(b).some(i=>i.code==='HAND_COLLISION'&&i.ms<=300&&i.endMs>=300));
  b.doc.wristAnchors.R[0].zCm=18;
  const lifted=issues(b);
  assert.ok(!lifted.some(i=>i.code==='HAND_COLLISION'));
  assert.ok(lifted.some(i=>i.code==='WRIST_CROSS'&&i.severity==='info'));
});

test('canvas labels clear NOW and IR rows, height clicks and drags snap only near the deck',async t=>{
  const m=await fixture(),s={...m,now:300,issues:[],synth:synth(m),selected:new Set()};
  const controls={'#side':{value:'L'},'#window':{value:'500'},'#overlay':{checked:false}};
  const noop=()=>{};
  globalThis.window={devicePixelRatio:1};
  globalThis.document={querySelector:key=>controls[key]??={},addEventListener:noop};
  t.after(()=>{delete globalThis.document;delete globalThis.window});
  const labels=new Map();
  const ctx={fillText:(text,x,y)=>labels.set(text,y),setTransform:noop,clearRect:noop,fillRect:noop,
    beginPath:noop,moveTo:noop,lineTo:noop,stroke:noop,setLineDash:noop,arc:noop,fill:noop};
  const canvas={style:{},clientWidth:780,clientHeight:240,getContext:()=>ctx,addEventListener:noop,setPointerCapture:noop};
  const api={editAnchors:fn=>fn(),pause:noop,inspect:noop,snapshot:noop,draw:noop,commit:noop};
  const wrist=wristCanvas(canvas,s,api);
  for(const h of [208,248]){
    canvas.clientHeight=h;labels.clear();wrist.draw();
    assert.ok(labels.get('L IR')-labels.get('0cm')>=12);
    assert.ok(labels.get('R IR')-labels.get('L IR')>=10);
    assert.ok(labels.get('NOW')-labels.get('R IR')>=12);
  }
  const offsetX=405,bottom=labels.get('0cm'),half=bottom-labels.get('40cm');
  canvas.ondblclick({offsetX,offsetY:bottom-1.2*half/40});
  const a=s.doc.wristAnchors.L[0];
  assert.equal(a.zCm,.30*IR.zScale);
  wrist.draw();
  canvas.onpointerdown({offsetX,offsetY:bottom});
  canvas.onpointermove({offsetX,offsetY:bottom-half/2});
  assert.equal(a.zCm,20);
  canvas.onpointermove({offsetX,offsetY:bottom+4});
  canvas.onpointerup();
  assert.equal(a.zCm,.30*IR.zScale);
    // The visible window extends beyond both the raw and synthesized tracks.
    ctx.lineTo=(x,y)=>assert.ok(Number.isFinite(x)&&Number.isFinite(y));
    controls['#window'].value='6000';s.now=s.doc.chart.durationMs;
    wrist.draw();
    controls['#window'].value='500';s.now=300;
  s.pc={notes:[],measures:[-50,0,50,100].map((v,index)=>({index,startMs:s.now+v,endMs:600,num:1}))};
  labels.clear();const chart=chartCanvas(canvas,s,api);chart.setMode('single');chart.draw();
  assert.ok(labels.has('NOW')&&labels.has('M4'));
  for(const name of ['M1','M2','M3'])assert.ok(!labels.has(name));
});

test('HTTP integration: isolated IPC server, static whitelist, save and dataset',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'deepchuni-labeler-'));
  const child=fork('tools/labeler-server.mjs',['--port',testPort,'--out-dir',dir,'--no-studio-proxy'],{windowsHide:true,silent:true});
  t.after(async()=>{
    if(child.connected){child.send('close');await once(child,'exit')}
    rmSync(dir,{recursive:true,force:true});
  });
  const [{port}]=await Promise.race([once(child,'message'),once(child,'exit').then(()=>{throw Error('server exited early')})]);
  const base='http://127.0.0.1:'+port;
  async function call(p,method='GET',data,status=200){
    const r=await fetch(base+p,{method,body:data?JSON.stringify(data):undefined});
    const text=await r.text();assert.equal(r.status,status,p+' '+text.slice(0,180));
    return r.headers.get('content-type').startsWith('application/json')?JSON.parse(text):text;
  }
  const html=await call('/');assert.doesNotMatch(html,/<script[^>]*>\s*[^<\s]|onclick\s*=/i);
  assert.match(html,/src="\/labeler\/app.mjs"/);
  const health=await call('/api/health');
  assert.equal(health.ok,true);assert.equal(health.port,port);assert.equal(health.studioProxy.enabled,false);
  assert.equal(health.catalogCount,catalog.tracks.length);
  assert.ok([17,3641].includes((await call('/api/catalog')).tracks.length));
  const input=await call('/api/chart/catalog/3/2');
  assert.equal(input.predictions.full.length,input.n);assert.equal(input.predictions.lookahead.length,input.n);
  const {doc}=await prefill(input,'lookahead'),url='/api/labels/3-2';
  label(doc.notes[0]);doc.notes[0].comment='并指标注';
  const saved=await call(url,'PUT',doc);assert.equal(saved.stats.verifiedCount,1);
  const roundtrip=await call(url);assert.equal(roundtrip.notes[0].comment,'并指标注');
  assert.equal((await call('/api/labels')).items[0].chartKey,'3-2');
  assert.equal((await call('/api/catalog')).tracks.find(t=>t.chartKey==='3-2').saved.verifiedCount,1);
  const result=await call(url+'/export-jsonl','POST');assert.equal(result.lines,input.n+1);
  assert.equal(result.maskedNotes,input.n-1);
  const jsonl=await call(url+'/export-jsonl');
  assert.equal(parseLines(jsonl)[1].hand_id,0);
  assert.equal(parseLines(await call(url+'/export-jsonl?verifiedOnly=1')).length,2);
  const raw=await call('/api/chart/parse-raw','POST',{chartText:tiny});
  const m=await prefill(raw);await call('/api/labels/'+raw.chartKey,'PUT',m.doc);
  const dataset=await call('/api/labels/export-dataset','POST');assert.equal(dataset.charts,2);
  assert.equal(dataset.totalNotes,input.n+m.doc.notes.length);
  assert.ok(readdirSync(dir).includes('dataset.train.jsonl'));
  assert.ok(!readdirSync(dir).some(f=>f.endsWith('.tmp')));
  doc.chart.geometrySha256='0'.repeat(64);
  await call(url,'PUT',doc,400);
  assert.equal((await call(url)).chart.geometrySha256,input.geometrySha256);
  assert.deepEqual(await call('/api/studio/lxns/manifest'),{available:false,source:'none',reason:'disabled'});
  await call('/api/studio/lxns/assets/chunithm.bin','GET',null,503);
  await call('/api/studio/raw/3','GET',null,503);
  for(const p of ['/api/labels/..%2Fpackage.json','/labeler/../../package.json','/labeler/%2e%2e%5cpackage.json','/data/catalog.js','/web/entry.js']){
    assert.ok([400,403,404].includes((await fetch(base+p)).status));
  }
});
test('port 4399 is rejected before binding by both CLI and environment',()=>{
  for(const args of [['--port','4399'],[]]){
    const r=spawnSync(process.execPath,['tools/labeler-server.mjs',...args],{windowsHide:true,encoding:'utf8',timeout:5000,
      env:{...process.env,LABELER_PORT:args.length?'0':'4399'}});
    assert.ok(r.status>0);assert.match(r.stderr,/禁止使用端口 4399/);
  }
});

test('grouped sweep, press release, palm chord and AIR cooldown',async()=>{
  const m=await fixture(),notes=m.doc.notes;
  for(const n of notes.slice(0,2)){label(n,'L','sweep',['L2','L3']);n.gestureGroupId='stroke'}
  let timeline=synth(m,'annotations_only');
  assert.ok(timeline.evalPoseAt(340).L.contact);
  for(const n of notes.slice(0,2))label(n);
  timeline=synth(m,'annotations_only');
  assert.ok(!timeline.evalPoseAt(340).L.contact);
  const c=await prefill({chartText:'bpm 0 200\nbeat 0 4/4\ntap 96 4-5\ntap 96 6-7\ntap 192 2-3'});
  for(const n of c.doc.notes.slice(0,2)){
    label(n,'L','palm',['L2','L3','L4','L5']);n.primitive='PALM_JOIN';n.gestureGroupId='chord';
  }
  const tips=synth(c).evalPoseAt(300).L.fingers.filter(onDeck);
  assert.equal(tips.length,4);assert.ok(tips.some(f=>f.tip.x<6)&&tips.some(f=>f.tip.x>=6));
  const a=await prefill({chartText:'bpm 0 200\nbeat 0 4/4\ntap 96 4-5\n  air up\ntap 120 4-5\ntap 288 6-7'});
  for(const n of a.doc.notes){
    if(n.kind==='air'){n.hand='L';n.fingers=['L3'];n.verified=true}
    else label(n);
  }
  assert.ok(issues(a).some(i=>i.code==='AIR_FLIGHT_SHORT'));
  assert.ok(synth(a).evalPoseAt(390).L.palmHeightCm>IR.beams[0].z);
  const air=a.doc.notes.find(n=>n.kind==='air');
  air.subPrimitive='air_dip';air.airAction.motion='dip';
  assert.ok(!issues(a).some(i=>i.code==='AIR_FLIGHT_SHORT'));
});

test('read-only Studio proxy forwards ranges and degrades gracefully offline',async t=>{
  const upstream=createServer((req,res)=>{
    assert.equal(req.method,'GET');
    if(req.url==='/api/music/12'){
      assert.equal(req.headers.range,'bytes=2-4');
      res.writeHead(206,{'Content-Range':'bytes 2-4/10','Accept-Ranges':'bytes','Content-Type':'application/octet-stream'});
      return res.end(Buffer.from([2,3,4]));
    }
    res.end(req.url);
  });
  upstream.listen(0,'127.0.0.1');await once(upstream,'listening');
  const dir=mkdtempSync(join(tmpdir(),'labeler-proxy-'));
  const child=fork('tools/labeler-server.mjs',['--port',testPort,'--out-dir',dir,'--studio-origin','http://127.0.0.1:'+upstream.address().port],
    {windowsHide:true,silent:true});
  t.after(async()=>{
    if(upstream.listening)upstream.close();
    if(child.connected){child.send('close');await once(child,'exit')}
    rmSync(dir,{recursive:true,force:true});
  });
  const [{port}]=await Promise.race([once(child,'message'),once(child,'exit').then(()=>{throw Error('server exited early')})]);
  const base='http://127.0.0.1:'+port+'/api/';
  assert.equal((await (await fetch(base+'health')).json()).studioProxy.reachable,true);
  for(const name of ['raw','jacket']){
    assert.equal(await (await fetch(base+'studio/'+name+'/12')).text(),'/api/'+name+'/12');
  }
  const range=await fetch(base+'studio/music/12',{headers:{Range:'bytes=2-4'}});
  assert.equal(range.status,206);assert.equal(range.headers.get('content-range'),'bytes 2-4/10');
  assert.deepEqual([...new Uint8Array(await range.arrayBuffer())],[2,3,4]);
  assert.equal((await fetch(base+'studio/raw/1234567')).status,404);
  assert.equal((await fetch(base+'studio/raw/12',{method:'POST'})).status,404);
  upstream.close();await once(upstream,'close');
  assert.equal((await fetch(base+'studio/raw/12')).status,503);
});

import {buildColumns,computeLayout,clipSustainedToColumns,computeLod,computeFollowScroll,
  computeZoomAroundPoint,headBounds,hitTestMulti,selectInMarquee,marquee,LAYOUT_CONST} from '../labeler/core/multicolumn-layout.mjs';
import {DEFAULT_VIEW_STATE,loadViewState,saveViewState,rememberScroll,VIEW_KEY} from '../labeler/ui/view-state.mjs';
import {validRelays} from '../labeler/core/schema.mjs';

const regular={
  measures:Array.from({length:100},(_,index)=>({index,startTick:index*384,endTick:index*384+384,
    lengthTicks:384,num:4,startMs:index*1536,endMs:index*1536+1536})),
  tickToMs:t=>t*4,msToTick:ms=>ms/4
};
const viewport={width:887,height:390};
const fit={fitMode:true,zoom:1,scrollX:0,scrollY:0};

test('multi: real meters, exact column boundaries and inverse transforms across tempo changes',async()=>{
  for(const [key,count,lengths] of [['3-2',90,[384]],['2241-3',144,[288,384,480]],['2999-4',152,[192,384,576,768]]]){
    const {parsed:{pc,durationMs}}=await loadCatalog(key);
    assert.equal(pc.measures.length,count);
    assert.deepEqual(new Set(pc.measures.map(m=>m.lengthTicks)),new Set(lengths));
    for(const size of [2,4,6,8]){
      const model=buildColumns(pc,size,durationMs),{columns}=model;
      assert.ok(model.useTicks);assert.equal(columns.length,Math.ceil(count/size));
      assert.ok(model.maxColTicks>=size*384);
      const L=computeLayout(model,viewport,{zoom:2.5,scrollX:320,scrollY:140});
      for(const [i,col] of columns.entries()){
        if(i)assert.equal(columns[i-1].endTick,col.startTick);
        for(const tick of [col.startTick,col.startTick+13.75,col.endTick-1,col.endTick]){
          const ms=pc.tickToMs(tick),p=L.msToPoint(ms,7.375),back=L.pointToTime(p.x,p.y);
          assert.ok(Math.abs(back.ms-ms)<.05);assert.ok(Math.abs(back.lane-7.375)<1e-6);
          assert.equal(p.colIndex,Math.min(columns.length-1,i+Number(tick===col.endTick)));
        }
        assert.ok(Math.abs(L.pointToTime(L.trackLeft(i),L.colTop(i)).ms-col.endMs)<.05);
      }
      const parts=clipSustainedToColumns({ms:columns[2].startMs,endMs:columns[2].endMs},L);
      assert.equal(parts.length,1);assert.equal(parts[0].colIndex,2);assert.equal(parts[0].continuesToNext,false);
    }
  }
});

test('multi: 2999-4 clips heads, hides off-track mines and confines hits to the source column',async()=>{
  const {parsed:{pc,durationMs,activeNotes}}=await loadCatalog('2999-4');
  const model=buildColumns(pc,4,durationMs),active=new Set(activeNotes.map(p=>p.id));
  for(const view of [{fitMode:true},{fitMode:true,scrollX:1600,scrollY:0},{zoom:2.5,scrollX:Infinity}]){
    const L=computeLayout(model,{width:1025,height:481},view),lod=computeLod(L);
    let hidden=0,pinnedLeft=0,pinnedRight=0,checked=0;
    for(const p of pc.notes){
      const i=L.msToPoint(p.ms).colIndex,b=headBounds(L,i,p,lod);
      const outside=p.r<0||p.l>=16;
      if(outside&&p.kind==='mine'){
        assert.equal(b,null);hidden++;continue;
      }
      assert.ok(b&&b.x>=L.trackLeft(i)-.01&&b.r<=L.trackRight(i)+.01&&b.r>b.x);
      if(!active.has(p.id))continue;
      checked++;
      if(outside){
        assert.ok(Math.abs(b.r-b.x-3)<1e-6);
        if(p.r<0){assert.equal(b.x,L.trackLeft(i));pinnedLeft++}
        else{assert.equal(b.r,L.trackRight(i));pinnedRight++}
      }
      if(p.l>=0&&p.r<=15)continue;
      const y=(b.top+b.bottom)/2;
      assert.equal(hitTestMulti([b],[],L,(b.x+b.r)/2,y),b);
      for(const neighbor of [i-1,i+1]){
        if(!L.columns[neighbor])continue;
        for(const lane of [0,8,16])assert.equal(hitTestMulti([b],[],L,L.laneToX(neighbor,lane),y),undefined);
      }
    }
    assert.equal(checked,activeNotes.length);
    assert.ok(hidden&&pinnedLeft&&pinnedRight);
  }
});

test('multi: 2999-4 fits regular columns, opens at the baseline and scrolls to the full ending',async()=>{
  const {parsed:{pc,durationMs}}=await loadCatalog('2999-4');
  const size={width:1025,height:481};
  for(const count of [4,8]){
    const model=buildColumns(pc,count,durationMs);
    const L=computeLayout(model,size,{fitMode:true});
    assert.ok(L.maxScrollY>0);
    assert.equal(L.scrollY,L.maxScrollY);
    assert.ok(Math.abs(L.baselineY-(size.height-LAYOUT_CONST.PAD_BOTTOM))<.5);
    if(count===4){
      assert.equal(model.maxColTicks,3072);assert.equal(model.fitColTicks,1920);
      assert.ok(L.fitZoom>=.68);
      assert.ok((L.baselineY-L.colTop(0))/size.height>=.65);
    }
    const top=computeLayout(model,size,{fitMode:true,scrollX:L.maxScrollX,scrollY:0});
    assert.equal(top.lastCol,model.columns.length-1);
    assert.ok(Math.abs(top.colTop(top.lastCol)-LAYOUT_CONST.PAD_TOP)<.01);
    assert.equal(top.fitZoom,L.fitZoom);
  }
});

test('multi: empty and ms-only charts, tail extension and clipping to visible columns',()=>{
  const empty=buildColumns({measures:[]});
  assert.equal(empty.columns.length,1);assert.ok(empty.columns[0].totalTicks>0);
  const fallback=buildColumns({measures:[{startMs:0,endMs:1099}]},4,1799);
  assert.equal(fallback.useTicks,false);assert.equal(fallback.columns[0].endMs,1799);
  assert.ok(Math.abs(fallback.toMs(fallback.columns[0].endTick)-1799)<1e-6);
  const L=computeLayout(buildColumns(regular),viewport,fit);
  const slide={ms:6000,endMs:12600};
  const parts=clipSustainedToColumns(slide,L);
  assert.deepEqual(parts.map(q=>[q.colIndex,q.segStartTick,q.segEndTick,q.continuedFromPrev,q.continuesToNext]),
    [[0,1500,1536,false,true],[1,1536,3072,true,true],[2,3072,3150,true,false]]);
  assert.deepEqual(clipSustainedToColumns(slide,{...L,firstCol:1,lastCol:1}),[parts[1]]);
  assert.equal(L.pointToTime(860,150,{clampCol:[0,2]}).colIndex,2);
});

test('multi: exact lane marquee, ordered continuous forward/reverse ranges and expanded hit targets',()=>{
  const L=computeLayout(buildColumns(regular),viewport,fit);
  const notes=[900,900,1500,1590,2000,3020,3100,3500].map((tick,eventIndex)=>({tick,ms:tick*4,eventIndex}));
  const shapes=notes.map((n,i)=>{
    const {x,y}=L.msToPoint(n.ms,i%2?12:2);
    return {x,r:x+7,top:y-3,bottom:y+3,n};
  });
  const box=(a,b,l=0,r=7)=>{const p=L.msToPoint(a*4,l),q=L.msToPoint(b*4,r);return {x:p.x,y:p.y,u:q.x,v:q.y}};
  const select=b=>selectInMarquee([...notes].reverse(),shapes,L,b);
  assert.deepEqual(select(box(800,1000)),[0]);
  assert.deepEqual(select(box(1500,1590)),[2,3]);
  assert.deepEqual(select(box(1590,1500)),[2,3]);
  assert.deepEqual(select(box(3100,1490)),[2,3,4,5,6]);
  assert.deepEqual(select({...box(1500,3100),keep:[6,0,2]}),[0,2,3,4,5,6]);
  assert.deepEqual(select(box(900,901,2,2)),[]);
  assert.equal(marquee(L,box(3100,1490)).rects.length,3);
  assert.equal(hitTestMulti(shapes,[],L,shapes[0].x,shapes[0].top-2.9),shapes[0]);
  const body={p:{ms:6000,endMs:8000,l:2,r:6,kind:'hold'}},pt=L.msToPoint(6300,4);
  assert.equal(hitTestMulti([], [body],L,pt.x,pt.y),body);
  assert.equal(hitTestMulti([], [body],L,pt.x+40,pt.y),undefined);
});

test('multi: three levels of detail and fit density at typical desktop sizes',()=>{
  assert.deepEqual([36,83.9,84,139.9,140,170].map(trackW=>computeLod({trackW})),[0,0,1,1,2,2]);
  for(const size of [viewport,{width:1023,height:468}]){
    const L=computeLayout(buildColumns(regular),size,fit);
    const visible=L.columns.filter(({colIndex:i})=>L.trackLeft(i)>=0&&L.trackRight(i)<=size.width).length;
    assert.ok(visible>=8&&visible<=14);
    assert.equal(computeLod(L),0);
  }
});

test('multi: follow, no-op reveal, vertical paging and cursor-anchored zoom',()=>{
  const model=buildColumns(regular),L=computeLayout(model,viewport,fit);
  const ms=L.columns[15].startMs+1000;
  const page=computeFollowScroll(L,ms,{playing:true});
  const next=computeLayout(model,viewport,{...fit,...page});
  assert.ok(Math.abs(next.colLeft(15)-viewport.width*.18)<.01);
  assert.deepEqual(computeFollowScroll(next,ms,{forceReveal:true}),page);
  const p=next.msToPoint(ms,4.5);
  const detail=computeZoomAroundPoint(model,viewport,{...fit,...page},2.5,p.x,p.y);
  const zoomed=computeLayout(model,viewport,detail),q=zoomed.msToPoint(ms,4.5);
  assert.ok(Math.abs(p.x-q.x)<1e-6&&Math.abs(p.y-q.y)<1e-6);
  const later=ms+4000,follow=computeFollowScroll(zoomed,later,{playing:true});
  assert.ok(follow.scrollY<detail.scrollY);
  const p2=computeLayout(model,viewport,{...detail,...follow}).msToPoint(later);
  assert.ok(p2.y>=0&&p2.y<viewport.height);
});

function mountMulti(t,m){
  const s={...m,now:m.doc.notes[0].ms,selected:new Set([0]),index:new Map(m.activeNotes.map((p,i)=>[p.id,i])),
    view:{...DEFAULT_VIEW_STATE,scrollByChart:{}}};
  const noop=()=>{},labels=[],controls={},gold=[];
  const storage=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{value:undefined,configurable:true});
  t.after(()=>{if(storage)Object.defineProperty(globalThis,'localStorage',storage);else delete globalThis.localStorage});
  globalThis.window={devicePixelRatio:1};
  globalThis.document={querySelector:key=>controls[key]??={},addEventListener:noop};
  t.after(()=>{delete globalThis.document;delete globalThis.window});
  const ctx=new Proxy({
    fillText:text=>labels.push(text),createLinearGradient:()=>({addColorStop:noop}),
    stroke(){if(this.strokeStyle==='#ffdf7c')gold.push(['line',this.lineWidth])},
    arc(x,y,r){this.radius=r},
    fill(){if(this.fillStyle==='#ffdf7c')gold.push(['dot',this.radius])},
    fillRect(){if(this.fillStyle==='#ffdf7c')gold.push(['label'])}
  },{get:(o,k)=>o[k]??noop});
  const el={clientWidth:viewport.width,clientHeight:viewport.height,style:{},setPointerCapture:noop,
    addEventListener(type,fn){this['on'+type]=fn},getContext:()=>ctx};
  const commits=[];
  const chart=chartCanvas(el,s,{pause:noop,select:ids=>{s.selected=new Set(ids)},mark:noop,snapshot:noop,commit:v=>commits.push(v)});
  return {chart,el,s,labels,gold,controls,commits};
}

test('multi: 2999-4 canvas opens at the bottom and resets after wheel, fit and regrouping',async t=>{
  const m=await prefill((await loadCatalog('2999-4')).input);
  const {chart,el,s,controls}=mountMulti(t,m);
  const size={width:1025,height:481};
  el.clientWidth=size.width;el.clientHeight=size.height;
  const savedY=()=>s.view.scrollByChart[m.doc.chart.chartKey].scrollY;
  const maxY=count=>computeLayout(buildColumns(m.pc,count,m.doc.chart.durationMs),size,{fitMode:true}).maxScrollY;
  const panUp=()=>el.onwheel({preventDefault(){},deltaX:0,deltaY:-100});
  chart.draw();assert.equal(savedY(),maxY(4));
  panUp();assert.equal(savedY(),maxY(4)-100);
  controls['#fit'].onclick();assert.equal(savedY(),maxY(4));
  const mpc=controls['#measuresPerCol'];
  for(const count of [8,4]){
    panUp();mpc.value=String(count);mpc.onchange();
    assert.equal(savedY(),maxY(count));
  }
});

test('multi: relay labels follow selection and LOD while unselected handles still drag across columns',async t=>{
  const m=await prefill({chartText:'bpm 0 200\nbeat 0 4/4\nslide 1056 1-4 -> 1800 9-12 -> 3200 2-5\ntap 3600 5-8'});
  const n=m.doc.notes[0];label(n,'L','glide',['L2','L3']);
  const cut=m.pc.tickToMs(1360);
  assert.ok(splitRelay(n,cut));
  const {chart,el,s,labels,gold,controls,commits}=mountMulti(t,m);
  chart.draw();assert.ok(labels.includes('01'));assert.ok(!labels.includes('L滑'));
  assert.ok(labels.includes('L→R'));
  s.selected.clear();labels.length=gold.length=0;
  chart.draw();
  assert.ok(!labels.includes('L→R'));
  assert.deepEqual(gold,[['line',1.8],['dot',2.5]]);
  labels.length=gold.length=0;
  el.clientHeight=800;chart.draw();
  assert.ok(!labels.includes('L→R'));
  assert.deepEqual(gold,[['line',2.5],['dot',3.5]]);
  labels.length=0;controls['#detail'].onclick();
  assert.ok(labels.includes('L滑'));assert.ok(labels.includes('✓'));assert.ok(labels.includes('L→R'));
  el.clientHeight=viewport.height;controls['#fit'].onclick();labels.length=0;
  const L=computeLayout(buildColumns(m.pc,4,m.doc.chart.durationMs),viewport,fit);
  const p=L.msToPoint(cut,spanAt(m.activeNotes[0],cut)[0]),q=L.msToPoint(m.pc.tickToMs(1680),10);
  el.onpointerdown({offsetX:p.x,offsetY:p.y,button:0});el.onpointermove({offsetX:q.x,offsetY:q.y});el.onpointerup();
  assert.equal(commits.length,1);assert.ok(validRelays(n));assert.ok(Math.abs(n.slideRelays[1].startMs-m.pc.tickToMs(1680))<.01);
  assert.ok(s.selected.has(0)&&labels.includes('L→R'));
});

test('view preferences: whitelist, clamp, corrupt JSON, disabled storage and 30-chart LRU',t=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  t.after(()=>{if(original)Object.defineProperty(globalThis,'localStorage',original);else delete globalThis.localStorage});
  let value=null;
  const storage={getItem:k=>{assert.equal(k,VIEW_KEY);return value},setItem:(k,v)=>{assert.equal(k,VIEW_KEY);value=v}};
  const use=v=>Object.defineProperty(globalThis,'localStorage',{value:v,configurable:true});
  use(storage);assert.deepEqual(loadViewState(),DEFAULT_VIEW_STATE);
  value=JSON.stringify({viewMode:'single',overlay:true,zoom:9,measuresPerCol:3,fitMode:'no',wristHeight:10,asideWidth:999,doc:'ignore'});
  const v=loadViewState();
  assert.equal(v.tapAirSameHand,true); // Existing preferences predate the toggle.
  v.tapAirSameHand=false;
  assert.equal(v.zoom,4);assert.equal(v.measuresPerCol,4);assert.equal(v.fitMode,true);
  assert.equal(v.wristHeight,150);assert.equal(v.asideWidth,500);assert.ok(!('doc' in v));
  for(let i=0;i<30;i++)rememberScroll(v,i+'-2',{scrollX:42,scrollY:0});
  rememberScroll(v,'0-2',{scrollX:15,scrollY:20});rememberScroll(v,'raw-3-abcd',{scrollX:17,scrollY:30});
  assert.equal(Object.keys(v.scrollByChart).length,30);assert.ok(!('1-2' in v.scrollByChart));
  saveViewState(v);assert.deepEqual(loadViewState(),v);
  value='{';assert.deepEqual(loadViewState(),DEFAULT_VIEW_STATE);
  use(undefined);saveViewState(v);assert.deepEqual(loadViewState(),v);
  use({getItem(){throw Error('denied')},setItem(){throw Error('quota')}});
  saveViewState(v);assert.deepEqual(loadViewState(),v);
});

import {createLxnsStageGeometry as createStage3DGeometry,hiSpeedToApproachMs,AIR_ARROW_Y as AIR_HEIGHT_Z,
  stageScene,hitTest3D,selectInMarquee3D,sampleRibbon3D,buildScrollModel,hiSpeedToSpeedRow,speedRowToHiSpeed,
  SPEED_ROWS,hiSpeedToInternalSpeed,heightToWorldY,AIR_HOLD_Y,Z_NEAR,Z_HORIZON,DEPTH_ORIGIN} from '../labeler/core/perspective-3d.mjs';
import {isEditingText} from '../labeler/ui/view-state.mjs';
import {adaptPoseForLxnsDeck} from '../labeler/ui/stage3d-canvas.mjs';
import {buildLxchuContainer} from '../labeler/ui/lxns-runtime.mjs';
import {extractStudioModulesFromHtml,extractEmbeddedAssetFromHtml} from '../labeler/core/lxns-extract.mjs';
import {gzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {hiSpeedToLookaheadMs} from '../lookahead/hispeed-physics.mjs';
import {extractStudioCatalogFromHtml,mergeCatalog,LEVEL_CHIPS,filterAndSortCatalog,
  matchesLevel,levelRank} from '../labeler/core/catalog-filter.mjs';
import {stepAudioClock,fallbackSfxAnchor,anchorFromClock} from '../labeler/ui/audio-controller.mjs';
import {copyPreset,presetStroke} from '../labeler/ui/chart-canvas.mjs';

test('stage: official camera, inverse on all planes and calibrated HiSpeed',()=>{
  const g=createStage3DGeometry(960,540);
  const {left,right,y}=g.judgeLine();
  assert.ok(Math.abs(left-.19454)<1e-5&&Math.abs(right-.80546)<1e-5&&Math.abs(y-.92617)<1e-5);
  for(const lane of [0,4.5,8,15.75,16])for(const z of [Z_NEAR,-65,-110,-220,-386,Z_HORIZON]){
    for(const h of [0,AIR_HEIGHT_Z,AIR_HOLD_Y]){
      const q=g.projectLane(lane,z,h),u=g.unprojectPlane(q.x,q.y,h);
      assert.ok(Math.abs(u.lane-lane)<1e-12&&Math.abs(u.z-z)<1e-12);
    }
  }
  assert.equal(heightToWorldY({kind:'airhold'}),AIR_HOLD_Y);
  assert.equal(heightToWorldY({kind:'tap'}),0);
  assert.equal(SPEED_ROWS.length,62);
  assert.deepEqual(SPEED_ROWS.slice(-6),[12,14,16,18,20,60]);
  for(let i=0;i<=56;i++){
    const h=speedRowToHiSpeed(i);
    assert.equal(hiSpeedToSpeedRow(h),Math.max(12,Math.min(52,i)));
    assert.ok(Math.abs(SPEED_ROWS[i]-.8*h)<1e-12);
  }
  assert.equal(hiSpeedToInternalSpeed(8),6.4);
  for(const v of [6,8,10]){
    assert.equal(hiSpeedToApproachMs(v),hiSpeedToLookaheadMs(v,{clamp:false}));
    assert.ok(hiSpeedToApproachMs(v)>hiSpeedToApproachMs(v+1));
  }
  assert.equal(hiSpeedToApproachMs(20),hiSpeedToApproachMs(14));
  assert.equal(hiSpeedToApproachMs(NaN),hiSpeedToApproachMs(8));
});
test('stage: foreground, AIR, ground, cuts, curved body and deck exclusion',async()=>{
  const m=await fixture(),g=createStage3DGeometry(960,640),slide=m.activeNotes[4],n=m.doc.notes[4];
  const start=slide.ms,cut=start+130;
  splitRelay(n,cut);
  const events=[slide,...['tap','air','tap','tap'].map((kind,i)=>({
    kind,l:i<2?12:0,r:i<2?14:1,ms:start+(i<2?10:50+i),endMs:start+60
  }))];
  const scene=stageScene(g,start,500,events,[n,...events.slice(1).map(()=>({slideRelays:[]}))],[{kind:'mine',ms:start,l:4,r:6}]);
  const at=(lane,ms,z)=>{const q=g.projectLane(lane,scene.zAt(ms),z);return hitTest3D(scene,q.x,q.y)};
  assert.equal(at(13,start+10,AIR_HEIGHT_Z).i,2);assert.equal(at(13,start+10).i,1);
  assert.equal(at(.5,start+53).i,3);
  const center=ms=>spanAt(slide,ms).reduce((a,b)=>a+b)/2;
  assert.equal(at(center(cut),cut).j,1);
  assert.equal(at(center(cut+125),cut+125).p,slide);
  assert.equal(hitTest3D(scene,g.width/2,g.height+1),undefined);
  assert.equal(scene.hazards.length,1);
  const pts=sampleRibbon3D(g,slide,start+100,200);
  assert.ok(Math.abs(pts[0].z-Z_NEAR)<1e-9&&Math.abs(pts.at(-1).z-Z_HORIZON)<1e-9);
  const handle=scene.cuts[0],target=g.projectLane(8,scene.zAt(cut+50));
  assert.ok(Math.abs(scene.unproject(target.x,target.y,handle.worldY).ms-cut-50)<1e-9);
  assert.ok(pts.every((v,i)=>!i||v.ms-pts[i-1].ms<=8.000001));
});
test('stage: marquee intersects visible heads, unions ordered IDs and ignores jitter',async()=>{
  const m=await fixture(),g=createStage3DGeometry(960,640);
  const scene=stageScene(g,m.doc.notes[0].ms,400,m.activeNotes,m.doc.notes);
  const a=scene.heads.at(-1);
  const box={x:a.xL,y:a.y,u:a.xR,v:a.bottom,keep:[4,0,4]};
  assert.deepEqual(selectInMarquee3D(scene,box),[0,4]);
  assert.deepEqual(selectInMarquee3D(scene,{...box,keep:[],u:box.x+2,v:box.y}),[]);
  assert.deepEqual(selectInMarquee3D(scene,{x:0,y:0,u:960,v:640}),[0,1,2,3]);
});
test('stage: hidden marks retain relay and note hits, drag commits once and speed persists at quarter steps',async t=>{
  const m=await fixture(),{s,chart,el,controls,commits}=mountMulti(t,m);
  const n=s.doc.notes[4];
  s.now=n.ms;
  splitRelay(n,s.now+130);
  chart.setMode('stage3d');
  controls['#stageMarks'].onchange({target:{checked:false}});
  controls['#hiSpeed'].oninput({target:{value:'8.25'}});
  assert.equal(loadViewState().stageMarks,false);
  assert.equal(loadViewState().hiSpeed,8.25);
  assert.equal(controls['#hiSpeedVal'].textContent,'8.25');
  const g=createStage3DGeometry(el.clientWidth,el.clientHeight);
  function point(dt){
    const [a,b]=spanAt(m.activeNotes[4],s.now+dt);
    const {x,y}=g.projectLane((a+b)/2,DEPTH_ORIGIN-.09*hiSpeedToInternalSpeed(8.25)*dt);
    return {button:0,offsetX:x,offsetY:y};
  }
  el.onpointerdown(point(130));el.onpointermove(point(180));el.onpointermove(point(210));el.onpointerup();
  assert.deepEqual([...s.selected],[4]);assert.equal(commits.length,1);
  assert.ok(Math.abs(n.slideRelays[1].startMs-s.now-210)<1e-8);
  assert.equal(n.slideRelays[0].endMs,n.slideRelays[1].startMs);
  const onset=s.now+240.125;
  s.doc.notes.at(-1).ms=onset;
  el.onpointerdown(point(210));el.onpointermove(point(220));el.onpointerup();
  assert.equal(n.slideRelays[1].startMs,onset);
  el.onpointerdown(point(240.125));el.onpointermove({...point(220),shiftKey:true});el.onpointerup();
  assert.ok(Math.abs(n.slideRelays[1].startMs-s.now-220)<1e-8);
  assert.ok(validRelays(n));assert.equal(commits.length,3);
  el.onpointerdown(point(0));el.onpointerup();
  assert.deepEqual([...s.selected],[4]);
  saveViewState(DEFAULT_VIEW_STATE);
});

test('relay snap uses nearest interior onset or final AIR-HOLD hand, with exact times and bounds',async()=>{
  const m=await fixture(),n=m.doc.notes[4];
  joined(n,'L');
  const ms=n.ms+120.625,tail=ms+100;
  const notes=[n,{ms:n.ms,kind:'tap',hand:'R'},{ms,kind:'tap',hand:'R'},
    {ms:n.ms-100,endMs:tail,kind:'airhold',hand:'R',slideRelays:[{hand:'L'}]},
    {ms:n.endMs,kind:'air',hand:'L'},{ms:ms+40,kind:'mine'}];
  const list=relayCandidates(n,notes);
  assert.deepEqual(list.map(c=>[c.ms,c.hand]),[[ms,'R'],[tail,'L']]);
  assert.equal(nearestRelay(list,ms-60).ms,ms);
  assert.equal(nearestRelay(list,ms-60.001),undefined);
  assert.equal(nearestRelay(list,ms+49).ms,ms);
  assert.equal(nearestRelay(list,ms+51).ms,tail);
  assert.equal(nearestRelay(list,ms+51,n.ms,tail).ms,ms);
  assert.ok(takeOver(n,list,takeoverNotes(n,list)[0]));
  assert.ok(takeOver(n,list,takeoverNotes(n,list).at(-1)));
  assert.deepEqual(n.slideRelays.map(s=>[s.startMs,s.hand]),[[n.ms,'L'],[ms,'R'],[tail,'L']]);
  const raw={...n,source:'solver_prefill',verified:false,solverBaseline:{slideRelays:structuredClone(n.slideRelays)}};
  assert.deepEqual(relayContacts(raw,notes),[]);
  assert.equal(relayContacts(n,notes)[2].landing.tail,true);
  for(const t of [NaN,Infinity,n.ms,tail,tail+1])assert.equal(moveRelay(n,1,t),false);
  assert.ok(validRelays(n));
});

test('Inspector takeover retimes an existing cut in one edit, supports nudge and manual ms',async t=>{
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\nhold 96..480 6-9\ntap 192 8-9\nflick 192 8-15\ntap 288 2-3'});
  const {s}=mountMulti(t,m),[n,tap,flick,next]=s.doc.notes;
  joined(n,'L');joined(tap,'R');label(flick,'R','flick');joined(next,'L');
  splitRelay(n,tap.ms-32);
  n.slideRelays[1].handoffMode='jump_relay';
  const history=[],nodes=[];
  globalThis.Option=class {};
  t.after(()=>{delete globalThis.Option});
  document.createElement=tag=>{
    const el={tag,append(){},add(){},classList:{add(){},toggle(){}}};
    nodes.push(el);return el;
  };
  const render=inspector({replaceChildren(){nodes.length=0},append(){}},s,{
    edit(fn){history.push(structuredClone(n));fn(n);syncFirst(n);assert.ok(validRelays(n))}
  });
  render();
  nodes.find(el=>el.textContent?.includes('↔R拨 → R 接手')).onclick();
  assert.equal(history.length,1);assert.equal(history[0].slideRelays[1].startMs,tap.ms-32);
  assert.equal(n.slideRelays.length,2);assert.equal(n.slideRelays[1].handoffMode,'jump_relay');
  assert.equal(n.slideRelays[1].startMs,flick.ms);
  render();
  assert.ok(nodes.some(el=>el.textContent==='↔R拨 #'+flick.noteId));
  nodes.find(el=>el.textContent==='▶').onclick();
  assert.equal(n.slideRelays[1].startMs,next.ms);
  render();nodes.find(el=>el.textContent==='◀').onclick();
  assert.equal(n.slideRelays[1].startMs,flick.ms);
  render();
  const input=nodes.find(el=>el.title==='接力时间 ms');
  input.value=String(tap.ms+12.5);input.onchange();
  assert.equal(n.slideRelays[0].endMs,tap.ms+12.5);assert.equal(history.length,4);
});
test('stage: three views preserve playhead, selection, edits, anchor and preferences',async t=>{
  const m=await fixture(),{chart,s,controls}=mountMulti(t,m);
  s.synth=synth(m);s.anchor='w';s.playing=true;s.doc.notes[0].comment='保留';
  const {doc,selected,now}=s;
  for(const mode of ['multi','single','stage3d','multi']){
    chart.setMode(mode);chart.draw();
    assert.equal(s.doc,doc);assert.equal(s.selected,selected);assert.equal(s.now,now);
    assert.equal(s.anchor,'w');assert.equal(doc.notes[0].comment,'保留');assert.equal(s.playing,true);
    assert.equal(controls['#hiSpeedBar'].hidden,mode!=='stage3d');
    assert.equal(controls['#overlayLabel'].hidden,mode==='stage3d');
  }
  saveViewState({...s.view,viewMode:'stage3d',hiSpeed:22,volume:-1,muted:true,audioOffsetMs:-900});
  const v=loadViewState();
  assert.deepEqual([v.viewMode,v.hiSpeed,v.volume,v.muted,v.audioOffsetMs],['stage3d',14,0,true,-500]);
  saveViewState(DEFAULT_VIEW_STATE);
});
test('710-3 prefill links Tap, Slide and Flick AIR by note ID, with independent solver opt-out',async()=>{
  const {input}=await loadCatalog('710-3');
  const linked=await prefill(input),raw=await prefill(input,'full',{tapAirSameHand:false});
  const byId=new Map(linked.doc.notes.map(n=>[n.noteId,n]));
  for(const n of linked.doc.notes){
    const parent=byId.get(n.parentId);
    if(n.kind!=='air'||!parent||parent.hand==='BOTH'){
      assert.deepEqual(n,raw.doc.notes[n.eventIndex]);
      continue;
    }
    assert.equal(n.hand,parent.hand);
    assert.equal(n.solverBaseline.hand,parent.hand);
    assert.deepEqual(n.solverBaseline.fingers,n.fingers);
    assert.equal(n.verified,false);
  }
  for(const id of [232,309,649]){
    const n=byId.get(id),original=raw.doc.notes[n.eventIndex];
    assert.notEqual(original.hand,n.hand);
    assert.equal(linked.timeline.noteFingerMap[id].hand,original.hand);
  }
  validateLabelDocument(linked.doc,linked.parsed);
  const saved=structuredClone(raw.doc);
  validateLabelDocument(saved,linked.parsed);
  assert.deepEqual(saved,raw.doc);
  const [first,ground,second]=saved.notes.slice(715,718);
  assert.ok(sameStack(first,second)&&!sameStack(first,ground));
  assert.notEqual(first.parentId,second.parentId);
  const scene=stageScene(createStage3DGeometry(1080,530),first.ms,hiSpeedToApproachMs(8),linked.activeNotes,saved.notes);
  const head=scene.heads.find(q=>q.n===first);
  const pick=after=>hitTest3D(scene,(head.xL+head.xR)/2,head.y,after).n;
  assert.equal(pick(first.eventIndex),second);
  assert.equal(pick(second.eventIndex),first);
  const changes=saved.notes.filter((n,i)=>n.hand!==linked.doc.notes[i].hand);
  assert.ok(changes.length>0);
  assert.equal(loadLabelDocument(linked,saved),changes.length);
  assert.equal(linked.doc,saved);
  for(const n of saved.notes){
    const original=raw.doc.notes[n.eventIndex];
    assert.equal(n.hand,byId.get(n.noteId).hand);
    assert.deepEqual(n,{...original,hand:n.hand,fingers:n.fingers});
    assert.ok(n.fingers.every(f=>n.hand==='BOTH'||f[0]===n.hand));
  }
  assert.equal(loadLabelDocument(linked,saved),0);
  validateLabelDocument(saved,linked.parsed);
});

async function linkedEditor(chartText=`bpm 0 180
beat 0 4/4
mine 48 1-2
tap 96 3-4
  air up
  air down
  airhold -> 192
tap 96 3-4
hold 288..576 4-5
  air up
tap 768 12-13`){
  const s=await prefill({chartText});
  s.selected=new Set([0]);s.view={...DEFAULT_VIEW_STATE};
  const notes=s.doc.notes,history=[];
  const api={
    snapshot:ids=>({ids,notes:ids.map(i=>structuredClone(notes[i]))}),
    commit:before=>history.push(before),
    mark:n=>Object.assign(n,{verified:true,source:'human_edited',ambiguous:false}),
    edit(...args){const tx=noteTransaction(s,api);tx.apply(...args);tx.finish()}
  };
  const undo=()=>{for(const n of history.pop().notes)notes[n.eventIndex]=n};
  return {s,notes,api,history,undo};
}

test('hand commands sync parent and sibling AIR in one undo, excluding stacked taps and AIR-HOLD',async()=>{
  const {s,notes,api,history,undo}=await linkedEditor();
  const before=structuredClone(notes);
  assert.notEqual(notes[0].eventIndex,notes[0].noteId);
  command(s,api,'w');
  assert.deepEqual(history.map(a=>a.ids),[[0,1,2]]);
  for(const n of notes.slice(0,3)){
    assert.equal(n.hand,'R');assert.equal(n.source,'human_edited');assert.ok(n.verified);
  }
  assert.deepEqual(notes.slice(3),before.slice(3));
  assert.deepEqual(notes[1].airAction,before[1].airAction);
  s.selected=new Set([1,0,2]);command(s,api,'x');
  assert.ok(notes.slice(0,3).every(n=>n.hand==='L'));
  undo();undo();assert.deepEqual(notes,before);
  s.selected=new Set([2]);command(s,api,'w');
  assert.ok(notes.slice(0,3).every(n=>n.hand==='R'));
  validateLabelDocument(s.doc,s.parsed);
  undo();assert.deepEqual(notes,before);
});

test('inspector hand and finger buttons propagate to linked AIR only',async t=>{
  const {s,notes,api,undo}=await linkedEditor(),buttons=[];
  const before=structuredClone(notes);
  label(notes[0]);
  globalThis.document={createElement(tag){
    const el={append(){},classList:{add(){},toggle(){}}};
    if(tag==='button')buttons.push(el);
    return el;
  }};
  t.after(()=>{delete globalThis.document});
  inspector({replaceChildren(){},append(){}},s,api)();
  for(const text of ['R 右手 W','R4 无']){
    buttons.find(b=>b.textContent===text).onclick({shiftKey:false});
    assert.ok(notes.slice(0,3).every(n=>n.hand==='R'));
    assert.deepEqual(notes.slice(3),before.slice(3));
    undo();
  }
});

test('independent mode and BOTH parents allow separate hands, passive repairs preserve verification',async()=>{
  const {s,notes,api}=await linkedEditor();
  s.view.tapAirSameHand=false;
  command(s,api,'w');
  const hands=()=>notes.slice(0,3).map(n=>n.hand);
  assert.deepEqual(hands(),['R','L','L']);
  s.view.tapAirSameHand=true;
  api.edit(n=>n.comment='repair old labels');
  assert.deepEqual(hands(),['R','R','R']);
  assert.ok(notes.slice(1,3).every(n=>!n.verified&&n.source==='solver_prefill'));
  s.selected=new Set([1]);command(s,api,'b');
  assert.deepEqual(hands(),['R','R','R']);
  s.selected=new Set([0]);
  command(s,api,'b');
  s.selected=new Set([1]);command(s,api,'q');
  assert.deepEqual(hands(),['BOTH','L','R']);
  validateLabelDocument(s.doc,s.parsed);
});

test('saved and sparse JSONL loads align unreviewed AIR and preserve confirmed hand and finger',async()=>{
  const {s,notes}=await linkedEditor(),base=structuredClone(s.doc);
  setHand(notes[0],'R');Object.assign(notes[0],{verified:true,source:'human_edited'});
  Object.assign(notes[1],{verified:true,source:'human_confirmed',primaryFinger:notes[1].fingers[0]});
  notes[1].airAction.peakCm=21;
  notes[2].ambiguous=true;
  setHand(notes[6],'R'); // HOLD tail, at a different time from its parent.
  const jsonl=exportJSONL(s.doc,synth(s),{verifiedOnly:true});
  for(const input of [s.doc,jsonl]){
    const off={...s,doc:base},on={...s,doc:base};
    assert.equal(loadLabelDocument(off,structuredClone(input),{tapAirSameHand:false}),0);
    assert.equal(off.doc.notes[1].hand,'L');
    assert.equal(loadLabelDocument(on,structuredClone(input)),input===jsonl?1:2);
    const [parent,air,masked,hold]=on.doc.notes;
    assert.equal(parent.hand,'R');assert.equal(air.hand,'L');assert.equal(masked.hand,'R');
    assert.equal(air.primaryFinger,notes[1].primaryFinger);
    assert.deepEqual(air,off.doc.notes[1]);
    assert.deepEqual(air.airAction,notes[1].airAction);
    assert.ok(air.verified&&air.source==='human_confirmed');
    assert.ok(!masked.verified&&masked.source==='solver_prefill');
    assert.equal(masked.ambiguous,off.doc.notes[2].ambiguous);
    assert.deepEqual(hold,base.notes[3]);
    assert.equal(on.doc.notes[6].hand,on.doc.notes[5].hand);
    validateLabelDocument(on.doc,s.parsed);
    const rows=parseLines(exportJSONL(on.doc,synth(on,'annotations_only')));
    assert.equal(rows[2].hand,'L');assert.equal(rows[3].train_mask,0);
  }
});

test('re-enabling same-hand and restoring independent undo/redo entries keeps the whole group consistent',async()=>{
  const {s,api,notes,history}=await linkedEditor(),before=structuredClone(notes);
  s.view.tapAirSameHand=false;
  command(s,api,'w');
  s.view.tapAirSameHand=true;
  assert.equal(normalizeAirHands(notes,s.airLinks),2);
  const linked=structuredClone(notes);
  const restore=a=>{
    const inverse=api.snapshot([...a.ids]);
    restoreNotes(s,a,inverse);
    return inverse;
  };
  const redo=restore(history.pop());
  assert.deepEqual(notes,before);
  assert.deepEqual(redo.ids,[0,1,2]);
  restore(redo);
  assert.deepEqual(notes,linked);
  validateLabelDocument(s.doc,s.parsed);
});

test('preset stroke syncs immediately, snapshots each note once and preserves later relays',async()=>{
  const {s,notes,api,history,undo}=await linkedEditor();
  assert.ok(splitRelay(notes[5],(notes[5].ms+notes[5].endMs)/2));
  const before=structuredClone(notes),preset=copyPreset(notes[7]);
  const stroke=presetStroke(s,api,preset);
  stroke.touch(0);
  assert.equal(notes[1].hand,'R');assert.deepEqual(notes[1].airAction,before[1].airAction);
  stroke.touch(1);stroke.touch(6);stroke.finish();
  assert.deepEqual(copyPreset(notes[1]),preset);
  assert.deepEqual(history.map(a=>a.ids),[[0,1,2,6,5]]);
  assert.equal(notes[5].hand,'R');assert.equal(notes[5].slideRelays[0].hand,'R');
  assert.deepEqual(notes[5].slideRelays[1],before[5].slideRelays[1]);
  validateLabelDocument(s.doc,s.parsed);
  undo();assert.deepEqual(notes,before);
  s.view.tapAirSameHand=false;
  const independent=presetStroke(s,api,preset);
  independent.touch(0);independent.finish();
  assert.equal(notes[0].hand,'R');assert.deepEqual(notes.slice(1),before.slice(1));
});

test('presets: cloned labels, preserved metadata and relay times, one undo per paste',async()=>{
  const m=await fixture(),notes=m.doc.notes;
  label(notes[0],'R');notes[0].comment='sample';notes[0].crossIntent='R_over_L';
  notes[0].airAction={motion:'raise',peakCm:15,dir:'up',targetX:4};
  splitRelay(notes[4],notes[4].ms+50);
  const before=structuredClone(notes),undo=[];
  const api={snapshot:ids=>({ids,notes:ids.map(i=>structuredClone(notes[i]))}),commit:a=>undo.push(a),
    mark:n=>Object.assign(n,{verified:true,source:'human_edited',ambiguous:false})};
  const preset=copyPreset(notes[0]),stroke=presetStroke(m,api,preset);
  for(const i of [1,2,4,1])stroke.touch(i);
  stroke.finish();assert.equal(undo.length,1);
  assert.deepEqual(undo[0].ids,[1,2,4]);
  for(const i of [1,2,4]){
    assert.deepEqual(copyPreset(notes[i]),preset);assert.equal(notes[i].ms,before[i].ms);
    assert.equal(notes[i].comment,before[i].comment);assert.equal(notes[i].gestureGroupId,before[i].gestureGroupId);
    assert.notEqual(notes[i].airAction,preset.airAction);assert.notEqual(notes[i].fingers,preset.fingers);
  }
  validateLabelDocument(m.doc,m.parsed);
  for(const n of undo.pop().notes)notes[n.eventIndex]=n;
  assert.deepEqual(notes,before);
  presetStroke(m,api,null).finish();assert.equal(undo.length,0);
});
for(const mode of ['multi','single','stage3d'])test('Ctrl toggle vs one interpolated brush stroke in '+mode,async t=>{
  const m=await prefill({chartText:'bpm 0 200\nbeat 0 4/4\ntap 96 1-2\ntap 96 6-7\ntap 96 11-12\ntap 288 10-11'});
  const {s,el,commits}=mountMulti(t,m);
  const api={pause(){},select:ids=>{s.selected=new Set(ids)},mark:n=>{n.verified=true},
    snapshot:ids=>({ids,notes:ids.map(i=>structuredClone(s.doc.notes[i]))}),commit:v=>commits.push(v)};
  const chart=chartCanvas(el,s,api);chart.setMode(mode);chart.draw();
  const L=computeLayout(buildColumns(s.pc,4,s.doc.chart.durationMs),viewport,fit);
  const point=lane=>{
    const {x,y}=mode==='multi'?L.msToPoint(s.now,lane):mode==='stage3d'?createStage3DGeometry(el.clientWidth,el.clientHeight).projectLane(lane,DEPTH_ORIGIN):
      {x:49+lane*(el.clientWidth-68)/16,y:el.clientHeight*.82};
    return {button:0,offsetX:x,offsetY:y,ctrlKey:true};
  };
  el.onpointerdown(point(7));el.onpointerup();assert.deepEqual([...s.selected],[0,1]);
  el.onpointerdown(point(7));el.onpointerup();assert.deepEqual([...s.selected],[0]);
  label(s.doc.notes[3],'R');s.brush=copyPreset(s.doc.notes[3]);
  el.onpointerdown(point(2));el.onpointermove(point(12));el.onpointerup();
  assert.equal(commits.length,1);assert.deepEqual(commits[0].ids,[0,1,2]);
  for(const i of [0,1,2])assert.deepEqual(copyPreset(s.doc.notes[i]),s.brush);
  assert.deepEqual([...s.selected],[0]);
});

function studioHtml(){
  const rows=[{id:6,d:3,t:'カタカナ ["]',ar:'nora2r',ds:'デザイナー',lv:'13+',b:13.4,aliases:['音遊び']},
    {id:710,d:3,t:'Solstånd',lv:'13',ar:'Rigel',b:13.1,wo:98},{id:90001,d:4,t:'自制谱',b:14.7}];
  return '<script id="animator-boot-data" type="application/json">{"catalogIndex":'+JSON.stringify(rows)+
    ',"discarded":invalid}</script>for(const [id,lv,b,c] of [[6,"9+",9.5,444]]){}';
}
test('Studio sliced arrays, escaped strings, EXP metadata and exact or legacy saves',()=>{
  const rows=extractStudioCatalogFromHtml(studioHtml());
  assert.equal(rows.length,4);
  assert.equal(rows[0].lv,'13+');assert.equal(rows[2].lv,'14+');
  assert.equal(rows[3].artist,'nora2r');assert.equal(rows[3].title,rows[0].title);
  for(const bad of ['',null,studioHtml().split('</script>')[0],studioHtml().replace('[[6','[[xx')])
    assert.equal(extractStudioCatalogFromHtml(bad),null);
  const legacy={chartKey:'raw-6-3-abc',songId:6,diff:3,stats:{verifiedRatio:.6}};
  const items=mergeCatalog(catalog.tracks,rows,[legacy,{...legacy,chartKey:'710-3',songId:710},
    {...legacy,chartKey:'raw-710-3-old',songId:710}]);
  assert.equal(items.length,20);
  const builtin=items.find(t=>t.id===710);
  assert.equal(builtin.catalogSource,'builtin');assert.equal(builtin.artist,'Rigel');assert.equal(builtin.weOrigin,98);
  assert.equal(builtin.base,13.1);assert.equal(builtin.savedChartKey,'710-3');assert.ok(builtin.geometry&&builtin.n);
  assert.equal(items.find(t=>t.chartKey==='6-3').savedChartKey,legacy.chartKey);
  assert.equal(filterAndSortCatalog(items,{source:'builtin'}).length,17);
  for(const query of ['６ かたかな','nora2r 13','音遊び','でざいなー','6-3']){
    assert.deepEqual(filterAndSortCatalog(items,{source:'saved',query,diff:3,level:'13+'}).map(t=>t.chartKey),['6-3']);
  }
});
test('catalog: every level chip, exact plus ranks, multi-key sorts and missing constants',()=>{
  const levels=['7','7+','8','8+','9','9+',...LEVEL_CHIPS.slice(2)];
  assert.equal(levelRank('bad'),-1);assert.equal(levelRank('15+'),155);
  for(const chip of LEVEL_CHIPS){
    const matches=levels.filter(lv=>matchesLevel(lv,chip));
    assert.deepEqual(matches,!chip?levels:chip==='<=9+'?levels.slice(0,6):[chip]);
  }
  const items=[{id:4,lv:'13+',base:13.4},{id:3,lv:'13',base:13.5,saved:{verifiedRatio:.8}},
    {id:1,lv:'13+',base:13.6,saved:{verifiedRatio:.4}},{id:2,lv:'13',base:null}];
  for(const [sort,ids] of Object.entries({id_asc:[1,2,3,4],lv_desc:[1,4,3,2],lv_asc:[3,2,4,1],
    base_desc:[1,3,4,2],base_asc:[4,3,1,2],saved_first:[3,1,2,4]}))
    assert.deepEqual(filterAndSortCatalog(items,{sort}).map(t=>t.id),ids);
});
test('audio: damped tracking, hard re-lock, silent fallback and signed offsets',()=>{
  const audio={duration:10,readyState:4,paused:false,seeking:false,currentTime:1};
  const step=(time,opts={},media={})=>stepAudioClock({currentMs:1000,durationMs:3000},
    {elapsedMs:30,hasSource:true,audio:{...audio,currentTime:time,...media},...opts});
  assert.ok(Math.abs(step(1.025)-(1025+5*Math.exp(-30/48)))<1e-6);
  assert.ok(Math.abs(step(1.005)-1017)<1e-6);assert.equal(step(1.2),1200);assert.equal(step(.8),800);
  assert.equal(step(1.13,{offsetMs:100}),1030);assert.equal(step(.93,{offsetMs:-100}),1030);
  for(const flags of [{paused:true},{seeking:true},{readyState:1},{duration:.85}])assert.equal(step(2,{},flags),1030);
  assert.equal(step(2,{muted:true,rate:.75}),1022.5);assert.equal(step(2,{hasSource:false,rate:.5}),1015);
  assert.equal(step(2,{offsetMs:-1200}),1030);assert.equal(step(2,{elapsedMs:5000,muted:true}),3000);
});
test('Studio integration: single flight, raw prefill round trip, probes, HEAD, partial and offline',async t=>{
  let pulls=0,heads=0;
  const upstream=createServer((req,res)=>{
    if(req.url==='/'){pulls++;return res.end(studioHtml())}
    if(req.url==='/api/jacket/710')return res.end('image');
    if(req.url==='/api/raw/6')return res.end('&stage=52\n&title=Test\n&artist=nora2r\n&we_origin=710\n&chart_2=\ntap 0 0-3\n&chart_3=\n'+tiny);
    if(req.url==='/api/music/710'){
      if(req.method==='HEAD')heads++;
      const range=req.headers.range;
      if(range&&range!=='bytes=0-3'){res.writeHead(416,{'Content-Range':'bytes */8'});return res.end()}
      res.writeHead(range?206:200,{'Accept-Ranges':'bytes','Content-Length':range?4:8,
        'Content-Type':'audio/mpeg',...(range?{'Content-Range':'bytes 0-3/8'}:{})});
      return res.end(range?'abcd':'abcdefgh');
    }
    res.writeHead(404);res.end();
  });
  upstream.listen(0,'127.0.0.1');await once(upstream,'listening');
  const dir=mkdtempSync(join(tmpdir(),'label-studio-'));
  const cdn=createServer((req,res)=>{res.writeHead(404);res.end()});
  cdn.listen(0,'127.0.0.1');await once(cdn,'listening');
  const child=fork('tools/labeler-server.mjs',['--port',testPort,'--out-dir',dir,'--studio-origin','http://127.0.0.1:'+upstream.address().port,
    '--lxns-cdn-origin','http://127.0.0.1:'+cdn.address().port],
    {silent:true,windowsHide:true});
  t.after(async()=>{
    if(upstream.listening)upstream.close();
    if(cdn.listening)cdn.close();
    if(child.connected){const exit=once(child,'exit');child.send('close');await exit}
    rmSync(dir,{recursive:true,force:true});
  });
  const [{port}]=await once(child,'message'),get=(p,opts)=>fetch('http://127.0.0.1:'+port+'/api/'+p,opts);
  async function json(p,opts){
    const r=await get(p,opts),data=await r.json();assert.equal(r.status,200,JSON.stringify(data.error));return data;
  }
  const [a,b]=await Promise.all([json('catalog'),json('catalog')]);
  assert.equal(pulls,1);assert.equal(a.studioCatalog.available,true);assert.equal(b.tracks.length,20);
  const input=await json('chart/studio/6/3');
  assert.equal(input.stage,52);
  const music=await json('studio/music-info/710');
  assert.equal(music.jacketAvailable,true);assert.equal(music.jacketUrl,'/api/studio/jacket/710');
  assert.equal((await json('studio/music-info/7')).jacketUrl,null);
  assert.equal(input.sourceKind,'studio');assert.equal(input.chartKey,'6-3');assert.equal(input.weOrigin,710);
  assert.equal(input.chartText,tiny);assert.equal(input.lv,'13+');
  const {doc}=await prefill(input);label(doc.notes[0]);
  await json('labels/6-3',{method:'PUT',body:JSON.stringify(doc)});
  assert.equal((await json('labels/6-3')).chartText,tiny);
  assert.equal((await json('labels/6-3/export-jsonl',{method:'POST'})).lines,doc.notes.length+1);
  assert.equal((await json('catalog')).tracks.find(t=>t.chartKey==='6-3').saved.verifiedCount,1);
  for(const path of ['chart/studio/7/3','chart/studio/6/5','studio/music-info/1234567'])assert.equal((await get(path)).status,404);
  for(let i=0;i<2;i++)assert.equal((await json('studio/music-info/710')).available,true);
  assert.equal(heads,1);assert.equal((await json('studio/music-info/7')).reason,'not_found');
  const h=await get('studio/music/710',{method:'HEAD'});
  assert.equal(h.status,200);assert.equal(await h.text(),'');assert.equal(h.headers.get('content-type'),'audio/mpeg');
  assert.equal(h.headers.get('content-length'),'8');assert.equal(h.headers.get('accept-ranges'),'bytes');
  const r=await get('studio/music/710',{headers:{Range:'bytes=0-3'}});
  assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),'bytes 0-3/8');assert.equal(await r.text(),'abcd');
  assert.equal((await get('studio/music/710',{headers:{Range:'bytes=9-10'}})).status,416);
  assert.equal((await get('studio/music/7')).status,404);
  await new Promise(resolve=>upstream.close(resolve));
  const offline=await json('catalog');assert.equal(offline.studioCatalog.available,false);assert.equal(offline.tracks.length,17);
  assert.equal((await json('studio/music-info/8')).reason,'offline');
  assert.equal((await get('chart/studio/6/3')).status,503);
});

test('stage: additive SFL, freeze, layer filtering and DCM inverse',()=>{
  const speedEvents=[{startMs:20,endMs:80,ratio:2,layer:0},{startMs:40,endMs:60,ratio:.5},
    {startMs:90,endMs:110,ratio:0},{startMs:0,endMs:1000,ratio:8,layer:1},
    {startMs:60,endMs:80,ratio:10,isReset:true}];
  const m=buildScrollModel({speedEvents,scrollEvents:[{startMs:171,endMs:250,ratio:.5}]});
  assert.equal(m.integrateMs(0,80),130);
  assert.equal(m.integrateMs(80,0),-130);
  assert.equal(m.integrateMs(90,109),0);
  assert.equal(m.dcmAt(171),.5);
  assert.ok(Math.abs(m.worldZ(0,140,6.4)-(-65-.09*6.4*170*.5))<1e-10);
  for(const ms of [-30,10,35,40,55,89,90,120,136]){
    assert.ok(Math.abs(m.msForWorldZ(0,m.worldZ(0,ms,6.4),6.4)-ms)<1e-9);
  }
  const fast=buildScrollModel({scrollEvents:[{startMs:51,endMs:1000,ratio:2}]});
  assert.ok(Math.abs(fast.msForWorldZ(0,fast.worldZ(0,90,5),5)-90)<1e-12);
});
test('stage: pose adaptation is immutable, container carries stage, level and original jacket',async()=>{
  const hand={control:'sweep',fingers:[{control:'fixed_brace',noteId:9},{control:'rub_protect',unit:0}]};
  const adapted=adaptPoseForLxnsDeck({L:hand,R:hand});
  assert.equal(adapted.R.control,'stair');
  assert.deepEqual(adapted.L.fingers.map(f=>[f.control,f.unit]),[['spread',9],['rub',0]]);
  assert.equal(hand.fingers[0].unit,undefined);
  const input=await parseRaw({songId:7,chartText:'&stage=52\n&we_origin=4\n&lv_3=15+\n&chart_3=\n'+tiny});
  const {doc}=await prefill(input);
  const raw=buildLxchuContainer(doc,input,{music:{7:55}});
  assert.match(raw,/&stage=52\n&we_origin=4\n&lv_3=15\+\n&chart_3=/);
  assert.ok(raw.includes(tiny));
  assert.match(buildLxchuContainer(doc,null,{music:{7:55}}),/&stage=55\n/);
});
test('native copy and paste guard includes collapsed text selections, numbers and descendants',()=>{
  for(const tag of ['input[type=text]','input[type=number]','textarea','select','[contenteditable]']){
    const target={selectionStart:0,selectionEnd:0,closest:q=>q.split(',').includes(tag.startsWith('input')?'input':tag)};
    assert.ok(isEditingText(target));
  }
  assert.ok(isEditingText({isContentEditable:true}));
  assert.equal(isEditingText({closest:()=>null}),false);
  assert.equal(isEditingText(null),false);
});

const sources={lxnsEngine:'const x="a{b}\\\"";',lxnsStage:'stage\\path',lxnsPreview:'预览',handRenderer:'hands',
  audioSync:'export function createAudioMasterClock(){return {}}'};
const handUi='export function studioHandSource(raw){return raw+"-joined"}';
const packHtml=(modules=sources,base64=gzipSync('timing').toString('base64'))=>studioHtml().replace(
  '"discarded":invalid',JSON.stringify({moduleSources:modules,embeddedLxnsAssets:{
    'judge-timing.bin':{mime:'application/octet-stream',gzip:true,base64},
    'effects/resources.json':{mime:'application/json',base64:'e30='}
  }}).slice(1,-1));
test('LXNS slice extraction confines keys to BOOT maps and decodes only the requested entry',()=>{
  const html=packHtml();
  assert.deepEqual(extractStudioModulesFromHtml(html),sources);
  const withoutSync={...sources};delete withoutSync.audioSync;
  assert.deepEqual(extractStudioModulesFromHtml(packHtml(withoutSync)),withoutSync);
  assert.equal(extractEmbeddedAssetFromHtml(html,'judge-timing.bin').buffer.toString(),'timing');
  assert.equal(extractEmbeddedAssetFromHtml(html,'effects/resources.json').buffer.toString(),'{}');
  assert.equal(extractEmbeddedAssetFromHtml(packHtml(sources,'YWJj'),'judge-timing.bin'),null);
  assert.equal(extractEmbeddedAssetFromHtml(html,'nope'),null);
  for(const bad of [null,'',html.split('</script>')[0],packHtml({...sources,lxnsStage:null}),
    packHtml({lxnsEngine:'only'}),html.replace('"hands"','"unterminated')]){
    assert.equal(extractStudioModulesFromHtml(bad),null);
  }
});
test('LXNS proxy: single boot, module identity, patch, asset fallback and disk-only restart',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'label-lxns-'));
  let pulls=0,child;
  const upstream=createServer((req,res)=>{
    assert.ok(['GET','HEAD'].includes(req.method));
    if(req.url==='/'){pulls++;return res.end(packHtml())}
    if(req.url==='/studio-v2/hand-ui.mjs')return res.end(handUi);
    if(req.url==='/lxns-assets/stages/stages.json')return res.end('{}');
    if(req.url==='/lxns-assets/chunithm.bin'){res.setHeader('Content-Length',5);return res.end('notes')}
    res.writeHead(404);res.end();
  });
  upstream.listen(0,'127.0.0.1');await once(upstream,'listening');
  const stop=async()=>{if(child?.connected){const done=once(child,'exit');child.send('close');await done}};
  t.after(async()=>{if(upstream.listening)upstream.close();await stop();rmSync(dir,{recursive:true,force:true})});
  async function start(...flags){
    child=fork('tools/labeler-server.mjs',['--port',testPort,'--out-dir',dir,...flags],{silent:true,windowsHide:true});
    const [{port}]=await once(child,'message');
    return 'http://127.0.0.1:'+port+'/api/studio/lxns/';
  }
  let base=await start('--studio-origin','http://127.0.0.1:'+upstream.address().port);
  const get=(rel,opts)=>fetch(base+rel,opts),hash=s=>createHash('sha256').update(s).digest('hex');
  const [r,cat]=await Promise.all([get('manifest'),get('../../catalog')]);
  assert.equal(cat.status,200);assert.equal(r.status,200);assert.equal(pulls,1);
  const info=await r.json();
  assert.equal(info.available,true);assert.equal(info.stagesAvailable,true);
  assert.equal(info.source,'studio');
  for(const [key,value] of Object.entries({...sources,handUi})){
    const mod=await get('module/'+key+'.mjs?raw=1');
    assert.equal(await mod.text(),value);assert.equal(mod.headers.get('x-lxns-sha256'),hash(value));
    const m=info.modules[key];assert.equal(m.rawSha256??m.sha256,hash(value));assert.equal(m.bytes,Buffer.byteLength(value));
  }
  assert.equal(await (await get('module/handRenderer.mjs')).text(),'hands-joined');
  assert.equal(info.modules.handRenderer.patchedSha256,hash('hands-joined'));
  assert.equal((await get('module/unknown.mjs')).status,404);
  const head=await get('assets/chunithm.bin',{method:'HEAD'});
  assert.equal(head.headers.get('content-length'),'5');assert.equal(await head.text(),'');
  const notes=await get('assets/chunithm.bin');
  assert.equal(notes.headers.get('x-lxns-source'),'studio');assert.equal(await notes.text(),'notes');
  assert.equal(await (await get('assets/judge-timing.bin')).text(),'timing');
  assert.equal(pulls,1);
  for(const rel of ['.secret','a//b','a%5cb','%2e%2e%2fsecret','file%3Aname','file%00','bad%23']){
    assert.equal((await get('assets/'+rel)).status,403);
  }
  await new Promise(resolve=>upstream.close(resolve));
  assert.equal((await get('assets/chunithm.bin')).headers.get('x-lxns-source'),'cache');
  await stop();base=await start('--no-studio-proxy');
  assert.equal((await (await get('manifest')).json()).source,'cache');
  assert.equal(await (await get('module/handRenderer.mjs')).text(),'hands-joined');
  assert.equal(await (await get('assets/chunithm.bin')).text(),'notes');
  assert.equal((await get('assets/absent.bin')).status,503);
  assert.equal(await (await get('module/audioSync.mjs')).text(),sources.audioSync);
});

test('simultaneous same-hand palm chords and attached AIR keep a smooth wrist path',async()=>{
  const chart='bpm 0 200\nbeat 0 4/4\ntap 96 9-12\n  air up\ntap 96 13-16\n  air up\ntap 288 4-6';
  const labelPalm=n=>Object.assign(n,{verified:true,source:'human_edited',hand:'R',primitive:'PALM_JOIN',
    subPrimitive:'palm',fingers:['R2','R3','R4','R5'],slideRelays:[],airAction:null,row:'upper'});
  const labelAir=n=>Object.assign(n,{verified:true,source:'human_edited',hand:'R',primitive:'CLOTH_AIR',
    subPrimitive:'air_wave',fingers:['R2','R3','R4','R5'],slideRelays:[],
    airAction:{motion:'raise',dir:'up',peakCm:IR.peak,targetX:(n.l+n.r+1)/2},row:'upper'});
  for(const grouped of [false,true])for(const mode of ['annotations_only','hybrid']){
    const m=await prefill({chartText:chart}),ms=m.doc.notes[0].ms;
    for(const n of m.doc.notes){
      if(n.kind==='tap'&&n.ms===ms)labelPalm(n);
      else if(n.kind==='air')labelAir(n);
      else Object.assign(n,{verified:true,source:'human_edited',hand:'L',primitive:'INDEP_PRESS',
        subPrimitive:'press',fingers:['L2'],slideRelays:[],airAction:null});
      n.gestureGroupId=grouped&&Math.abs(n.ms-ms)<1?'chord':null;
    }
    const t=synth(m,mode),xs=[];
    for(let at=ms-100;at<=ms+150;at+=dt)xs.push(t.evalPoseAt(at).R.wrist.x);
    let maxDx=0;for(let i=1;i<xs.length;i++)maxDx=Math.max(maxDx,Math.abs(xs[i]-xs[i-1]));
    assert.ok(maxDx<0.45,grouped+' '+mode+' max|dx|='+maxDx);
    assert.ok(Math.abs(t.evalPoseAt(ms).R.wrist.x-t.evalPoseAt(ms+dt).R.wrist.x)<0.08);
    assert.ok(Math.abs(t.evalPoseAt(ms).R.wrist.x-13)<1.2);
    const start=Math.round(ms/dt);
    if(mode==='hybrid')assert.ok(t.mask[start+20]>0.5);
    const tips=t.tracks.R.tips.filter(tip=>tip.note[start]).map(tip=>tip.x[start]);
    assert.ok(Math.max(...tips)-Math.min(...tips)<=3.5);
  }
});

test('audioSync anchor follows the BGM clock and falls back without 4399',()=>{
  const fallback=fallbackSfxAnchor({ms:1500,rate:1.25,offsetMs:40,playing:true,audio:{currentTime:1.54}});
  assert.equal(fallback.seconds,1.5);assert.equal(fallback.rate,1.25);assert.equal(fallback.offsetMs,40);
  const clock={sfxAnchor:()=>({seconds:1.5,rate:1.25,offsetMs:40,outputLatency:0.012})};
  assert.deepEqual(anchorFromClock(clock,fallback),clock.sfxAnchor());
  assert.equal(anchorFromClock(null,fallback),fallback);
  assert.equal(anchorFromClock({sfxAnchor(){throw Error('missing')}},fallback),fallback);
});

test('LXNS CDN fallback serves music and jacket with Range and local cache',async t=>{
  let cdnHits=0;
  const studio=createServer((req,res)=>{res.writeHead(404);res.end()});
  const cdn=createServer((req,res)=>{
    cdnHits++;
    if(req.url==='/chunithm/music/9.mp3'){
      const body=Buffer.from('abcdefghij');
      if(req.method==='HEAD'){res.writeHead(200,{'Content-Type':'audio/mpeg','Content-Length':body.length,'Accept-Ranges':'bytes'});return res.end()}
      const range=req.headers.range;
      if(range==='bytes=2-4'){
        res.writeHead(206,{'Content-Type':'audio/mpeg','Content-Range':'bytes 2-4/10','Accept-Ranges':'bytes','Content-Length':3});
        return res.end(body.subarray(2,5));
      }
      res.writeHead(200,{'Content-Type':'audio/mpeg','Content-Length':body.length,'Accept-Ranges':'bytes'});
      return res.end(body);
    }
    if(req.url==='/chunithm/jacket/9.png'){
      res.writeHead(200,{'Content-Type':'image/png','Content-Length':4});
      return res.end(req.method==='HEAD'?undefined:Buffer.from('png!'));
    }
    res.writeHead(404);res.end();
  });
  studio.listen(0,'127.0.0.1');cdn.listen(0,'127.0.0.1');
  await Promise.all([once(studio,'listening'),once(cdn,'listening')]);
  const dir=mkdtempSync(join(tmpdir(),'label-cdn-'));
  const child=fork('tools/labeler-server.mjs',['--port',testPort,'--out-dir',dir,
    '--studio-origin','http://127.0.0.1:'+studio.address().port,
    '--lxns-cdn-origin','http://127.0.0.1:'+cdn.address().port],{silent:true,windowsHide:true});
  t.after(async()=>{
    if(studio.listening)studio.close();
    if(cdn.listening)cdn.close();
    if(child.connected){const exit=once(child,'exit');child.send('close');await exit}
    rmSync(dir,{recursive:true,force:true});
  });
  const [{port}]=await once(child,'message'),base='http://127.0.0.1:'+port+'/api/studio/';
  const info=await (await fetch(base+'music-info/9')).json();
  assert.equal(info.available,true);assert.equal(info.source,'lxns');
  assert.equal(info.jacketAvailable,true);assert.equal(info.jacketUrl,'/api/studio/jacket/9');
  const music=await fetch(base+'music/9');
  assert.equal(music.status,200);assert.equal(await music.text(),'abcdefghij');
  const range=await fetch(base+'music/9',{headers:{Range:'bytes=2-4'}});
  assert.equal(range.status,206);assert.equal(range.headers.get('content-range'),'bytes 2-4/10');
  assert.equal(await range.text(),'cde');
  const jacket=await fetch(base+'jacket/9');
  assert.equal(jacket.status,200);assert.equal(await jacket.text(),'png!');
  const hits=cdnHits;
  assert.equal(await (await fetch(base+'music/9')).text(),'abcdefghij');
  assert.equal(cdnHits,hits);
  assert.equal((await fetch(base+'music/8')).status,404);
});

const wristPath=(t,h,from,to)=>{
  const xs=[],zs=[];
  for(let ms=from;ms<=to+1e-6;ms+=dt){
    const p=t.evalPoseAt(ms)[h];
    xs.push(p.wrist.x);zs.push(p.palmHeightCm);
  }
  let maxDx=0;for(let i=1;i<xs.length;i++)maxDx=Math.max(maxDx,Math.abs(xs[i]-xs[i-1]));
  return {xs,zs,maxDx};
};
const motionErrors=(m,mode='annotations_only')=>issues(m,mode).filter(i=>
  ['OVERSPEED_X','OVERSPEED_ARM','AIR_FLIGHT_SHORT'].includes(i.code));

test('overlapping same-hand AIR returns to the deck for attached keys, including an explicit dip',async()=>{
  const labelAir=(n,sub)=>Object.assign(n,{verified:true,source:'human_edited',hand:'L',primitive:'CLOTH_AIR',
    subPrimitive:sub,fingers:['L2','L3'],slideRelays:[],
    airAction:{motion:n.endMs>n.ms?'hold':'raise',dir:n.airDir??'up',peakCm:IR.peak,targetX:(n.l+n.r+1)/2},row:'upper'});
  const staggered=await prefill({chartText:'bpm 0 200\nbeat 0 4/4\ntap 96 4-6\n  air upleft\ntap 120 4-6\n  air up\ntap 384 8-10'});
  for(const n of staggered.doc.notes){
    if(n.kind==='air')labelAir(n,'air_wave');
    else if(n.l<=6)label(n,'L','press',['L3']);
    else label(n,'R','press',['R3']);
  }
  const airs=staggered.doc.notes.filter(n=>n.kind==='air');
  for(const mode of ['annotations_only','hybrid']){
    const t=synth(staggered,mode),path=wristPath(t,'L',airs[0].ms,airs[1].ms+180);
    assert.ok(path.maxDx<0.45,mode+' staggered AIR max|dx|='+path.maxDx);
    for(const arrow of airs)assert.ok(t.evalPoseAt(arrow.ms).L.contact);
    assert.ok(t.evalPoseAt(airs[1].ms+80).L.palmHeightCm>IR.beams[0].z);
    assert.ok(createJudgment(staggered.pc,t,staggered.doc).events.every(e=>e.tier===0));
    assert.deepEqual(motionErrors(staggered,mode),[]);
  }
  const holds=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 192 4-6\n  airhold -> 576\ntap 288 5-7\n  airhold -> 576\ntap 768 8-10'});
  for(const n of holds.doc.notes){
    if(n.kind==='airhold')labelAir(n,'air_hold');
    else if(n.kind==='tap'&&n.l<8)label(n,'L','press',['L3']);
    else label(n,'R','press',['R3']);
  }
  const holdNotes=holds.doc.notes.filter(n=>n.kind==='airhold');
  const holdPath=wristPath(synth(holds,'annotations_only'),'L',holdNotes[0].ms,holdNotes[0].endMs);
  assert.ok(holdPath.maxDx<0.45,'overlapping AIR-HOLD max|dx|='+holdPath.maxDx);
  const second=holdNotes[1].ms,held=synth(holds,'annotations_only');
  assert.ok(held.evalPoseAt(second).L.contact);
  for(const ms of [second-120,second+120])assert.ok(held.evalPoseAt(ms).L.palmHeightCm>IR.beams[0].z);
  assert.ok(createJudgment(holds.pc,held,holds.doc).events.every(e=>e.tier===0));
  assert.deepEqual(motionErrors(holds),[]);
  const dipChart=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 192 6-8\n  airhold -> 576\ntap 384 4-6\n  air up\ntap 768 4-6'});
  const hold=dipChart.doc.notes.find(n=>n.kind==='airhold'),dip=dipChart.doc.notes.find(n=>n.kind==='air');
  for(const n of dipChart.doc.notes){
    if(n.kind==='tap')label(n,'R','press',['R3']);
    else Object.assign(n,{hand:'L',fingers:['L2','L3'],verified:true,source:'human_edited',slideRelays:[]});
  }
  dip.subPrimitive='air_dip';dip.airAction.motion='air_dip';
  const dipSynth=synth(dipChart,'annotations_only');
  assert.ok(dipSynth.evalPoseAt(dip.ms).L.contact);
  assert.equal(dipSynth.evalPoseAt(dip.ms-200).L.palmHeightCm,hold.airAction.peakCm);
  assert.deepEqual(issues(dipChart,'annotations_only').filter(i=>i.code==='OVERSPEED_ARM'),[]);
});

test('parallel overlapping same-hand slides and end flick keep a smooth wrist',async()=>{
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\nslide 192 2-4 -> 576 8-10\nslide 288 3-5 -> 576 9-11\nflick 576 9-11\ntap 768 4-6'});
  for(const n of m.doc.notes){
    if(n.kind==='slide')label(n,'L','glide',['L2','L3']);
    else if(n.kind==='flick')label(n,'L','flick',['L2','L3']);
    else label(n,'R','press',['R3']);
  }
  const slides=m.doc.notes.filter(n=>n.kind==='slide'),flick=m.doc.notes.find(n=>n.kind==='flick');
  for(const mode of ['annotations_only','hybrid']){
    const t=synth(m,mode),path=wristPath(t,'L',slides[0].ms,flick.ms+80);
    assert.ok(path.maxDx<0.45,mode+' slide max|dx|='+path.maxDx);
    const join=Math.round((slides[1].ms-slides[0].ms)/dt);
    assert.ok(Math.abs(path.xs[join]-path.xs[join-1])<0.25,mode+' slide join snap');
    const end=Math.round((flick.ms-slides[0].ms)/dt);
    assert.ok(Math.abs(path.xs[end]-path.xs[end-1])<0.25,mode+' slide/flick handoff snap');
    assert.deepEqual(motionErrors(m,mode).filter(i=>i.code!=='AIR_FLIGHT_SHORT'),[]);
  }
});

test('dense same-hand flick stream oscillates without teleports',async()=>{
  const m=await prefill({chartText:'bpm 0 200\nbeat 0 4/4\nflick 96 8-15\nflick 112 8-15\nflick 128 8-15\nflick 144 8-15\nflick 160 8-15\nflick 176 8-15\nflick 192 8-15\nflick 208 8-15\ntap 320 4-6'});
  for(const n of m.doc.notes){
    if(n.kind==='flick')label(n,'R','flick',['R2','R3']);
    else label(n,'L','press',['L3']);
  }
  const flicks=m.doc.notes.filter(n=>n.kind==='flick');
  for(const mode of ['annotations_only','hybrid']){
    const t=synth(m,mode),path=wristPath(t,'R',flicks[0].ms,flicks.at(-1).ms+60);
    assert.ok(path.maxDx<0.85,mode+' flick max|dx|='+path.maxDx);
    for(let i=1;i<path.xs.length;i++)assert.ok(Math.abs(path.xs[i]-path.xs[i-1])<1.2,mode+' 1-frame flick teleport');
    const turns=path.xs.slice(1).map((x,i)=>Math.sign(x-path.xs[i])).filter(Boolean);
    assert.ok(turns.some((s,i)=>i&&s!==turns[i-1]),mode+' flick stream did not oscillate');
    assert.deepEqual(issues(m,mode).filter(i=>i.severity==='error'&&['OVERSPEED_X','OVERSPEED_ARM'].includes(i.code)),[]);
  }
});

test('three palm postures distinguish join, ordinary palm, and wide splayed palm geometry',async()=>{
  const build=async(chart,sub,fingers)=>{
    const m=await prefill({chartText:chart});
    for(const n of m.doc.notes){
      Object.assign(n,{verified:true,source:'human_edited',hand:'L',primitive:'PALM_JOIN',
        subPrimitive:sub,fingers,slideRelays:[],airAction:null,row:'upper'});
    }
    const t=synth(m,'annotations_only'),hitMs=m.doc.notes[0].ms;
    const nextMs=m.doc.notes.find(n=>n.ms>hitMs).ms;
    const hit=t.evalPoseAt(hitMs).L,gap=t.evalPoseAt((hitMs+nextMs)/2).L;
    const xs=hit.fingers.map(f=>f.tip.x),xs4=xs.slice(1);
    const span4=Math.max(...xs4)-Math.min(...xs4),span5=Math.max(...xs)-Math.min(...xs);
    const pipArch=hit.fingers.slice(1).reduce((s,f)=>s+(f.pip.z-f.mcp.z),0)/4;
    const thumbOut=Math.abs(hit.fingers[0].tip.x-hit.palm.x);
    for(const [i,f] of hit.fingers.entries()){
      let len=0,prev;
      for(const j of [f.mcp,f.pip,f.dip,f.tip]){
        if(prev)len+=Math.hypot(j.x-prev.x,3*(j.deckV-prev.deckV),j.z-prev.z);
        prev=j;
      }
      assert.ok(Math.abs(len-FREE_LEN[i])<1e-5);
    }
    assert.deepEqual(motionErrors(m,'annotations_only'),[]);
    return {hit,gap,span4,span5,pipArch,thumbOut};
  };
  const join=await build('bpm 0 200\nbeat 0 4/4\ntap 96 4-7\ntap 144 4-7\ntap 192 4-7','join',['L2','L3','L4','L5']);
  const palm=await build('bpm 0 200\nbeat 0 4/4\ntap 96 4-7\ntap 144 4-7\ntap 192 4-7','palm',['L2','L3','L4','L5']);
  const wide=await build('bpm 0 200\nbeat 0 4/4\ntap 96 2-8\ntap 144 2-8\ntap 192 2-8','palm',['L1','L2','L3','L4','L5']);
  const wideChord=await build('bpm 0 200\nbeat 0 4/4\ntap 96 2-4\ntap 96 6-8\ntap 144 2-4\ntap 144 6-8','palm',['L2','L3','L4','L5']);
  // Lateral finger spread strictly widens: join < ordinary palm < wide splayed palm.
  assert.ok(join.span4<1.25,'join tightly joined: '+join.span4);
  assert.ok(join.span4+0.7<palm.span4&&palm.span4+0.7<wide.span4,
    `spans: join=${join.span4} palm=${palm.span4} wide=${wide.span4}`);
  assert.ok(wideChord.span4>palm.span4+0.7,'wide chord derives wide palm spread');
  // Thumb splays forcefully outward in wide palm (even when only 4 fingers are marked on a wide chord).
  assert.ok(join.thumbOut<palm.thumbOut&&palm.thumbOut<wide.thumbOut);
  assert.ok(wideChord.thumbOut>palm.thumbOut+0.4);
  assert.ok(join.span5<palm.span5&&palm.span5<wide.span5);
  // Finger arch/cupping monotonically flattens: join (cupped) > palm (flatter) > wide_palm (flat/straight).
  assert.ok(join.pipArch>palm.pipArch+0.10&&palm.pipArch>wide.pipArch+0.08,
    `pipArch: join=${join.pipArch} palm=${palm.pipArch} wide=${wide.pipArch}`);
  // Between-strike vertical lift: join is shallow/low, palm & wide_palm lift higher without triggering IR.
  assert.equal(join.gap.contact,false);assert.equal(palm.gap.contact,false);assert.equal(wide.gap.contact,false);
  assert.ok(join.gap.palmHeightCm>join.hit.palmHeightCm+0.25);
  assert.ok(palm.gap.palmHeightCm>join.gap.palmHeightCm+0.40);
  assert.ok(wide.gap.palmHeightCm>=palm.gap.palmHeightCm);
  assert.ok(wide.gap.palmHeightCm<IR.beams[0].z);
});

test('between-strike posture lock eliminates join stream jitter and morphs on shape change or long idle',async()=>{
  const chart=[
    'bpm 0 200','beat 0 4/4',
    // 4 consecutive join hits (150ms apart)
    'tap 96 4-7','tap 144 4-7','tap 192 4-7','tap 240 4-7',
    // transitions: palm (<=4), wide palm (>4), INDEP_PRESS
    'tap 288 4-7','tap 336 2-8','tap 384 5-6',
    // long idle (> 700ms) followed by a join tap
    'tap 672 4-7'
  ].join('\n');
  const m=await prefill({chartText:chart}),ns=m.doc.notes;
  for(let i=0;i<4;i++)Object.assign(ns[i],{verified:true,source:'human_edited',hand:'L',primitive:'PALM_JOIN',
    subPrimitive:'join',fingers:['L2','L3','L4','L5'],slideRelays:[],airAction:null,row:'upper'});
  Object.assign(ns[4],{verified:true,source:'human_edited',hand:'L',primitive:'PALM_JOIN',
    subPrimitive:'palm',fingers:['L2','L3','L4','L5'],slideRelays:[],airAction:null,row:'upper'});
  Object.assign(ns[5],{verified:true,source:'human_edited',hand:'L',primitive:'PALM_JOIN',
    subPrimitive:'palm',fingers:['L1','L2','L3','L4','L5'],slideRelays:[],airAction:null,row:'upper'});
  label(ns[6],'L','press',['L3']);
  Object.assign(ns[7],{verified:true,source:'human_edited',hand:'L',primitive:'PALM_JOIN',
    subPrimitive:'join',fingers:['L2','L3','L4','L5'],slideRelays:[],airAction:null,row:'upper'});
  const t=synth(m,'annotations_only');
  const ref=t.evalPoseAt(ns[0].ms).L;
  const refOff=ref.fingers.map(f=>f.tip.x-ref.palm.x);
  const refArch=ref.fingers.slice(1).map(f=>f.pip.z-f.mcp.z);
  let maxOffDrift=0,maxArchDrift=0,maxWristXDrift=0,maxStepZ=0,gapMinZ=Infinity,gapMaxZ=0;
  let prevZ=ref.palmHeightCm;
  for(let ms=ns[0].ms;ms<=ns[3].ms+16;ms+=dt){
    const h=t.evalPoseAt(ms).L;
    maxWristXDrift=Math.max(maxWristXDrift,Math.abs(h.wrist.x-ref.wrist.x));
    maxStepZ=Math.max(maxStepZ,Math.abs(h.palmHeightCm-prevZ));
    prevZ=h.palmHeightCm;
    for(let i=0;i<5;i++)maxOffDrift=Math.max(maxOffDrift,Math.abs((h.fingers[i].tip.x-h.palm.x)-refOff[i]));
    for(let i=1;i<5;i++)maxArchDrift=Math.max(maxArchDrift,Math.abs((h.fingers[i].pip.z-h.fingers[i].mcp.z)-refArch[i-1]));
    if(!h.contact){gapMinZ=Math.min(gapMinZ,h.palmHeightCm);gapMaxZ=Math.max(gapMaxZ,h.palmHeightCm)}
  }
  // Across the entire join stream, finger spread and curl stay rigidly locked with zero REST_OFF snap.
  assert.ok(maxOffDrift<1e-4,'finger lateral offset drifted in join stream: '+maxOffDrift);
  assert.ok(maxArchDrift<1e-4,'finger arch/curl jittered in join stream: '+maxArchDrift);
  assert.ok(maxWristXDrift<1e-4,'wrist drifted laterally in stationary join stream: '+maxWristXDrift);
  assert.ok(maxStepZ<0.25,'vertical hinge lift must be smooth: '+maxStepZ);
  assert.ok(gapMaxZ>ref.palmHeightCm+0.25&&gapMaxZ<ref.palmHeightCm+1.0,'shallow join lift: '+gapMaxZ);
  // Smooth morphing across different hand shapes (join -> palm -> wide_palm -> press).
  const span4=ms=>{const xs=t.evalPoseAt(ms).L.fingers.slice(1).map(f=>f.tip.x);return Math.max(...xs)-Math.min(...xs)};
  const midJP=span4((ns[3].ms+ns[4].ms)/2),midPW=span4((ns[4].ms+ns[5].ms)/2);
  assert.ok(midJP>span4(ns[3].ms)+0.15&&midJP<span4(ns[4].ms)-0.15);
  assert.ok(midPW>span4(ns[4].ms)+0.15&&midPW<span4(ns[5].ms)-0.15);
  // Long idle relaxation: holds join posture shortly after a join hit, relaxes to rest after > 600ms.
  const idleChart=await prefill({chartText:'bpm 0 200\nbeat 0 4/4\ntap 96 4-7\ntap 480 4-7'});
  for(const n of idleChart.doc.notes)Object.assign(n,{verified:true,source:'human_edited',hand:'L',primitive:'PALM_JOIN',
    subPrimitive:'join',fingers:['L2','L3','L4','L5'],slideRelays:[],airAction:null,row:'upper'});
  const it=synth(idleChart,'annotations_only'),t0=idleChart.doc.notes[0].ms;
  const spanAtMs=ms=>{const xs=it.evalPoseAt(ms).L.fingers.slice(1).map(f=>f.tip.x);return Math.max(...xs)-Math.min(...xs)};
  assert.ok(Math.abs(spanAtMs(t0+200)-spanAtMs(t0))<0.02,'short pause holds join posture');
  assert.ok(spanAtMs(t0+700)>1.95,'long idle relaxes back toward REST_OFF');
  assert.ok(it.tracks.L.flat[Math.round((t0+700)/dt)]<0.25,'long idle relaxes flatness to rest');
});

test('hybrid mode smoothly blends joints across mask 0 -> 0.05 -> 0.5 -> 1 -> 0 and isolates unedited hand',async()=>{
  const {input}=await loadCatalog('3-2'),m=await prefill(input);
  const rn=m.doc.notes.find(n=>n.hand==='R'&&n.kind==='tap'&&n.ms>3000);
  assert.ok(rn);
  const targetX=rn.r+0.5<=15?rn.r+0.5:Math.max(8,rn.l-0.5);
  Object.assign(rn,{verified:true,source:'human_edited',hand:'R',primitive:'PALM_JOIN',
    subPrimitive:'palm',fingers:['R2','R3','R4','R5'],slideRelays:[],airAction:null,row:'upper',contactX:targetX});
  const t=synth(m,'hybrid'),pure=synth(m,'annotations_only'),start=Math.round(rn.ms/dt);
  // Per-hand masks: editing only a right-hand note leaves masks.L at 0 everywhere.
  assert.equal(t.masks.L[start],0);
  assert.equal(t.masks.R[start],1);
  assert.equal(t.masks.R[start-16],0);
  assert.ok(t.masks.R[start-14]>0.02&&t.masks.R[start-14]<0.08,'near 0.05 entry blend');
  assert.ok(Math.abs(t.masks.R[start-8]-0.5)<0.02,'0.5 midpoint entry blend');
  const exitMid=start+5+8;
  assert.ok(Math.abs(t.masks.R[exitMid]-0.5)<0.02,'0.5 midpoint exit blend');
  assert.equal(t.masks.R[start+5+16],0);
  // Check exact joint interpolation at intermediate mask points (~0.05 and ~0.5) on both entry and exit.
  for(const k of [start-14,start-8,start+5+8,start+5+14]){
    const ms=k*dt,u=t.masks.R[k],hyb=t.evalPoseAt(ms),raw=m.timeline.evalPoseAt(ms),syn=pure.evalPoseAt(ms);
    assert.ok(u>0&&u<1);
    for(const j of ['palm','wrist']){
      for(const c of ['x','deckV','z']){
        const exp=raw.R[j][c]+(syn.R[j][c]-raw.R[j][c])*u;
        assert.ok(Math.abs(hyb.R[j][c]-exp)<1e-4,`${j}.${c} at k=${k} u=${u}`);
      }
    }
    const rawDeckV=raw.R.deckV??(raw.R.wrist.deckV-1.08);
    assert.ok(Math.abs(hyb.R.deckV-(rawDeckV+(syn.R.deckV-rawDeckV)*u))<1e-4);
    for(let i=0;i<5;i++){
      for(const j of ['mcp','pip','dip','tip']){
        for(const c of ['x','deckV','z']){
          const exp=raw.R.fingers[i][j][c]+(syn.R.fingers[i][j][c]-raw.R.fingers[i][j][c])*u;
          assert.ok(Math.abs(hyb.R.fingers[i][j][c]-exp)<1e-4,`finger ${i} ${j}.${c} at k=${k}`);
        }
      }
      const expP=(raw.R.fingers[i].pressure??0)+((syn.R.fingers[i].pressure??0)-(raw.R.fingers[i].pressure??0))*u;
      assert.ok(Math.abs(hyb.R.fingers[i].pressure-expP)<1e-4);
    }
  }
  // Check continuity across the entire 0 -> 1 -> 0 window: no 1-frame snap at mask boundaries,
  // and unedited left hand remains bit-for-bit identical to solver.evalPoseAt(ms).L.
  let prev=null;
  for(let k=start-18;k<=start+5+18;k++){
    const ms=k*dt,hyb=t.evalPoseAt(ms),raw=m.timeline.evalPoseAt(ms);
    assert.equal(hyb.L.wrist.x,raw.L.wrist.x);
    assert.equal(hyb.L.palm.z,raw.L.palm.z);
    for(let i=0;i<5;i++){
      assert.equal(hyb.L.fingers[i].tip.x,raw.L.fingers[i].tip.x);
      assert.equal(hyb.L.fingers[i].tip.z,raw.L.fingers[i].tip.z);
    }
    if(prev&&(k===start-15||k===start+5+16)){
      // Boundary frames where mask transitions 0 -> 0.01 and 0.01 -> 0 must never hard-switch.
      const dw=Math.hypot(hyb.R.wrist.x-prev.R.wrist.x,hyb.R.wrist.deckV-prev.R.wrist.deckV,hyb.R.wrist.z-prev.R.wrist.z);
      assert.ok(dw<0.15,'boundary wrist snap at k='+k+': '+dw);
      for(let i=0;i<5;i++){
        const a=hyb.R.fingers[i].tip,b=prev.R.fingers[i].tip;
        const df=Math.hypot(a.x-b.x,a.deckV-b.deckV,a.z-b.z);
        assert.ok(df<0.15,`boundary tip ${i} snap at k=${k}: ${df}`);
      }
    }
    prev=hyb;
  }
});

test('audioController never double-plays HTML <audio> alongside WebAudio master clock',async()=>{
  const {audioController}=await import('../labeler/ui/audio-controller.mjs');
  const makeDom=()=>{
    const els=new Map();
    const get=id=>{
      if(!els.has(id)){
        const el={id,dataset:{},value:id==='rate'?'1':id==='volume'?'0.8':'0',
          textContent:'',title:'',attributes:{},
          setAttribute(k,v){this.attributes[k]=v},click(){},blur(){}};
        els.set(id,el);
      }
      return els.get(id);
    };
    return get;
  };
  class MockAudio{
    constructor(){
      this.paused=true;this.seeking=false;this.readyState=4;this.duration=120;
      this.currentTime=0;this.volume=1;this.muted=false;this.playbackRate=1;
      this.preservesPitch=true;this.src='';this.playCalls=0;this.pauseCalls=0;
      MockAudio.instances.push(this);
    }
    play(){this.playCalls++;this.paused=false;return Promise.resolve()}
    pause(){this.pauseCalls++;this.paused=true}
    load(){}
    removeAttribute(k){if(k==='src')this.src=''}
  }
  MockAudio.instances=[];

  class MockAudioContext{
    constructor(){this.state='running';this.currentTime=0}
    resume(){this.state='running';return Promise.resolve()}
    async decodeAudioData(){return {duration:120}}
  }

  let clockCreated=0,clockPlayCalls=0,clockPauseCalls=0;
  function createMockClock(){
    clockCreated++;
    let attachedAudio=null,hasBuf=false,playing=false,ms=0,vol=1,muted=false;
    return {
      attachAudioElement(el){attachedAudio=el;if(el&&!el.paused)el.pause()},
      attachAudioBuffer(_ctx,buf){
        hasBuf=Boolean(buf);
        if(hasBuf&&attachedAudio&&!attachedAudio.paused)attachedAudio.pause();
      },
      detachAudioBuffer(){hasBuf=false},
      setOffsetMs(){},
      setPlaybackRate(){},
      setVolume(v,m){vol=v;if(m!==undefined)muted=Boolean(m);if(attachedAudio){attachedAudio.volume=vol;attachedAudio.muted=muted}},
      seek(next){ms=next;return ms},
      play(){
        clockPlayCalls++;playing=true;
        if(hasBuf){if(attachedAudio&&!attachedAudio.paused)attachedAudio.pause();}
        else if(attachedAudio&&!muted&&vol>0){attachedAudio.play();}
      },
      pause(){clockPauseCalls++;playing=false;if(attachedAudio&&!attachedAudio.paused)attachedAudio.pause()},
      tick(dtMs){if(playing)ms+=dtMs;return ms},
      getSyncDiagnostics(){return {mode:hasBuf?'webaudio':'html5',hasAudioBuffer:hasBuf,playing}},
      get currentMs(){return ms},
      get isPlaying(){return playing},
    };
  }

  const s={now:0,playing:false,doc:{chart:{durationMs:120000}},view:{volume:.8,muted:false,audioOffsetMs:0}};
  let resolveDecode;
  const decodeGate=new Promise(r=>{resolveDecode=r});
  class GatedAudioContext extends MockAudioContext{
    async decodeAudioData(){await decodeGate;return {duration:120}}
  }
  const ctrl=audioController(s,async()=>({available:true,url:'/api/music/1',source:'lxns'}),{
    Audio:MockAudio,
    AudioContext:GatedAudioContext,
    $:makeDom(),
    fetch:async()=>({arrayBuffer:async()=>new ArrayBuffer(8)}),
    loadStudioAudioSync:async()=>{
      await new Promise(r=>setTimeout(r,5));
      return {createAudioMasterClock:createMockClock};
    },
  });
  const htmlAudio=MockAudio.instances.at(-1);

  // Concurrent startup ensureClock + load() must create only one master clock.
  await ctrl.load(1,1);
  await new Promise(r=>setTimeout(r,20));
  assert.equal(clockCreated,1,'exactly one master clock should be created');

  // Start playing BEFORE WebAudio decode completes (HTML5 fallback inside master clock).
  s.playing=true;
  ctrl.seek(0);
  assert.equal(clockPlayCalls,1);
  assert.equal(htmlAudio.playCalls,1,'master clock starts HTML5 audio once while buffer decodes');
  assert.equal(htmlAudio.paused,false);

  // Now WebAudio buffer finishes decoding: HTML5 <audio> must pause immediately and NEVER restart.
  resolveDecode();
  await new Promise(r=>setTimeout(r,20));
  assert.equal(htmlAudio.paused,true,'HTML <audio> must be paused once WebAudio buffer attaches');

  for(let i=0;i<5;i++)s.now=ctrl.step(16);
  assert.ok(s.now>0,'master clock advances chart time');
  assert.equal(htmlAudio.paused,true,'HTML <audio> stays paused across animation frames');
  assert.equal(htmlAudio.playCalls,1,'HTML <audio>.play() must NOT be called again once WebAudio is active');

  // Late metadata event and seek during WebAudio playback must not restart HTML <audio>.
  htmlAudio.onloadedmetadata?.();
  ctrl.seek(1000);
  s.now=ctrl.step(16);
  assert.equal(htmlAudio.paused,true);
  assert.equal(htmlAudio.playCalls,1);

  ctrl.pause();
  s.playing=false;
  assert.ok(clockPauseCalls>=1);
  assert.equal(htmlAudio.paused,true);

  // Fallback mode when audioSync is unavailable: HTML <audio> plays as sole BGM source.
  const s2={now:0,playing:false,doc:{chart:{durationMs:120000}},view:{volume:.8,muted:false,audioOffsetMs:0}};
  const ctrl2=audioController(s2,async()=>({available:true,url:'/api/music/2',source:'lxns'}),{
    Audio:MockAudio,
    AudioContext:MockAudioContext,
    $:makeDom(),
    fetch:async()=>({arrayBuffer:async()=>new ArrayBuffer(8)}),
    loadStudioAudioSync:async()=>null,
  });
  const htmlAudio2=MockAudio.instances.at(-1);
  await ctrl2.load(2,2);
  s2.playing=true;
  ctrl2.seek(500);
  assert.equal(htmlAudio2.playCalls,1,'fallback plays HTML <audio> when audioSync is absent');
  assert.equal(htmlAudio2.paused,false);
  ctrl2.pause();
  assert.equal(htmlAudio2.paused,true);
});

test('edited L并 diagonal slide tracks full path and never drops when an unedited overlapping slide shares L',async()=>{
  const {input}=await loadCatalog('3-2'),m=await prefill(input);
  const n85=m.doc.notes[85],n86=m.doc.notes[86],n87=m.doc.notes[87],n88=m.doc.notes[88];
  Object.assign(n85,{verified:true,source:'human_edited',hand:'R',primitive:'PALM_JOIN',subPrimitive:'join',fingers:['R2','R3'],slideRelays:[],row:'auto'});
  Object.assign(n86,{verified:true,source:'human_edited',hand:'L',primitive:'PALM_JOIN',
    subPrimitive:'join',fingers:['L2','L3'],slideRelays:[],row:'auto'});
  Object.assign(n88,{verified:true,source:'human_edited',hand:'R',primitive:'PALM_JOIN',
    subPrimitive:'join',fingers:['R2','R3'],slideRelays:[],row:'auto'});
  assert.equal(n87.source,'solver_prefill');
  assert.equal(n87.hand,'L');
  const p86=m.activeNotes[86];
  for(const mode of ['hybrid','annotations_only']){
    const t=synth(m,mode),j=createJudgment(m.pc,t,m.doc);
    const evs=j.events.filter(e=>e.noteId===86);
    assert.equal(evs.length,7,mode+' should judge all 7 events of slide 86');
    for(const e of evs)assert.equal(e.tier,0,mode+' slide 86 event at '+Math.round(e.ms)+'ms dropped: tier='+e.tier);
    for(let ms=Math.ceil(n86.ms);ms<=Math.floor(n86.endMs);ms+=10){
      const [l,r]=spanAt(p86,ms);
      const pads=t.evalPoseAt(ms).L.fingers.filter(onDeck).map(f=>f.tip.x);
      assert.ok(pads.some(x=>x>=l&&x<r),mode+' L missed slide 86 at '+ms+'ms span=['+l.toFixed(2)+','+r.toFixed(2)+'] pads='+pads.map(x=>x.toFixed(2)).join(','));
    }
  }
  // Even if the distant overlapping slide is also edited to L, the active diagonal slide must finish instead of stranding in empty space.
  Object.assign(n87,{verified:true,source:'human_edited',hand:'L',primitive:'PALM_JOIN',
    subPrimitive:'join',fingers:['L2','L3'],slideRelays:[],row:'auto'});
  const t2=synth(m,'hybrid'),j2=createJudgment(m.pc,t2,m.doc);
  for(const e of j2.events.filter(e=>e.noteId===86))assert.equal(e.tier,0,'both-edited slide 86 dropped at '+Math.round(e.ms)+'ms');
});

function joined(n,h){
  const fingers=(h==='BOTH'?['L','R']:[h]).flatMap(s=>[s+'2',s+'3']);
  Object.assign(n,{hand:h,fingers,primitive:'PALM_JOIN',subPrimitive:'join',verified:true,
    source:'human_edited',slideRelays:[],gestureGroupId:null,contactX:null,row:'auto'});
}
function checkSpeed(t,h,from=0,to=t.count-1){
  let prev=t.evalPoseAt(from*dt)[h],vx=0;
  for(let k=from+1;k<=to;k++){
    const p=t.evalPoseAt(k*dt)[h],w=t.sample(h,k*dt);
    assert.ok(Math.abs(p.wrist.x-w.x)<1e-5&&Math.abs(p.palmHeightCm-w.zCm)<1e-5);
    const dx=(p.wrist.x-prev.wrist.x)*IR.pitch*1000/dt;
    const dy=(p.wrist.deckV-prev.wrist.deckV)*IR.depth*1000/dt;
    const dz=(p.palmHeightCm-prev.palmHeightCm)*1000/dt;
    assert.ok(Math.abs(dx)<=limits.x&&Math.hypot(dx,dy,dz)<=limits.arm&&dz<=IR.up&&-dz<=IR.down,h+' speed at '+k);
    if(k>from+1)assert.ok(Math.abs(dx-vx)<=limits.armDxChange,h+' abrupt turn at '+k);
    prev=p;vx=dx;
  }
}

test('hybrid releases an obsolete slide relay and stages the free hand above the crossing',async()=>{
  const m=await prefill({chartText:'bpm 0 180\nbeat 0 4/4\nslide 384 0-3 -> 768 12-15\nslide 768 0-3 -> 1152 12-15\ntap 1400 8-10'});
  const [a,b]=m.doc.notes;
  assert.ok(a.slideRelays.some(s=>s.hand==='R'));
  assert.ok(m.timeline.tracks.R.pads.some(p=>p.some(q=>q?.j?.n?.id===a.noteId)));
  joined(a,'L');joined(b,'R');
  // Exercise both baseline metadata and a later solve with different owners.
  for(const baseline of [a.solverBaseline,undefined]){
    a.solverBaseline=baseline;
    const t=synth(m,'hybrid'),first=Math.round(a.ms/dt),hit=Math.round(b.ms/dt);
    let crossed=false;
    for(let k=first;k<hit;k++){
      const {L,R}=t.evalPoseAt(k*dt);
      const [l,r]=spanAt(m.activeNotes[0],k*dt);
      assert.ok(L.fingers.some(f=>onDeck(f)&&f.tip.x>=l&&f.tip.x<r));
      assert.ok(!R.contact&&!R.irMask&&R.palmHeightCm>.30*IR.zScale);
      assert.ok(R.fingers.every(f=>!onDeck(f)&&f.noteId!==a.noteId));
      if(Math.abs(L.wrist.x-R.wrist.x)<1.5){
        crossed=true;
        assert.ok(R.palmHeightCm-L.palmHeightCm>=3.5);
      }
    }
    assert.ok(crossed);
    assert.ok(t.evalPoseAt(b.ms-250).R.wrist.x<4);
    assert.ok(t.evalPoseAt(b.ms).R.fingers.some(f=>onDeck(f)&&f.tip.x<4));
    assert.ok(t.masks.R.some(u=>u>0&&u<1)&&t.masks.R.includes(0));
    for(const h of ['L','R'])checkSpeed(t,h);
    assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t).filter(i=>i.severity!=='info'),[]);
    assert.equal(createJudgment(m.pc,t,m.doc).final.score,1010000);
  }
});

test('an isolated opposite-edge edit budgets the entry and exit blends in physical units',async()=>{
  const m=await prefill({chartText:'bpm 0 180\nbeat 0 4/4\ntap 96 0-3\ntap 384 12-15\ntap 672 0-3'});
  const [a,b,c]=m.doc.notes;
  joined(b,'L');
  const t=synth(m),hit=Math.round(b.ms/dt);
  assert.equal(t.masks.L[Math.round(a.ms/dt)],0);
  assert.equal(t.masks.L[Math.round(c.ms/dt)],0);
  assert.equal(t.masks.L[hit],1);
  assert.ok(t.masks.L.slice(0,hit).some(u=>u>0&&u<1));
  assert.ok(t.masks.L.slice(hit).some(u=>u>0&&u<1));
  checkSpeed(t,'L');
  assert.equal(createJudgment(m.pc,t,m.doc).final.score,1010000);
});

test('a slide reversal and tap transitions round the wrist path while keeping the ribbon covered',async()=>{
  const m=await prefill({chartText:'bpm 0 180\nbeat 0 4/4\nslide 192 0-3 -> 336 12-15 -> 480 0-3\ntap 576 12-15\ntap 768 0-3'});
  for(const n of m.doc.notes)joined(n,'L');
  for(const mode of ['annotations_only','hybrid']){
    const t=synth(m,mode),p=m.activeNotes[0];
    checkSpeed(t,'L');
    for(let k=Math.round(p.ms/dt);k<=Math.round(p.endMs/dt);k++){
      const [l,r]=spanAt(p,k*dt);
      assert.ok(t.evalPoseAt(k*dt).L.fingers.some(f=>onDeck(f)&&f.tip.x>=l&&f.tip.x<r));
    }
    assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t).filter(i=>i.code==='RAPID_REV'),[]);
    assert.equal(createJudgment(m.pc,t,m.doc).final.score,1010000);
  }
});

test('BOTH uses distinct halves of a shared tap and still reports forced collisions',async()=>{
  const m=await prefill({chartText:'bpm 0 180\nbeat 0 4/4\ntap 96 6-9\ntap 288 4-6'});
  const n=m.doc.notes[0];
  joined(n,'BOTH');
  for(const mode of ['annotations_only','hybrid']){
    const t=synth(m,mode),{L,R}=t.evalPoseAt(n.ms);
    assert.ok(R.wrist.x-L.wrist.x>=1.5);
    assert.ok(L.fingers.some(f=>onDeck(f)&&f.tip.x>=6&&f.tip.x<8));
    assert.ok(R.fingers.some(f=>onDeck(f)&&f.tip.x>=8&&f.tip.x<10));
    assert.ok(!diagnose(m.pc,m.activeNotes,m.doc,t).some(i=>i.code==='HAND_COLLISION'));
  }
  n.contactX=8;
  assert.ok(issues(m).some(i=>i.code==='HAND_COLLISION'));
});

// output/ is deliberately ignored by Git. Keep the same compact assignment
// fixture runnable in a clean checkout. Lowercase denotes untouched prefill.
function replayAssignments(doc){
  const hands=
    'LRLRLRLRLRLRLLLLLRLRLRLRLRLRLRLRLRLRLRLRLRLRLLLRLRLRLRLRLRLRLRLRLRLRLRLRRLRRLRLRLLLRLRLRRLRRRRRR'+
    'RRRRRRRRRRRLLLLLLLLLLLLLLLLRRRRRRRRLLLLLLLLRRRRLLLLRRRRRRRRLLLLLRRRRRLLLLLRRRRRRLLLLLRRRRRLLLLLR'+
    'RRRRRLRLRLRLRLRLRLRLRLRLRLRLRLRLRLRLRLRRLRRLRRLRRLRRLRRLRRLRRLRLRLRLRLRLRLRLRrLLRRRLLRLLRRRLLRLL'+
    'RRRLLRLLRRRLLRLRLRRRLllRLRLrrRLllRLRLRRRLLLRLLRLRLRLRLRLRLrrRllLrrRllLrrRllLrrRllLrrRRRllLLLrrRR'+
    'RllLLLrrrrRlllllrlrRLRlrlrBLRRRLLLRRRLLLrrRllLrrRllLLRRLRLLRRLRLLRRLRLLRRLRLRRRLLLRRRLLLLRRLRLLR'+
    'RLRLRRRLLLrrRllLLRRLRLLRRLRLRRRLLLRRRLLLRRRLLLRRRLLLRRRLLLRRRLLLRRRLLLRRRLLLRRRLLLRRRLLLRRRLLLRR'+
    'RLLLRRRLLLRRRLLLLRLRLLRRLLRR';
  assert.equal(hands.length,doc.notes.length);
  for(const [i,n] of doc.notes.entries()){
    const h=hands[i];
    if(h===h.toLowerCase())continue;
    joined(n,h==='B'?'BOTH':h);
    if([14,15,152,153].includes(i)){n.subPrimitive='beat';n.fingers.push(h+'4')}
    if(i>=600){n.subPrimitive='palm';n.fingers.push(h+'4',h+'5')}
  }
  label(doc.notes[115],'L','press');
  label(doc.notes[87],'R','glide',['R5']);
  assert.ok(splitRelay(doc.notes[87],34409.38271317421));
  return doc;
}

test('3-2 full hybrid replay preserves 1051 criticals, relay clearance and bounded motion',async()=>{
  const {input}=await loadCatalog('3-2'),m=await prefill(input);
  const file=new URL('../output/labels/3-2.label.json',import.meta.url);
  const docs=[replayAssignments(m.doc)];
  if(existsSync(file))docs.push(JSON.parse(readFileSync(file,'utf8')));
  for(const doc of docs){
    assert.equal(doc.notes.length,604);
    const t=createPoseSynth(m.pc,m.activeNotes,m.timeline,doc,'hybrid');
    const diag=diagnose(m.pc,m.activeNotes,doc,t);
    assert.deepEqual(diag.filter(i=>i.severity==='error'||i.severity==='warn'),[]);
    assert.deepEqual(diag.filter(i=>['HAND_COLLISION','OVERSPEED_X','OVERSPEED_ARM','RAPID_REV'].includes(i.code)),[]);
    const j=createJudgment(m.pc,t,doc),result=j.at(doc.chart.durationMs+500);
    assert.equal(result.score,1010000);
    assert.equal(result.maxCombo,1051);
    assert.deepEqual(result.counts,[1051,0,0,0]);
    // A one-frame dropout can still receive CRITICAL. Check contact too.
    assert.deepEqual(j.events.filter(e=>['slide','hold'].includes(e.kind)&&e.dropMs>0),[]);
    for(const ms of [2400,2500,2600,2700,2800]){
      const {L,R}=t.evalPoseAt(ms);
      assert.ok(L.contact&&!R.contact&&!R.irMask&&R.wrist.x<L.wrist.x-4);
    }
    assert.ok(t.evalPoseAt(2824).R.fingers.some(f=>onDeck(f)&&f.tip.x<4));
    for(let k=Math.round(34392/dt);k<=Math.round(34558/dt);k++){
      const {L,R}=t.evalPoseAt(k*dt);
      assert.ok(R.wrist.x-L.wrist.x>=1.5);
      for(const [hand,i] of [[L,87],[R,88]]){
        const [l,r]=spanAt(m.activeNotes[i],k*dt);
        assert.ok(hand.fingers.some(f=>onDeck(f)&&f.tip.x>=l&&f.tip.x<r));
      }
    }
    for(const h of ['L','R'])checkSpeed(t,h,Math.round(120000/dt),Math.round(124300/dt));
  }
});

test('prefill defaults all hold and slide heads (and relay segments) to PALM_JOIN/join (并)',async()=>{
  const chart='bpm 0 180\nbeat 0 4/4\nhold 96..288 1-4\nslide 384 10-13 -> 576 2-5\ntap 672 6-7';
  const raw=await prefill({chartText:chart});
  const longRaw=raw.doc.notes.filter(n=>n.kind==='hold'||n.kind==='slide');
  assert.equal(longRaw.length,2);
  for(const n of longRaw){
    assert.equal(n.primitive,'PALM_JOIN');
    assert.equal(n.subPrimitive,'join');
    assert.deepEqual(n.fingers,n.hand==='BOTH'?['L2','L3','R2','R3']:[n.hand+'2',n.hand+'3']);
    assert.equal(n.solverBaseline.primitive,'PALM_JOIN');
    assert.equal(n.solverBaseline.subPrimitive,'join');
  }
  const sRaw=synth(raw,'hybrid'),jRaw=createJudgment(raw.pc,sRaw,raw.doc);
  assert.ok(jRaw.events.length>0);
  assert.equal(jRaw.final.counts[3],0,'prefilled hold/slide should not MISS');
  const {input}=await loadCatalog('3-2'),cat=await prefill(input);
  const catLongs=cat.doc.notes.filter(n=>n.kind==='hold'||n.kind==='slide');
  assert.ok(catLongs.length>=50);
  for(const n of catLongs){
    assert.equal(n.primitive,'PALM_JOIN','note '+n.noteId+' ('+n.kind+') should default to PALM_JOIN');
    assert.equal(n.subPrimitive,'join','note '+n.noteId+' ('+n.kind+') should default to join');
    const expectedFingers=n.hand==='BOTH'?['L2','L3','R2','R3']:[n.hand+'2',n.hand+'3'];
    assert.deepEqual(n.fingers,expectedFingers,'note '+n.noteId+' fingers');
    for(const seg of n.slideRelays){
      assert.equal(seg.primitive,'PALM_JOIN');
      assert.equal(seg.subPrimitive,'join');
      const segFingers=seg.hand==='BOTH'?['L2','L3','R2','R3']:[seg.hand+'2',seg.hand+'3'];
      assert.deepEqual(seg.fingers,segFingers);
    }
  }
  validateLabelDocument(cat.doc,cat.doc.chart);
});

const atFrame=ms=>Math.round(ms/dt);
function checkTail(m,t,endMs){
  const {frame,maxFrame}=createSensorStream(t);
  assert.ok(maxFrame>=Math.ceil((endMs+2000)/dt));
  assert.ok(maxFrame>=atFrame(endMs)+240);
  assert.ok(maxFrame>=m.timeline.tracks.L.x.length);
  const start=atFrame(endMs);
  for(const h of ['L','R'])checkSpeed(t,h,start);
  for(let k=start;k<=maxFrame;k++){
    const p=t.evalPoseAt(k*dt);
    assert.equal(p.ms,k*dt);
    assert.ok(Number.isFinite(p.xBody));
    checkRig(p.L);checkRig(p.R);
    assert.equal(frame(k).irWarp,false);
  }
  assert.equal(frame(maxFrame).padMask|frame(maxFrame).irMask,0);
  assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t).filter(i=>
    i.code.startsWith('OVERSPEED_')&&i.endMs>=start*dt),[]);
}

test('Air 317-3 final TAP #1471 launches UP AIR #1472 after the playback endpoint',async()=>{
  const file=new URL('../output/labels/317-3.label.json',import.meta.url);
  const doc=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):null;
  const m=await prefill({chartText:doc?.chartText??'bpm 0 178\nbeat 0 4/4\ntap 41856 0-15 ex up\n  air up'});
  if(doc)m.doc=doc;
  else{
    const [tap,air]=m.doc.notes;
    joined(tap,'L');
    Object.assign(tap,{subPrimitive:'palm',fingers:['L2','L3','L4','L5']});
    Object.assign(air,{hand:'L',fingers:['L3'],verified:true,source:'human_edited'});
  }
  const end=m.doc.chart.durationMs;
  assert.ok(Math.abs(end-146966.3)<.01);
  for(const mode of ['hybrid','annotations_only']){
    const t=synth(m,mode),j=createJudgment(m.pc,t,m.doc),[tap,air]=j.events.slice(-2);
    if(doc)assert.deepEqual([tap.noteId,air.noteId],[1471,1472]);
    assert.equal(tap.ms,end);assert.equal(air.ms,end);
    assert.equal(tap.tier,0);assert.equal(air.tier,0);
    assert.equal(air.variant,'airUpTap');
    assert.ok(air.q>Math.ceil(end/dt)&&air.offsetMs<=windows.airUpTap[0][1]);
    assert.ok(t.evalPoseAt(air.q*dt).L.irMask);
    assert.deepEqual(j.at(end),j.final);
    checkTail(m,t,end);
  }
});

test('terminal AIR-HOLD actively strokes through the curtain at the node before release',async()=>{
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 192 4-5\n  airhold -> 384'});
  for(const n of m.doc.notes)n.verified=true;
  for(const mode of ['hybrid','annotations_only']){
    const t=synth(m,mode),j=createJudgment(m.pc,t,m.doc),action=j.events.at(-1);
    assert.equal(j.final.score,1010000);
    assert.equal(action.variant,'action');
    assert.ok(Math.abs(action.q-atFrame(action.ms))<=2);
    assert.ok(action.enterMask||action.leaveMask||action.beamDir);
    const hand=m.doc.notes.at(-1).hand;
    const peak=t.evalPoseAt(action.ms-4*dt)[hand],stable=t.evalPoseAt(action.ms-16*dt)[hand];
    assert.ok(peak.airStrike&&peak.irMask&&!peak.contact);
    assert.ok(peak.palmHeightCm-stable.palmHeightCm>4);
    checkTail(m,t,action.ms);
  }
});

test('all modes cover a later judgment and hold raw idle beyond the solver clock',async()=>{
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 192 4-5'});
  const end=m.doc.chart.durationMs+253.1;
  m.pc.judgments.unshift({...m.pc.judgments[0],ms:end});
  const last=m.timeline.tracks.L.x.length-1;
  for(const mode of ['hybrid','annotations_only','solver_only']){
    const t=synth(m,mode);
    checkTail(m,t,end);
    if(mode==='annotations_only')continue;
    for(const h of ['L','R']){
      const idle=t.sample(h,last*dt);
      assert.deepEqual(t.sample(h,(t.count-1)*dt),idle);
      assert.deepEqual(t.sample(h,t.count*dt,t.count),idle);
    }
  }
});

const downIds=hand=>hand.fingers.filter(onDeck).map(f=>f.id);
const opening='bpm 0 190\nbeat 0 4/4\ntap 576 0-15\n  airhold -> 672\ntap 672 0-15\n  air down\nhold 672..720 0-15\ntap 768 3-4';
async function justYouOpening(){
  const m=await prefill({chartText:opening}),[up,air,tap,down,hold]=m.doc.notes;
  joined(up,'R');joined(hold,'R');label(tap,'L');
  Object.assign(tap,{verified:false,source:'solver_prefill'});
  for(const n of [air,down])Object.assign(n,{hand:'R',fingers:['R3'],slideRelays:[],verified:true,source:'human_edited'});
  return m;
}

test('AIR-HOLD into DOWN crosses IR then lands on the stacked Hold at its exact frame',async()=>{
  const models=[await justYouOpening()];
  const file=new URL('../output/labels/1014-3.label.json',import.meta.url);
  if(existsSync(file)){
    const doc=JSON.parse(readFileSync(file,'utf8'));
    models.push({...await prefill({chartText:doc.chartText}),doc});
  }
  for(const m of models){
    const [,air,tap,down,hold]=m.doc.notes,k=atFrame(down.ms);
    assert.equal(k,265);assert.equal(atFrame(air.endMs),k);
    for(const mode of ['hybrid','annotations_only']){
      const t=synth(m,mode),j=createJudgment(m.pc,t,m.doc);
      assert.deepEqual(j.events.slice(0,7).map(e=>e.tier),Array(7).fill(0));
      assert.equal(j.events[2].variant,'action');
      assert.equal(j.events[6].dropMs,0);
      const wave=j.events.find(e=>e.noteId===down.noteId);
      assert.ok(wave.q<k&&wave.q>=k-9&&wave.leaveMask);
      assert.equal(wave.q,j.events[2].q);
      assert.ok(t.evalPoseAt((wave.q-1)*dt).R.irMask);
      assert.equal(j.events.find(e=>e.noteId===hold.noteId).q,k);
      assert.equal(t.evalPoseAt((k-1)*dt).R.contact,false);
      for(let f=k;f<=atFrame(hold.endMs);f++)
        assert.deepEqual(downIds(t.evalPoseAt(f*dt).R),['R2','R3']);
      checkSpeed(t,'R',atFrame(air.ms),atFrame(hold.endMs));
    }
    assert.deepEqual(issues(m).filter(i=>i.ms<=hold.endMs&&i.severity==='error'),[]);
    joined(tap,'R'); // in-memory edit of the previously hidden Tap
    const t=synth(m);
    assert.deepEqual(downIds(t.evalPoseAt(down.ms).L),[]);
    assert.deepEqual(createJudgment(m.pc,t,m.doc).events.slice(0,7).map(e=>e.hand),['R',null,null,'R',null,'R','R']);
  }
});

test('terminal DOWN uses the actual curtain transition, with impossible motion checked independently',async()=>{
  const m=await justYouOpening(),t=synth(m,'annotations_only'),k=atFrame(m.doc.notes[3].ms);
  for(const early of [true,false]){
    const fake={mode:t.mode,count:t.count,evalPoseAt(ms){
      const p=t.evalPoseAt(ms),f=atFrame(ms);
      if(early&&f>=k-17&&f<k-10)Object.assign(p.R,{irMask:0,palmHeightCm:1});
      if(!early&&f>=k-10&&f<k-5)Object.assign(p.R,{irMask:1,palmHeightCm:IR.peak});
      return p;
    }};
    const action=createJudgment(m.pc,fake,m.doc).events[2];
    // A past gap no longer invalidates an observed ACTION. The pose still
    // contains a detectable warp even when the curtain cannot identify it.
    assert.equal(action.tier,0);
    assert.ok(action.enterMask||action.leaveMask);
    const f=early?k-17:k-5;
    assert.ok(warped(readSensors(fake.evalPoseAt((f-1)*dt)).R,readSensors(fake.evalPoseAt(f*dt)).R));
  }
});

test('Solstånd 710-3 combo 244: untouched L AIR-HOLD lands on L Flick, with R Tap and AIR-HOLD',async()=>{
  const m=await prefill((await loadCatalog('710-3')).input),a=m.doc.notes;
  const air=a[223],before=structuredClone(air),k=atFrame(air.endMs);
  assert.equal(air.hand,'L');assert.equal(air.kind,'airhold');
  assert.equal(air.endMs,a[224].ms);assert.equal(a[224].kind,'flick');
  assert.equal(air.airAction.tailMotion,undefined);
  label(a[224],'L','flick',['L2','L3']);label(a[225],'R','press',['R5']);
  Object.assign(a[226],{hand:'R',fingers:['R3'],verified:true,source:'human_edited'});
  joined(a[79],'L');joined(a[88],'R');joined(a[90],'L');
  for(const [i,f] of ['R4','R2','L2','L4','R4','R2','L2','L4'].entries()){
    if(i!==5)label(a[80+i],f[0],'press',[f]);
  }
  for(const mode of ['hybrid','annotations_only']){
    const t=synth(m,mode),events=createJudgment(m.pc,t,m.doc).events;
    const rows=events.filter(e=>[223,224,225,226].includes(e.noteId));
    assert.deepEqual(rows.map(e=>[e.noteId,e.role,e.hand]),[
      [223,'wave',null],[223,'tick',null],[224,'head','L'],[225,'head','R'],[226,'wave',null],[226,'tick',null]
    ]);
    for(const e of rows){
      assert.equal(e.judgment,'JUSTICE CRITICAL',JSON.stringify(e));
      if(e.sensor==='ir')assert.ok(e.enterMask||e.leaveMask);
      else assert.ok(Math.abs(e.offsetMs)<=dt/2);
    }
    assert.equal(rows[2].q,k);
    const down=Math.ceil(flightTime(deckHeightCm,air.airAction.peakCm,deckHeightCm).fall/dt);
    let z=t.sample('L',(k-down)*dt).zCm;
    assert.equal(z,air.airAction.peakCm);
    for(let f=k-down+1;f<=k;f++){
      const hand=t.evalPoseAt(f*dt).L;
      assert.ok(hand.palmHeightCm<z);z=hand.palmHeightCm;
      assert.equal(hand.contact,f===k);
    }
    checkSpeed(t,'L',k-down,k+5);
    for(const h of ['L','R']){
      const xs=[];
      for(let f=atFrame(17200);f<=atFrame(17650);f++)xs.push(t.evalPoseAt(f*dt)[h].wrist.x);
      assert.ok(Math.max(...xs)-Math.min(...xs)<.1,mode+' '+h+' wrist');
    }
  }
  assert.deepEqual(air,before);
});

async function tailFixture(ground=''){
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 192 6-8\n  airhold -> 576\n'+ground+'\ntap 768 12-14'});
  const [up,air,other]=m.doc.notes;
  joined(up,'L');Object.assign(air,{hand:'L',fingers:['L3'],verified:true,source:'human_edited',slideRelays:[]});
  if(ground)joined(other,'L');
  return m;
}
test('AIR-HOLD auto follows only same-hand Tap, Hold or Slide heads within 20 ms and respects hold',async()=>{
  for(const ground of ['tap 576 2-5','hold 576..672 2-5','slide 576 2-5 -> 672 4-7','tap 572 2-5','tap 580 2-5']){
    const m=await tailFixture(ground),[,air,pad]=m.doc.notes;
    for(const mode of ['hybrid','annotations_only']){
      const t=synth(m,mode),events=createJudgment(m.pc,t,m.doc).events;
      assert.equal(events.find(e=>e.noteId===pad.noteId).q,atFrame(air.endMs),ground);
      assert.ok(t.evalPoseAt(air.endMs).L.contact);
      assert.deepEqual(events.filter(e=>[air.noteId,pad.noteId].includes(e.noteId)&&(e.tier||e.dropMs)),[]);
    }
    air.airAction.tailMotion='hold';
    assert.equal(synth(m).sample('L',air.endMs).zCm,IR.peak);
    air.airAction.tailMotion='auto';joined(pad,'R');
    assert.equal(synth(m).sample('L',air.endMs).zCm,IR.peak);
  }
  const m=await tailFixture('tap 581 2-5');
  assert.equal(synth(m).sample('L',m.doc.notes[1].endMs).zCm,IR.peak);
});

test('free AIR-HOLD tail and legacy lower descend at the end only, without masking actual dropouts',async()=>{
  const m=await tailFixture(),air=m.doc.notes[1],k=atFrame(air.endMs);
  assert.equal(synth(m).sample('L',air.endMs).zCm,IR.peak);
  for(const action of [{motion:'hold',tailMotion:'lower'},{motion:'lower'}]){
    air.airAction={...air.solverBaseline.airAction,...action};
    for(const mode of ['hybrid','annotations_only']){
      const t=synth(m,mode),rows=createJudgment(m.pc,t,m.doc).events.filter(e=>e.noteId===air.noteId);
      assert.ok(rows[0].q>atFrame(air.ms));
      assert.equal(t.sample('L',air.ms+200).zCm,IR.peak);
      assert.equal(t.sample('L',air.endMs-200).zCm,IR.peak);
      assert.ok(Math.abs(t.sample('L',air.endMs).zCm-deckHeightCm)<1e-5);
      assert.equal(t.evalPoseAt(air.endMs).L.contact,false,'no phantom key press');
      assert.deepEqual(rows.filter(e=>e.tier||e.dropMs),[]);
      assert.equal(rows.at(-1).variant,'action');
      for(const fault of ['dropout','hover','jump','no-transition']){
        const fake={mode,count:t.count,evalPoseAt(ms){
          const p=t.evalPoseAt(ms),f=atFrame(ms);
          if(fault==='dropout'&&f>=k-19&&f<k-12)Object.assign(p.L,{palmHeightCm:1,irMask:0});
          if(fault==='hover'&&f===k)p.L.palmHeightCm=1.1;
          if(fault==='jump'&&f>=k-10&&f<k-5)Object.assign(p.L,{palmHeightCm:IR.peak,irMask:1});
          if(fault==='no-transition'&&Math.abs(f-k)<35)p.L.irMask=0;
          return p;
        }};
        const tail=createJudgment(m.pc,fake,m.doc).events.findLast(e=>e.noteId===air.noteId);
        // Only the absence of a transition across the whole ACTION window
        // loses the tick. Deck height alone cannot disprove an IR crossing.
        assert.equal(tail.judgment,fault==='no-transition'?'MISS':'JUSTICE CRITICAL',fault);
      }
    }
  }
});

test('AIR-HOLD descent follows the final relay hand and only the grounded side of BOTH',async()=>{
  const m=await tailFixture('tap 576 10-13'),[,air,pad]=m.doc.notes;
  joined(pad,'R');
  assert.ok(splitRelay(air,(air.ms+air.endMs)/2));
  for(const hand of ['R','BOTH']){
    if(hand==='BOTH')Object.assign(air,{hand,fingers:['L3','R3'],slideRelays:[]});
    validateLabelDocument(m.doc,m.parsed);
    for(const mode of ['hybrid','annotations_only']){
      const t=synth(m,mode),pose=t.evalPoseAt(air.endMs);
      const events=createJudgment(m.pc,t,m.doc).events;
      assert.deepEqual(events.filter(e=>[air.noteId,pad.noteId].includes(e.noteId)&&(e.tier||e.dropMs)),[]);
      assert.ok(pose.R.contact&&!pose.L.contact);
      assert.equal(!!pose.L.irMask,hand==='BOTH');
    }
  }
});

test('AIR-HOLD optional tail survives label and JSONL round trips, brush omits it on other types',async()=>{
  const m=await tailFixture(),base=structuredClone(m.doc),[tap,air]=m.doc.notes;
  validateLabelDocument(m.doc,m.parsed);
  for(const value of [null,'auto','lower','hold']){
    air.airAction.tailMotion=value;
    validateLabelDocument(m.doc,m.parsed);
    const text=exportJSONL(m.doc,synth(m),{verifiedOnly:true});
    assert.equal(importJSONL(text,base).notes[1].airAction.tailMotion,value);
  }
  const preset=copyPreset(air);
  const stroke=presetStroke(m,{snapshot:()=>({}),mark(){},commit(){}},preset);
  stroke.touch(0);stroke.finish();
  assert.equal(tap.airAction.tailMotion,undefined);assert.equal(air.airAction.tailMotion,'hold');
  validateLabelDocument(m.doc,m.parsed);
  tap.airAction.tailMotion='lower';
  assert.throws(()=>validateLabelDocument(m.doc,m.parsed),/尾动作/);
  delete tap.airAction.tailMotion;air.airAction.tailMotion='raise';
  assert.throws(()=>validateLabelDocument(m.doc,m.parsed),/尾动作/);
});

for(const mode of ['stage3d','single'])test(mode+' pink tail selects the parent at endMs, Alt-click overrides and restores auto',async t=>{
  const m=await tailFixture('tap 576 6-8'),[,air,pad]=m.doc.notes;
  const {s,el,labels}=mountMulti(t,m),changes=[];
  s.now=air.endMs;s.selected.clear();
  const view=chartCanvas(el,s,{pause(){},select:ids=>{s.selected=new Set(ids)},edit(fn,auto,ids){
    changes.push(ids);for(const i of ids)fn(s.doc.notes[i]);
  }});
  view.setMode(mode);view.draw();
  assert.ok(labels.includes('L↓'));
  const g=createStage3DGeometry(el.clientWidth,el.clientHeight);
  const point=mode==='stage3d'?g.projectLane(7.5,DEPTH_ORIGIN,AIR_HOLD_Y):
    {x:49+7.5*(el.clientWidth-68)/16,y:el.clientHeight*.82};
  if(mode==='stage3d'){
    const scene=stageScene(g,s.now,500,m.activeNotes,m.doc.notes);
    assert.equal(hitTest3D(scene,point.x,point.y).n,air);
    assert.equal(hitTest3D(scene,point.x,point.y-4).tail,true);
    assert.equal(stageScene(g,air.ms,500,m.activeNotes,m.doc.notes).tails.length,0);
  }
  function click(p,altKey=false){
    el.onpointerdown({button:0,offsetX:p.x,offsetY:p.y,altKey});el.onpointerup();view.draw();
  }
  click(point);assert.deepEqual([...s.selected],[air.eventIndex]);assert.deepEqual(changes,[]);
  click(point,true);assert.equal(air.airAction.tailMotion,'hold');
  click(point,true);assert.equal(air.airAction.tailMotion,undefined);
  assert.deepEqual(changes,[[1],[1]]);
  click(mode==='stage3d'?g.projectLane(7.5,DEPTH_ORIGIN):{x:point.x,y:point.y+5});
  assert.deepEqual([...s.selected],[pad.eventIndex]);
  assert.equal(m.doc.notes.length,4);
});

test('a mirrored AIR landing travels to a different lane before the final tick',async()=>{
  const m=await prefill({chartText:'bpm 0 180\nbeat 0 4/4\ntap 384 10-13\n  airhold -> 576\ntap 576 2-5\n  air down\nhold 576..672 2-5'});
  for(const n of m.doc.notes){
    if(n.kind.startsWith('air'))Object.assign(n,{hand:'L',fingers:['L3'],verified:true,slideRelays:[]});
    else joined(n,'L');
  }
  const t=synth(m),j=createJudgment(m.pc,t,m.doc);
  assert.deepEqual(j.events.filter(e=>e.tier||e.dropMs),[]);
  checkSpeed(t,'L',atFrame(m.doc.notes[0].ms),atFrame(m.doc.notes[4].endMs));
});

const stackedAirChart='bpm 0 180\nbeat 0 4/4\nhold 96..384 0-15\n  air up\nflick 384 0-15\n  air up\ntap 672 4-5';
test('Inspector switches stacked AIR and syncs the other ground family in one undo',async t=>{
  const {s,api,notes,history,undo}=await linkedEditor(stackedAirChart);
  const [hold,first,flick,second]=notes;
  setHand(hold,'L');syncFirst(hold);setHand(first,'L');
  setHand(flick,'R');setHand(second,'R');
  const before=structuredClone(notes),nodes=[];
  globalThis.document={createElement(){
    const el={append(){},add(){},classList:{add(){},toggle(){}}};
    nodes.push(el);return el;
  }};
  globalThis.Option=class {};
  t.after(()=>{delete globalThis.document;delete globalThis.Option});
  api.select=ids=>{s.selected=new Set(ids)};
  api.select([1]);
  inspector({replaceChildren(){},append(){}},s,api)();
  assert.ok(nodes.some(b=>b.textContent==='重叠键'));
  const keys=nodes.filter(b=>b.textContent?.startsWith('#'));
  assert.deepEqual(keys.map(b=>b.textContent.split(' · ')[0]),['#1 AIR','#3 AIR']);
  const sync=nodes.find(b=>b.textContent==='同步重叠键手别');
  assert.equal(sync.disabled,false);
  sync.onclick();
  assert.deepEqual(history.map(a=>a.ids),[[3,2]]);
  assert.ok(notes.slice(0,4).every(n=>n.hand==='L'));
  assert.deepEqual(second.airAction,before[3].airAction);
  validateLabelDocument(s.doc,s.parsed);
  undo();assert.deepEqual(notes,before);
  keys[1].onclick();assert.deepEqual([...s.selected],[3]);
});

test('AIR and AIR-HOLD share a switcher by exact time and span or target, separate from ground motion',async()=>{
  const {notes,api,history}=await linkedEditor(),[tap,air,down,hold]=notes;
  assert.deepEqual(notes.filter(n=>sameStack(air,n)),[air,down,hold]);
  assert.deepEqual(groundStacks(notes),[[tap,notes[4]]]);
  assert.ok(sameStack(air,{...hold,l:2,r:5}));
  assert.ok(!sameStack(air,{...hold,l:2,r:5,airAction:{targetX:9}}));
  assert.ok(!sameStack(air,{...hold,ms:air.ms+.01}));
  setHand(hold,'R');
  syncStackHand(api,hold,notes);
  assert.deepEqual(history.map(a=>a.ids),[[1,2,0]]);
  assert.ok([tap,air,down,hold].every(n=>n.hand==='R'));
  assert.equal(notes[4].hand,'L');
});

test('multi overview keeps a compact AIR stack clickable above a ground head with hit padding',()=>{
  const air={x:10,r:30,top:11.5,bottom:16.5},ground={...air,top:17.5,bottom:22.5};
  assert.equal(hitTestMulti([air,ground],[],null,20,14),air);
  assert.equal(hitTestMulti([ground,air],[],null,20,20),ground);
});

for(const mode of ['stage3d','single','multi'])test(mode+' stacked AIR badges select directly and the center cycles without hitting the flick',async t=>{
  const m=await prefill({chartText:stackedAirChart}),{s,el}=mountMulti(t,m);
  s.now=s.doc.notes[1].ms;s.selected.clear();
  const labels=[];
  el.getContext().fillText=(text,x,y)=>{if(String(text).endsWith('挥'))labels.push({x,y})};
  const view=chartCanvas(el,s,{pause(){},seek(){},select:ids=>{s.selected=new Set(ids)}});
  view.setMode(mode);labels.length=0;view.draw();
  assert.equal(labels.length,2);
  const [a,b]=labels;
  assert.ok(a.x<b.x);
  const center=mode==='stage3d'?createStage3DGeometry(el.clientWidth,el.clientHeight).projectLane(8,DEPTH_ORIGIN,AIR_HEIGHT_Z):
    {x:(a.x+b.x)/2,y:a.y};
  for(const [p,id] of [[b,3],[a,1],[center,3],[center,1],[center,3]]){
    el.onpointerdown({button:0,offsetX:p.x,offsetY:p.y});el.onpointerup();
    assert.deepEqual([...s.selected],[id]);
    view.draw();
  }
});

test('the hand inspector switches stacked Tap/Hold siblings without selecting the attached AIR',async t=>{
  const m=await justYouOpening(),{s}=mountMulti(t,m);
  const nodes=[];
  document.createElement=tag=>{
    const el={tag,append(){},classList:{add(){},toggle(){}}};
    nodes.push(el);return el;
  };
  s.selected=new Set([4]);
  const history=[],original=structuredClone(s.doc.notes);
  inspector({replaceChildren(){},append(){}},s,{select:ids=>{s.selected=new Set(ids)},edit(fn,auto,ids){
    history.push(ids.map(i=>structuredClone(s.doc.notes[i])));
    for(const i of ids){
      const n=s.doc.notes[i];fn(n);syncFirst(n);
      if(auto)Object.assign(n,{verified:true,source:'human_edited'});
    }
  }})();
  const buttons=nodes.filter(el=>el.tag==='button'&&el.textContent.startsWith('#'));
  assert.deepEqual(buttons.map(b=>b.textContent),['#2 TAP · L2','#4 HOLD · R2 R3']);
  nodes.find(el=>el.textContent==='同步重叠键手别').onclick();
  assert.deepEqual([...s.selected],[4]);
  assert.deepEqual(history,[[original[2]]]);
  assert.deepEqual(s.doc.notes[2].fingers,['R2']);
  assert.equal(s.doc.notes[2].hand,'R');assert.equal(s.doc.notes[2].subPrimitive,'press');
  assert.deepEqual(s.doc.notes[3],original[3]);assert.deepEqual(s.doc.notes[4],original[4]);
  validateLabelDocument(s.doc,m.parsed);
  for(const n of history.pop())s.doc.notes[n.eventIndex]=n;
  assert.deepEqual(s.doc.notes,original);
  buttons[0].onclick();assert.deepEqual([...s.selected],[2]);
});

test('stack sync batches only coincident ground siblings and preserves later handoffs',async()=>{
  const m=await justYouOpening(),[,air,tap,down,hold]=m.doc.notes;
  assert.ok(splitRelay(hold,(hold.ms+hold.endMs)/2));
  const last=structuredClone(hold.slideRelays[1]);
  const extra={...hold,eventIndex:6,slideRelays:[]};
  const notes=[...m.doc.notes,extra,{...extra,l:1,eventIndex:7},{...extra,ms:extra.ms+.01,eventIndex:8}];
  const calls=[];
  syncStackHand({edit(fn,auto,ids){
    calls.push(ids);assert.ok(auto);
    for(const i of ids){fn(notes[i]);syncFirst(notes[i])}
  }},tap,notes);
  assert.deepEqual(calls,[[4,6]]);
  assert.deepEqual(hold.fingers,['L2','L3']);assert.equal(hold.slideRelays[0].hand,'L');
  assert.deepEqual(hold.slideRelays[1],last);
  assert.deepEqual([air.hand,down.hand,notes[7].hand,notes[8].hand],['R','R','R','R']);
  validateLabelDocument(m.doc,m.parsed);
});

test('inspector tail buttons edit only AIR-HOLDs in a mixed selection and clear legacy lower',async t=>{
  const m=await tailFixture(),{s}=mountMulti(t,m),[tap,air]=s.doc.notes;
  const before=structuredClone(tap),nodes=[],calls=[];
  air.airAction.motion='lower';
  s.selected=new Set([tap.eventIndex,air.eventIndex]);
  document.createElement=tag=>{
    const el={tag,append(){},add(){},classList:{add(){},toggle(){}}};
    nodes.push(el);return el;
  };
  globalThis.Option=class {};
  t.after(()=>{delete globalThis.Option});
  inspector({replaceChildren(){},append(){}},s,{edit(fn,auto,ids){
    assert.ok(auto);calls.push(ids);
    for(const i of ids)fn(s.doc.notes[i]);
  }})();
  for(const [text,value] of [['保持','hold'],['下落 ↓','lower'],['自动',undefined]]){
    nodes.find(el=>el.tag==='button'&&el.textContent===text).onclick();
    assert.equal(air.airAction.tailMotion,value);assert.equal(air.airAction.motion,'hold');
    assert.deepEqual(tap,before);
    validateLabelDocument(s.doc,m.parsed);
  }
  assert.deepEqual(calls,[[1],[1],[1]]);
});

for(const mode of ['stage3d','single','multi'])test(mode+' stacked ground heads have direct badge hits, cycling, hand edits and isolated brush targets',async t=>{
  const m=await justYouOpening(),{s,el,controls,commits}=mountMulti(t,m);
  const [,air,tap,down,hold]=m.doc.notes;
  s.now=tap.ms;s.selected.clear();
  const texts=[],ctx=el.getContext();
  ctx.fillText=(text,x,y)=>texts.push({text,x,y});
  const api={pause(){},seek(){},select:ids=>{s.selected=new Set(ids)},mark:n=>{n.verified=true},
    edit:fn=>{for(const i of s.selected)fn(s.doc.notes[i])},
    snapshot:ids=>({ids,notes:ids.map(i=>structuredClone(s.doc.notes[i]))}),commit:v=>commits.push(v)};
  const view=chartCanvas(el,s,api);view.setMode(mode);view.draw();
  const point=mode==='stage3d'?createStage3DGeometry(el.clientWidth,el.clientHeight).projectLane(8,DEPTH_ORIGIN):
    mode==='multi'?computeLayout(buildColumns(s.pc,4,s.doc.chart.durationMs),viewport,fit).msToPoint(s.now,8):
      {x:49+(el.clientWidth-68)/2,y:el.clientHeight*.82};
  const click=({x,y},ctrlKey=false)=>{
    const e={button:0,offsetX:x,offsetY:y,ctrlKey};
    el.onpointerdown(e);el.onpointerup({...e,type:'pointerup'});
  };
  const left=texts.find(a=>a.text.endsWith('L2')),right=texts.find(a=>a.text.endsWith('R并')&&Math.abs(a.y-left?.y)<1);
  assert.ok(left&&right&&left.x<right.x,JSON.stringify(texts));
  click(right);assert.deepEqual([...s.selected],[hold.eventIndex]);
  click(left);assert.deepEqual([...s.selected],[tap.eventIndex]);
  command(s,api,'w');assert.equal(tap.hand,'R');assert.deepEqual(tap.fingers,['R2']);
  assert.deepEqual(hold.fingers,['R2','R3']);
  if(mode==='stage3d')controls['#stageMarks'].onchange({target:{checked:false}});
  for(const n of [hold,tap,hold]){click(point);assert.deepEqual([...s.selected],[n.eventIndex])}
  if(mode==='stage3d')controls['#stageMarks'].onchange({target:{checked:true}});
  s.brush=copyPreset(hold);click(left,true);
  assert.deepEqual(commits.map(c=>c.ids),[[tap.eventIndex]]);
  assert.equal(tap.subPrimitive,'join');assert.equal(air.subPrimitive,'air_hold');assert.equal(down.subPrimitive,'air_wave');
});

function criticalContacts(m,t,notes){
  const events=createJudgment(m.pc,t,m.doc).events;
  for(const n of notes){
    const rows=events.filter(e=>e.noteId===n.noteId);
    assert.ok(rows.length);
    for(const e of rows){
      assert.equal(e.tier,0,JSON.stringify(e));
      assert.equal(e.hand,n.hand);
      if(e.role==='tick')assert.equal(e.dropMs,0,JSON.stringify(e));
      else assert.ok(Math.abs(e.offsetMs)<=dt/2+.001,JSON.stringify(e));
    }
  }
}
function checkGrip(m,t,bar,ids,inner){
  const from=atFrame(bar.ms),to=atFrame(bar.endMs),h=bar.hand;
  for(let k=from;k<=to;k++){
    const hand=t.evalPoseAt(k*dt)[h],down=hand.fingers.filter(onDeck);
    const hit=inner&&k>=atFrame(inner.ms)&&k<=Math.max(atFrame(inner.endMs),atFrame(inner.ms)+1);
    const expected=hit?[...ids,...inner.fingers].sort():ids;
    assert.deepEqual(downIds(hand),expected,h+' frame '+k);
    for(const f of down){
      const n=ids.includes(f.id)?bar:inner;
      const [l,r]=spanAt(m.activeNotes[n.eventIndex],k*dt);
      assert.equal(f.noteId,n.noteId);
      assert.ok(f.tip.x>=l&&f.tip.x<r,f.id+' off note '+n.noteId+' frame '+k);
      if(n===bar)assert.ok(f.holding);
    }
  }
  checkSpeed(t,h,from,to);
}

test('alternating independent fingers share a steady wrist across groups and prefilled taps',async()=>{
  const m=await prefill({chartText:`bpm 0 272
beat 0 4/4
tap 96 8-11
tap 144 4-7
tap 192 12-15
tap 216 8-11
tap 240 4-7
tap 264 0-3
tap 288 12-15
tap 312 8-11
tap 336 4-7
tap 360 0-3
tap 384 8-15
tap 480 4-11`});
  const notes=m.doc.notes,run=notes.slice(2,10);
  joined(notes[0],'R');joined(notes[1],'L');joined(notes[10],'R');
  for(const [i,n] of run.entries()){
    const id=['R4','R2','L2','L4'][i%4];
    label(n,id[0],'press',[id]);
    n.gestureGroupId=i<4?'old-sweep':'other-sweep';
  }
  label(notes[11],'L');
  for(const n of [run[5],notes[11]])Object.assign(n,{verified:false,source:'solver_prefill',gestureGroupId:null});
  for(const mode of ['hybrid','annotations_only']){
    const t=synth(m,mode);
    criticalContacts(m,t,notes);
    for(const h of ['L','R']){
      const xs=[];
      for(let k=atFrame(run[0].ms)-1;k<=atFrame(notes[10].ms);k++)xs.push(t.evalPoseAt(k*dt)[h].wrist.x);
      assert.ok(Math.max(...xs)-Math.min(...xs)<.3,h+' wrist oscillation');
      checkSpeed(t,h,atFrame(notes[0].ms),atFrame(notes[11].ms));
    }
    for(const n of run){
      const hand=t.evalPoseAt(n.ms)[n.hand],i=+n.fingers[0][1]-1;
      assert.deepEqual(downIds(hand),n.fingers);
      const x=hand.fingers[i].tip.x,root=hand.wrist.x+(n.hand==='L'?-1:1)*U_ROOT[i];
      assert.ok(x>=n.l+.119&&x<=n.r+1-.119);
      assert.ok(Math.abs(x-root)<=ABD_CAP[i]+1e-5);
    }
    assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t).filter(i=>i.severity!=='info'),[]);
    m.doc.wristAnchors.L.push(anchor(run[2].ms,4.25));
    t.updateAnchors();
    assert.equal(t.evalPoseAt(run[2].ms).L.wrist.x,4.25);
    m.doc.wristAnchors.L.pop();
  }
});

test('a 450 ms press gap keeps the authored contact and fades out before a raw stroke',async()=>{
  for(const tick of [240,241]){
    const m=await prefill({chartText:'bpm 0 200\nbeat 0 4/4\ntap 96 12-15\ntap '+tick+' 8-11\ntap 272 6-9'});
    const [a,b,c]=m.doc.notes;
    label(a,'R','press',['R4']);a.contactX=13;
    label(b,'R');label(c,'R','sweep',['R2','R3']);
    for(const n of [b,c])Object.assign(n,{verified:false,source:'solver_prefill'});
    const t=synth(m);
    assert.ok(Math.abs(t.evalPoseAt(a.ms).R.fingers[3].tip.x-a.contactX)<1e-5);
    assert.equal(t.masks.R[atFrame(c.ms)],0);
    if(tick===240){
      assert.equal(b.ms-a.ms,450);
      assert.ok(Math.abs(t.sample('R',a.ms).x-t.sample('R',b.ms).x)<.01);
      assert.equal(t.masks.R[atFrame(b.ms)],1);
    }else assert.equal(t.masks.R[atFrame(b.ms)],0);
  }
});

for(const [keys,digits] of [
  [[0,2,4,6,8,10,12],[2,3,4,2,3,4,5]],
  [[0,3,6,9,12],[2,3,4,2,3]]
])test('wide independent stairs travel monotonically within finger reach, step '+keys[1],async()=>{
  const m=await prefill({chartText:'bpm 0 200\nbeat 0 4/4\n'+
    keys.map((l,i)=>'tap '+(96+24*i)+' '+l+'-'+(l+3)).join('\n')});
  const notes=m.doc.notes;
  notes.forEach((n,i)=>label(n,'R','press',['R'+digits[i]]));
  const t=synth(m),from=atFrame(notes[0].ms),to=atFrame(notes.at(-1).ms);
  criticalContacts(m,t,notes);
  checkSpeed(t,'R',from,to);
  const xs=t.tracks.R.x.slice(from,to+1);
  assert.ok(xs.every((x,i)=>!i||x>=xs[i-1]-1e-5));
  // The first and last keys require exactly the gap between their nearest reachable edges.
  const last=digits.at(-1)-1;
  const distance=(12+.12-U_ROOT[last]-ABD_CAP[last])-(4-.12-U_ROOT[1]+ABD_CAP[1]);
  assert.ok(Math.abs(xs.at(-1)-xs[0]-distance)<.01);
  assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t).filter(i=>i.severity!=='info'),[]);
});

test('Solstånd fresh hybrid prefill holds through the last sample, preserving the raw solver comparison',async()=>{
  const m=await prefill((await loadCatalog('710-3')).input),n=m.doc.notes[38];
  assert.ok(!n.verified&&n.subPrimitive==='join'&&n.hand==='R');
  const raw=synth(m,'solver_only'),end=atFrame(n.endMs);
  assert.deepEqual([end-2,end-1,end].map(k=>downIds(raw.evalPoseAt(k*dt).R)),[['R4'],[],[]]);
  const last=createJudgment(m.pc,raw,m.doc).events[42];
  // Two empty nearest samples still leave the last real pad inside 50 ms.
  assert.equal(last.noteId,n.noteId);assert.equal(last.tier,0);
  assert.equal(last.q,end-2);assert.ok(last.dtMs<0&&last.dtMs>=-50);
  for(const mode of ['hybrid','annotations_only']){
    const t=synth(m,mode),j=createJudgment(m.pc,t,m.doc);
    assert.equal(j.at(j.events[41].ms).score,23155);
    assert.equal(j.at(j.events[50].ms).score,28116);
    assert.equal(j.at(j.events[69].ms).score,38591);
    assert.deepEqual(j.events.slice(0,78).filter(e=>e.tier||e.dropMs),[]);
    if(mode==='hybrid')assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t).filter(i=>i.ms<=j.events[77].ms),[]);
    criticalContacts(m,t,[n]);
    checkGrip(m,t,n,['R2','R3']);
    assert.deepEqual(downIds(t.evalPoseAt((end+1)*dt).R),[]);
  }
});

// Reproduce the saved gestures without depending on a local output directory.
async function solstandRelay(){
  const m=await prefill((await loadCatalog('710-3')).input),a=m.doc.notes;
  joined(a[293],'L');joined(a[294],'L');joined(a[295],'R');
  for(const ms of [49821.23607279838,50316.25515526454])splitRelay(a[294],ms);
  for(const i of [297,299])label(a[i],'L','sweep',['L2','L3']);
  for(const [i,h] of [[298,'L'],[302,'R'],[306,'R']])
    Object.assign(a[i],{hand:h,fingers:[h+'3'],verified:true,source:'human_edited'});
  Object.assign(a[303],{verified:true,source:'human_edited'});
  for(const [i,h] of [[305,'L'],[307,'R']]){
    joined(a[i],h);a[i].subPrimitive='beat';a[i].fingers.push(h+'4');
  }
  return m;
}

test('Solstånd 710-3 relay sweeps and both flick landings stay critical with saved and snapped cuts',async()=>{
  const m=await solstandRelay(),a=m.doc.notes,bar=a[294];
  const candidates=relayCandidates(bar,a),choices=takeoverNotes(bar,candidates);
  assert.deepEqual(choices.map(c=>[c.note.noteId,c.hand]),[[301,'R'],[303,'L']]);
  const pc={...m.pc,judgments:m.pc.judgments.filter(e=>e.ms>=bar.ms&&e.ms<bar.endMs)};
  for(const timing of ['saved','snapped','early jump']){
    if(timing==='snapped')for(const c of choices)assert.ok(takeOver(bar,candidates,c));
    if(timing==='early jump'){
      moveRelay(bar,1,49800);
      bar.slideRelays[1].handoffMode='jump_relay';
    }
    assert.equal(bar.slideRelays.length,3);assert.ok(validRelays(bar));
    if(timing==='snapped')assert.deepEqual(bar.slideRelays.slice(1).map(s=>s.startMs),[a[297].ms,a[303].ms]);
    const before=structuredClone(bar);
    for(const mode of ['hybrid','annotations_only']){
      const t=synth(m,mode),j=createJudgment(pc,t,m.doc);
      const ticks=j.events.filter(e=>e.noteId===294&&e.role==='tick');
      assert.deepEqual(ticks.map(e=>[Math.round(e.ms),e.hand,e.dropMs]),[
        [49632,'L',0],[49853,'R',0],[50074,'R',0],[50294,'L',0],[50515,'L',0]
      ]);
      assert.deepEqual(j.events.filter(e=>e.tier!==0),[]);
      for(const [i,h] of [[297,'L'],[299,'L'],[300,'L'],[301,'R'],[302,'R'],[303,'L'],[305,'L'],[307,'R']]){
        const n=a[i],e=j.events.find(e=>e.noteId===i);
        assert.equal(e.judgment,'JUSTICE CRITICAL');
        if(n.kind==='air'){assert.equal(e.hand,null);assert.ok(e.enterMask||e.leaveMask);continue}
        // The other hand's outgoing sweep can hit the same key first.
        const contact=t.evalPoseAt(e.q*dt);
        assert.ok(['L','R'].some(side=>contact[side].fingers.some(f=>onDeck(f)&&f.tip.x>=n.l&&f.tip.x<n.r+1)));
        const pose=t.evalPoseAt(n.ms)[h];
        assert.ok(pose.fingers.some(f=>onDeck(f)&&f.tip.x>=n.l&&f.tip.x<n.r+1),'missing pad #'+i);
        if(n.kind==='flick')assert.ok(pose.swipe);
      }
      for(const h of ['L','R'])checkSpeed(t,h,atFrame(bar.ms),atFrame(bar.endMs)-4);
      assert.deepEqual(bar,before);
    }
  }
});

test('Solstånd 710-3 at 78.088s lands both AIR-HOLDs, swipes on deck, then raises both hands',async()=>{
  const m=await prefill((await loadCatalog('710-3')).input);
  const note=id=>m.doc.notes.find(n=>n.noteId===id);
  // Reproduce the saved hand assignments without depending on a local label file.
  for(const [id,h] of [[639,'L'],[643,'R'],[645,'R'],[649,'R']])
    Object.assign(note(id),{hand:h,fingers:[h+'3'],verified:id!==649,source:'human_edited'});
  for(const id of [639,645])note(id).airAction.tailMotion='lower';
  for(const id of [646,648])Object.assign(note(id),{verified:true,source:'human_edited'});
  const k=atFrame(note(646).ms);
  assert.equal(k,9371);
  for(const mode of ['hybrid','annotations_only']){
    const t=synth(m,mode),j=createJudgment(m.pc,t,m.doc);
    const hits=j.events.filter(e=>atFrame(e.ms)===k);
    assert.deepEqual(hits.map(e=>e.noteId),[639,641,646,647,648,649]);
    assert.deepEqual(hits.map(e=>e.tier),[0,0,0,0,0,0],mode);
    assert.deepEqual(hits.slice(0,2).map(e=>e.variant),['action','action']);
    assert.equal(hits[0].q,hits[1].q);
    assert.equal(hits[3].q,hits[5].q);
    for(const [h,flick,raise] of [['L',646,647],['R',648,649]]){
      const hand=i=>t.evalPoseAt(i*dt)[h];
      assert.equal(hand(k-1).contact,false);
      assert.equal(hits.find(e=>e.noteId===flick).q,k);
      for(let i=k;i<=k+5;i++)assert.deepEqual(downIds(hand(i)),[h+'2',h+'3']);
      assert.ok((hand(k+5).wrist.x-hand(k).wrist.x)*(h==='L'?-1:1)>=.45);
      assert.equal(hand(k+6).contact,false);
      const wave=hits.find(e=>e.noteId===raise);
      assert.equal(wave.hand,null);
      assert.ok(wave.q>k+5&&hand(wave.q).irMask);
      checkSpeed(t,h,k-10,wave.q+2);
    }
    assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t).filter(i=>
      i.severity!=='info'&&i.ms<=(k+15)*dt&&i.endMs>=(k-10)*dt),[]);
  }
});

test('a palm swipe strikes every same-hand TAP + FLICK or double FLICK before moving laterally',async()=>{
  for(const [h,body] of [
    ['L','flick 192 0-3\ntap 192 4-7'],
    ['R','flick 192 8-11\ntap 192 12-15'],
    ['L','flick 192 0-3\nflick 192 4-7'],
    ['R','flick 192 8-11\nflick 192 12-15']
  ]){
    const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\n'+body});
    for(const n of m.doc.notes)label(n,h,n.kind==='tap'?'press':'flick',n.kind==='tap'?[h+'1']:[h+'2',h+'3']);
    const before=structuredClone(m.doc.notes),k=atFrame(before[0].ms);
    for(const mode of ['hybrid','annotations_only']){
      const t=synth(m,mode),hand=i=>t.evalPoseAt((k+i)*dt)[h];
      const j=createJudgment(m.pc,t,m.doc);
      assert.deepEqual(j.final.counts,[2,0,0,0]);
      assert.equal(hand(0).posture,'wide_palm');
      assert.equal(hand(0).activeSummaryCn,'大巴掌拨');
      const pads=hand(0).fingers.filter(onDeck);
      assert.equal(pads.length,5);
      assert.ok(Math.abs(pads[0].tip.x-pads[4].tip.x)>4);
      for(const e of j.events){
        assert.equal(e.q,k);assert.equal(e.hand,h);
        assert.ok(pads.some(f=>f.noteId===e.noteId&&f.tip.x>=e.l&&f.tip.x<e.r+1));
        if(e.kind==='flick')assert.ok(e.slideQ>k&&e.slideQ<=k+5);
      }
      for(let i=1;i<=5;i++)assert.ok(hand(i).contact&&hand(i).swipe);
      assert.ok((hand(5).wrist.x-hand(0).wrist.x)*(h==='L'?-1:1)>1);
      assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t).filter(i=>i.severity==='error'),[]);
    }
    assert.deepEqual(m.doc.notes,before);
  }
});

test('standalone wide FLICK fans out at the chart boundary and respects an explicit alternative',async()=>{
  for(const range of ['0-5','8-15']){
    const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\nflick 192 '+range});
    const [n]=m.doc.notes,k=atFrame(n.ms);
    for(const mode of ['hybrid','annotations_only']){
      const t=synth(m,mode),a=t.evalPoseAt(n.ms)[n.hand],j=createJudgment(m.pc,t,m.doc);
      assert.equal(a.control,'palm_flick');
      assert.equal(downIds(a).length,5);
      assert.equal(j.final.score,1010000);
      assert.ok(j.events[0].slideQ>k&&j.events[0].slideQ<=k+5);
      checkTail(m,t,n.ms);
    }
    label(n,'L','sweep',['L3']);
    const pose=synth(m).evalPoseAt(n.ms);
    assert.equal(pose.L.control,'sweep');assert.deepEqual(downIds(pose.L),['L3']);
    assert.equal(pose.R.contact,false);
  }
});

test('a four-finger FLICK on the bezel still has room to slide, without adding a thumb',async()=>{
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\nflick 192 12-15'});
  const [n]=m.doc.notes;
  label(n,'R','flick',['R2','R3','R4','R5']);
  for(const mode of ['hybrid','annotations_only']){
    const t=synth(m,mode),hand=t.evalPoseAt(n.ms).R;
    assert.deepEqual(downIds(hand),n.fingers);
    assert.equal(hand.posture,'wide_palm');
    assert.equal(createJudgment(m.pc,t,m.doc).final.score,1010000);
    assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t).filter(i=>i.severity==='error'),[]);
  }
});

test('palm FLICK + AIR + AIR-HOLD keeps the wave, body and terminal action critical',async()=>{
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\nflick 192 0-3\n  air up\ntap 192 4-7\n  airhold -> 768'});
  for(const n of m.doc.notes){
    setHand(n,'L');
    if(n.kind==='tap'||n.kind==='flick')label(n,'L','palm_flick',['L1','L2','L3','L4','L5']);
    else Object.assign(n,{source:'human_edited',verified:true});
  }
  const k=atFrame(m.doc.notes[0].ms);
  for(const mode of ['hybrid','annotations_only']){
    const t=synth(m,mode),j=createJudgment(m.pc,t,m.doc);
    assert.equal(j.final.score,1010000);
    const waves=j.events.filter(e=>e.role==='wave'),body=j.events.filter(e=>e.kind==='airhold'&&e.role==='tick'&&!e.variant);
    assert.equal(waves.length,2);assert.ok(body.length>1);
    for(const e of waves)assert.ok(e.q>k+5&&e.offsetMs>=0&&e.offsetMs<=150);
    for(const e of body)assert.ok(e.q!=null&&e.offsetMs>=-200&&e.offsetMs<=0);
    assert.equal(j.events.at(-1).variant,'action');
    assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t).filter(i=>i.severity!=='info'),[]);
  }
});

test('710-3 at 92.206s rebounds into both second AIR-HOLD segments after the two eight-lane chords',async()=>{
  const m=await prefill((await loadCatalog('710-3')).input);
  const note=id=>m.doc.notes.find(n=>n.noteId===id);
  for(const [id,h] of [[768,'L'],[773,'L'],[774,'R']]){
    setHand(note(id),h);
    Object.assign(note(id),{verified:true,source:'human_edited'});
    if(id!==768)note(id).airAction.tailMotion='lower';
  }
  // The saved right TAP already carries the same Flick label as its neighbour.
  for(const id of [779,781])label(note(id),'R','flick',['R2','R3']);
  const k=atFrame(note(775).ms);
  for(const mode of ['hybrid','annotations_only']){
    const t=synth(m,mode),j=createJudgment(m.pc,t,m.doc);
    const hits=j.events.filter(e=>e.noteId>=773&&e.noteId<=782);
    assert.equal(hits.length,10);
    assert.deepEqual(hits.filter(e=>e.tier!==0),[]);
    for(const [h,id,hold,parent] of [['L',775,773,768],['R',781,774,770]]){
      assert.equal(note(hold).parentId,parent);
      assert.ok(j.events.some(e=>e.noteId===parent&&e.role==='tick'&&e.tier===0));
      const hand=i=>t.evalPoseAt((k+i)*dt)[h],hit=hits.find(e=>e.noteId===id);
      assert.equal(hit.q,k);assert.equal(hit.hand,h);assert.ok(hit.slideQ>k&&hit.slideQ<=k+5);
      assert.equal(hand(-1).contact,false);
      assert.equal(downIds(hand(0)).length,5);
      for(let i=0;i<=5;i++)assert.ok(hand(i).contact&&!hand(i).irMask);
      assert.equal(hand(6).contact,false);
      for(const e of hits.filter(e=>e.kind==='air')){
        assert.ok(e.q>k+5&&e.offsetMs>=0&&e.offsetMs<=150);
        assert.ok(hand(e.q-k).irMask);
      }
      checkSpeed(t,h,k-10,k+15);
    }
    assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t).filter(i=>
      i.severity!=='info'&&i.ms<=(k+15)*dt&&i.endMs>=(k-10)*dt),[]);
  }
});

test('a standalone flick finishes on deck before a same-hand AIR-HOLD without a separate raise',async()=>{
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\nflick 192 8-15\n  airhold -> 384\ntap 576 2-4'});
  const [flick,hold]=m.doc.notes,k=atFrame(flick.ms);
  label(flick,'R','flick',['R2','R3']);
  Object.assign(hold,{hand:'R',fingers:['R3'],verified:true,source:'human_edited',slideRelays:[]});
  for(const mode of ['hybrid','annotations_only']){
    const t=synth(m,mode),events=createJudgment(m.pc,t,m.doc).events;
    assert.equal(events[0].q,k);
    assert.deepEqual(events.filter(e=>e.ms<=hold.endMs&&e.tier!==0),[]);
    for(let i=k;i<=k+5;i++)assert.deepEqual(downIds(t.evalPoseAt(i*dt).R),['R2','R3']);
    assert.ok(t.evalPoseAt((k+10)*dt).R.irMask);
    checkSpeed(t,'R',k-1,k+15);
  }
});

test('a relay tick uses the latest covering pad, with MISS only after 150 ms',async()=>{
  const m=await solstandRelay(),a=m.doc.notes,bar=a[294],k=atFrame(a[301].ms);
  const pc={...m.pc,judgments:m.pc.judgments.filter(e=>e.noteId===294)};
  const t=synth(m,'annotations_only');
  for(const [from,to,expected] of [[k-6,k-1,0],[k,k+6,0],[k+10,k+16,0],[k-20,k+1,3]]){
    const fake={mode:t.mode,count:t.count,evalPoseAt(ms){
      const p=t.evalPoseAt(ms);
      if(atFrame(ms)>=from&&atFrame(ms)<=to)for(const h of ['L','R'])p[h].fingers=[];
      return p;
    }};
    const ticks=createJudgment(pc,fake,m.doc).events;
    const tick=ticks.find(e=>e.role==='tick'&&e.ms===a[301].ms);
    assert.equal(tick.tier,expected,JSON.stringify(tick));
    if(expected===3)assert.ok(tick.dropMs>150);
    else assert.ok(tick.dtMs>=-50&&tick.dtMs<=0);
  }
  moveRelay(bar,1,49619);
  const jumped=synth(m,'annotations_only');
  const early=createJudgment({...pc,judgments:m.pc.judgments.filter(e=>[294,301].includes(e.noteId))},jumped,m.doc);
  const tick=early.events.find(e=>e.noteId===294&&e.ms===a[301].ms);
  assert.equal(tick.judgment,'JUSTICE CRITICAL');
  const [l,r]=spanAt(m.activeNotes[294],tick.q*dt);
  assert.ok(readSensors(jumped.evalPoseAt(tick.q*dt)).padMask&spanMask(l,r));
  assert.equal(early.events.find(e=>e.noteId===301).tier,0);
});

test('Solstånd 710-3 hybrid keeps unverified slide 235 on the deck through tick 261',async()=>{
  const m=await prefill((await loadCatalog('710-3')).input),n=m.doc.notes[235];
  assert.equal(n.kind,'slide');
  assert.ok(!n.verified&&n.source==='solver_prefill'&&n.hand==='R'&&!n.slideRelays.length);
  const end=atFrame(n.endMs),raw=synth(m,'solver_only');
  assert.deepEqual([end-2,end-1,end].map(k=>downIds(raw.evalPoseAt(k*dt).R)),[['R2','R3'],[],[]]);
  const t=synth(m,'hybrid'),tail=createJudgment(m.pc,t,m.doc).events[261];
  assert.deepEqual([tail.noteId,tail.role,tail.ms],[235,'tick',n.endMs]);
  assert.equal(tail.judgment,'JUSTICE CRITICAL');
  assert.equal(tail.dropMs,0);
  checkGrip(m,t,n,['R2','R3']);
  assert.deepEqual(Array.from(t.masks.R.slice(end-2,end+2)),[0,1,1,0]);
  for(const k of [end-1,end])assert.equal(t.sample('R',k*dt).x,raw.sample('R',k*dt).x);

  // A same-hand press inside the slide must keep the solver in control.
  Object.assign(m.doc.notes[236],{hand:'R',fingers:['R4']});
  assert.equal(synth(m,'hybrid').masks.R[end],0);
});

for(const i of [1,2])test('Solstånd R4 independent Hold and outer joined Holds reserve the inner '+i+' strike',async()=>{
  const m=await prefill((await loadCatalog('710-3')).input),a=m.doc.notes;
  label(a[46],'R','press',['R4']);
  // A compatible unedited neighbour must survive the edited-hand filter.
  if(i===1)label(a[47],'R','press',['R1']);
  for(const [h,bar,tap] of [['L',60,62],['R',61,63]]){
    if(i===1)joined(a[bar],h);
    label(a[tap],h,'press',[h+i]);
  }
  for(const mode of ['hybrid','annotations_only']){
    const t=synth(m,mode);
    criticalContacts(m,t,[46,47,60,61,62,63].map(id=>a[id]));
    checkGrip(m,t,a[46],['R4'],a[47]);
    for(const [h,bar,tap] of [['L',60,62],['R',61,63]]){
      checkGrip(m,t,a[bar],[h+(i+2),h+(i+3)],a[tap]);
      assert.deepEqual(a[bar].fingers,[h+'2',h+'3'],'planned grip must not change the annotation');
    }
    const diag=diagnose(m.pc,m.activeNotes,m.doc,t);
    assert.deepEqual(diag.filter(e=>e.ms>=a[46].ms&&e.ms<=a[61].endMs),[]);
  }
});

test('moving slide supports exact independent digits, a joined outer pair and a sustained inner press',async()=>{
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\nslide 192 12-14 -> 576 11-13\nhold 288..480 8-10\ntap 768 0-1'});
  const [bar,inner]=m.doc.notes;
  label(inner,'R','press',['R2']);
  for(const ids of [['R4'],['R4','R5'],null]){
    if(ids)label(bar,'R','press',ids);else joined(bar,'R');
    for(const mode of ['hybrid','annotations_only']){
      const t=synth(m,mode);
      criticalContacts(m,t,[bar,inner]);
      checkGrip(m,t,bar,ids??['R4','R5'],inner);
    }
  }
});

test('an independent Hold keeps its exact finger unless the user explicitly selects T or wide palm',async()=>{
  const m=await prefill({chartText:'bpm 0 180\nbeat 0 4/4\nhold 192..576 8-11\ntap 768 1-3'});
  const n=m.doc.notes[0];label(n,'R','press',['R4']);
  checkGrip(m,synth(m),n,['R4']);
  for(const posture of ['palm','wide_palm']){
    n.holdBodyPosture=posture;
    const t=synth(m);
    assert.deepEqual(downIds(t.evalPoseAt(n.ms).R),['R4']);
    const body=t.evalPoseAt(n.ms+250).R;
    assert.equal(body.posture,posture);assert.ok(body.palmSpan&&downIds(body).length>=3);
    criticalContacts(m,t,[n]);
  }
});

// A fixed physical input at frame 120 lets us move the chart by a fraction
// of a frame and check the decimal thresholds without rounding the target.
const pad=(x,v=.25,z=0)=>({tip:{x,deckV:v,z}});
const padsAt=(...xs)=>({fingers:xs.map(x=>pad(x))});
const rowAt=(kind,ms=1000,extra={})=>({noteId:0,kind,ms,l:3,r:4,role:'head',...extra});
function cabinet(rows,pose,{notes,diff=3,hands=[]}={}){
  const geometry=notes??rows.map(j=>({...j,id:j.noteId}));
  const doc={chart:{diff},notes:geometry.map((p,i)=>({...p,noteId:p.id,hand:hands[i]??'L',verified:true}))};
  return createJudgment({notes:geometry,judgments:rows},{count:300,mode:'annotations_only',
    evalPoseAt:ms=>pose(Math.round(ms/dt))},doc).events;
}

// Each triplet names the outer FAST, LATE endpoints of a grade. Probe the
// inclusive endpoints and one microsecond on either side of every boundary.
function boundaries(grade,ranges){
  for(const [i,[lo,hi]] of ranges.entries()){
    for(const [d,expected] of [[lo,i],[hi,i],[lo-.001,ranges[i+1]?i+1:3],[hi+.001,ranges[i+1]?i+1:3]]){
      assert.equal(grade(+d.toFixed(3)),expected,'offset '+d+' ms');
    }
  }
}
const symmetricRows=(...radii)=>radii.map(r=>[-r,r]);

test('arcade TAP, ExTAP and long heads use inclusive standard and Easy boundaries',()=>{
  for(const easy of [false,true]){
    const outer=easy?100:83.333;
    for(const ex of [false,true]){
      const expected=ex?symmetricRows(outer):symmetricRows(33.333,66.667,outer);
      boundaries(d=>timingTier(d,ex,easy),expected);
      for(const kind of ['tap','hold','slide']){
        boundaries(d=>cabinet([rowAt(kind,1000-d,{isEx:ex})],k=>({R:k===120?padsAt(3.2):{}}),
          {diff:easy?1:2})[0].tier,expected);
      }
    }
  }
  for(const diff of [0,1,'Basic','ADVANCED',2,3,4,'Ultima']){
    const [e]=cabinet([rowAt('tap',900)],k=>({R:k===120?padsAt(3.2):{}}),{diff});
    assert.equal(e.tier,[0,1,'Basic','ADVANCED'].includes(diff)?2:3);
  }
  for(const d of [-16.668,-16.667,0,16.667,16.668]){
    const [e]=cabinet([rowAt('tap',1000-d)],k=>({L:k===120?padsAt(4):{}}));
    assert.equal(e.heaven,Math.abs(d)<=16.667);
  }
});

test('only an exact ExTAP stack protects a HOLD or SLIDE head and never its body',()=>{
  for(const kind of ['hold','slide'])for(const sign of [-1,1]){
    const ms=1000+sign*75;
    const tap=rowAt('tap',ms,{isEx:true});
    const rows=[tap,rowAt(kind,ms,{noteId:1}),rowAt(kind,ms,{noteId:2,l:2}),
      rowAt(kind,1125,{noteId:1,role:'tick'})];
    const events=cabinet(rows,k=>({R:k===120?padsAt(3.2):{}}),{notes:rows.slice(0,3).map((p,id)=>({...p,id}))});
    assert.deepEqual(events.map(e=>e.tier),[0,0,2,2]);
    assert.deepEqual(events.slice(0,3).map(e=>e.q),[120,120,120]);
    const head=rowAt(kind,ms);
    const [other]=cabinet([head],k=>({L:k===120?padsAt(4):{}}),
      {notes:[{...head,id:0},{...tap,id:1,ms:ms+.01}]});
    assert.equal(other.tier,2);
  }
});

test('slider maps all 32 unsigned bits including lane 15, palm spans and independent row edges',()=>{
  for(let i=0;i<32;i++){
    const hand={fingers:[pad((i>>1)+.5,i%2?.75:.25)]};
    assert.equal(readSensors({R:hand}).padMask,2**i);
  }
  const a=readSensors({L:{fingers:[pad(0,.5),pad(7,.2,.2),pad(6,-.1)]},R:{palmSpan:[14,16]}});
  assert.equal(a.padMask,0xf0000002);
  assert.equal(spanMask(0,16),0xffffffff);
  assert.equal(spanMask(-4,0)|spanMask(16,17),0);
  const b=readSensors({R:{fingers:[pad(.1,1),pad(.1,0)]}});
  assert.equal(sensorFrame(a,b).pressedMask,1);
  assert.equal(sensorFrame(b,readSensors({L:{palmSpan:[0,1]}})).pressedMask,0);
});

test('simultaneous hits share real edges, jacks require a fresh row, cell or re-press across both hands',()=>{
  const rows=[rowAt('tap'),rowAt('tap',1000,{noteId:1,l:4,r:6}),rowAt('tap',1050,{noteId:2,l:4,r:4})];
  for(const change of ['same','swap','row','release']){
    const e=cabinet(rows,k=>{
      if(k<120||change==='release'&&k===125)return {};
      if(k>=126&&change==='swap')return {L:padsAt(4.2)};
      return {R:{fingers:[pad(4.2),...(k>=126&&change==='row'?[pad(4.2,.8)]:[])]}};
    },{hands:['L','L','L']});
    assert.deepEqual(e.map(a=>a.tier),[0,0,['same','swap'].includes(change)?3:0]);
    assert.deepEqual(e.slice(0,2).map(a=>[a.q,a.hand]),[[120,'R'],[120,'R']]);
  }
  const jacks=[rowAt('tap'),rowAt('tap',1050,{noteId:1})];
  const e=cabinet(jacks,k=>({L:k<120?{}:k<126?padsAt(3.5):padsAt(3.5,4.5)}));
  assert.deepEqual(e.map(a=>a.q),[120,126]);
  assert.deepEqual(cabinet(jacks,k=>({L:k===118?padsAt(4):{}})).map(a=>a.tier),[0,3]);
  assert.equal(cabinet([rowAt('tap')],()=>({L:padsAt(4)}))[0].tier,3);
});

test('only an actual slider contributor can invalidate a strike by teleporting',()=>{
  for(const valid of [true,false]){
    const [e]=cabinet([rowAt('tap')],k=>({
      L:{wrist:{x:k<120?14:4},fingers:k===120?[pad(4)]:[]},
      R:{wrist:{x:4},fingers:valid&&k===120?[pad(4)]:[]}
    }));
    assert.equal(e.tier,valid?0:3);
    assert.equal(e.hand,valid?'R':null);
  }
});

test('FLICK tap and slide windows, sweep entry, worse phase and Late ATTACK fallback',()=>{
  boundaries(d=>tierFor(windows.flickTap,d),symmetricRows(33.333,83.333));
  boundaries(d=>tierFor(windows.flickSlide,d),symmetricRows(83.333,166.67));
  const flick=(tap,shift,ms=1000)=>cabinet([rowAt('flick',ms)],k=>
    ({R:k<tap?{}:padsAt(k<shift?4.4:5.4)}))[0];
  assert.equal(flick(110,112).tier,1); // Fast JUSTICE, no fast ATTACK
  assert.equal(flick(109,112).tier,3);
  assert.equal(flick(120,130).tier,0);
  assert.equal(flick(120,131).tier,1);
  assert.equal(flick(120,140).tier,1);
  assert.equal(flick(120,141).tier,2);
  // A sweep can enter before the tap window and remain on deck until the
  // other row is pressed. Its earlier shift still has a finite window.
  for(const [q,tier] of [[100,1],[99,2]]){
    const [e]=cabinet([rowAt('flick')],k=>({R:{fingers:[
      pad(k<q?2.2:3.2),...(k>=120?[pad(3.2,.75)]:[])
    ]}}));
    assert.equal(e.tier,tier);
    if(tier===1)assert.equal(e.slideQ,q);
  }
  assert.equal(flick(130,131).tier,1);
  assert.equal(flick(131,132).tier,3);
  const [sweep]=cabinet([rowAt('flick')],k=>({R:padsAt(k<120?2.5:3.5)}));
  assert.equal(sweep.tier,0);assert.equal(sweep.slideQ,120);
  const entry=q=>cabinet([rowAt('flick')],k=>({R:padsAt(k<q?2.5:3.5)}))[0];
  assert.equal(entry(111).reason,'early-sweep-entry');
  assert.equal(entry(111).tier,0);
  assert.equal(entry(109).tier,3);
  assert.equal(entry(129).tier,1);
  const [early]=cabinet([rowAt('flick')],k=>({R:k<111?{}:padsAt(k<120?3.5:4.5)}));
  assert.equal(early.tier,1);assert.equal(early.tapOffsetMs,-75);
  for(const pose of [
    k=>({R:k<120?{}:padsAt(3,4)}),
    k=>({L:{fingers:k<120?[]:[pad(3,k<123?.25:.75)]}}),
    k=>({R:k===120?padsAt(4):{},L:k>=121?padsAt(12):{}})
  ]){
    const [e]=cabinet([rowAt('flick')],pose);
    assert.equal(e.tier,2);assert.ok(e.offsetMs>0);assert.equal(e.reason,'late-no-slide');
  }
  assert.equal(cabinet([rowAt('flick')],()=>({L:padsAt(4)}))[0].tier,3);
});

test('HOLD and SLIDE ticks use only the last contact at or before the exact tick',()=>{
  for(const kind of ['hold','slide']){
    for(const [age,tier] of [[0,0],[50,0],[50.001,1],[100,1],[100.001,2],[150,2],[150.001,3]]){
      const [e]=cabinet([rowAt(kind,1000+age,{role:'tick'})],k=>({R:k===120?padsAt(3.2):{}}));
      assert.equal(e.tier,tier,kind+' '+age);
    }
    const [late]=cabinet([rowAt(kind,999.9,{role:'tick'})],k=>({L:k>=120?padsAt(4):{}}));
    assert.equal(late.tier,3);
    const [recovered]=cabinet([rowAt(kind,1000,{role:'tick'})],k=>({R:k<105||k>=119?padsAt(4):{}}));
    assert.equal(recovered.tier,0);assert.equal(recovered.dtMs,0);
  }
});

test('a nearby unlinked AIR never upgrades a ground endpoint, even at the exact time and lane',()=>{
  for(const kind of ['hold','slide']){
    const p={id:0,kind,ms:500,endMs:1125,l:3,r:4};
    if(kind==='slide')p.nodes=[{ms:500,l:0,r:1},{ms:1125,l:3,r:4}];
    for(const [time,l] of [[-2,3],[2,4],[0,3],[0,5]]){
      const rows=[rowAt(kind,1100,{role:'tick'}),rowAt(kind,1125,{role:'tick'})];
      const notes=[p,{id:1,kind:'air',ms:1125+time,l,r:l}];
      const events=cabinet(rows,k=>({R:k===120?padsAt(3.5):{}}),{notes});
      assert.deepEqual(events.map(e=>e.tier),[1,2]);
      assert.equal(events[1].dtMs,-125);
      assert.equal(cabinet(rows,()=>({}),{notes})[1].tier,3);
    }
  }
});

test('the six-beam curtain unions hands before computing transitions and centroid direction',()=>{
  const a=readSensors({L:{irMask:1},R:{irMask:34}});
  const b=readSensors({L:{irMask:32},R:{irMask:3}});
  assert.equal(a.irMask,35);
  const still=sensorFrame(a,b);
  assert.ok(still.irActive);
  assert.deepEqual([still.enterMask,still.leaveMask,still.beamDir],[0,0,0]);
  const moved=sensorFrame(b,readSensors({L:{irMask:32},R:{irMask:128}}));
  assert.deepEqual([moved.irMask,moved.enterMask,moved.leaveMask,moved.beamDir],[32,0,3,1]);
  assert.equal(sensorFrame(moved,a).beamDir,-1);
  assert.equal(readSensors({R:{palmHeightCm:IR.peak,irMask:0}}).irMask,0);
  assert.equal(readSensors({L:{palmHeightCm:IR.beams[4].z}}).irMask,16);
  const {y,z}=IR.beams[2];
  assert.equal(readSensors({R:{palm:{x:15,deckV:y/IR.depth,z:z/IR.zScale}}}).irMask,4);
});

const airCases=[
  ['up',false,[[0,200],[-83.333,283.333],[-166.667,366.667]]],
  ['upleft',true,[[0,150],[-83.333,233.333],[-166.667,316.667]]],
  ['downright',false,[[-100,150],[-183.333,233.333],[-266.667,316.667]]],
  ['down',true,[[-100,100],[-183.333,183.333],[-266.667,266.667]]]
];
for(const [dir,tap,ranges] of airCases)test('AIR '+dir+(tap?' + Tap':' without Tap')+' accepts either crossing at every boundary',()=>{
  for(const raise of [true,false])boundaries(d=>{
    const wave=rowAt('air',1000-d,{role:'wave',airDir:dir,parentId:1});
    const notes=[{...wave,id:0},{id:1,ms:wave.ms,kind:tap?'tap':'flick',l:3,r:4,isEx:true}];
    const [e]=cabinet([wave],k=>({R:{irMask:(k>=120)===raise?32:0}}),{notes});
    assert.equal(e.sensor,'ir');assert.equal(e.hand,null);
    if(e.tier!==3)assert.equal(e.offsetMs,d);
    return e.tier;
  },ranges);
});

test('shared AIR never splits simultaneous arrows by lane, labels, hand swaps or an unrelated warp',()=>{
  const rows=['up','upleft','upright'].map((airDir,i)=>rowAt('air',1000,{role:'wave',noteId:i,airDir,l:7*i,r:7*i+1}));
  for(const hands of [['L','R','BOTH'],['R','L','L']])for(const [q,tier] of [[105,2],[115,1],[129,0],[180,3]]){
    const events=cabinet(rows,k=>({
      L:{wrist:{x:k<q?1:14},irMask:0},R:{irMask:k<q?0:2}
    }),{hands});
    assert.deepEqual(events.map(e=>e.tier),[tier,tier,tier]);
    assert.equal(new Set(events.map(e=>e.q)).size,1);
    assert.equal(new Set(events.map(e=>e.offsetMs)).size,1);
  }
});

test('only a vertical teleport that produced the entire IR edge can invalidate it',()=>{
  const rows=[rowAt('air',1000,{role:'wave'}),rowAt('air',1000,{role:'wave',noteId:1})];
  const tracked=(z,irMask,x=4)=>({palm:{z:z/IR.zScale},wrist:{x},palmHeightCm:z,irMask});
  for(const other of [false,true]){
    const results=cabinet(rows,k=>({
      L:k>=120?tracked(17,2):tracked(1,0),
      R:k>=120?tracked(15,other?2:0,14):tracked(14,0)
    }),{hands:['L','R']});
    assert.deepEqual(results.map(e=>e.tier),other?[0,0]:[3,3]);
    if(!other)assert.ok(results.every(e=>e.reason==='warp'));
  }
});

test('Solstånd 50.735 s resolves slide, tap and flick AIR from a single full-width beam stream',async()=>{
  const m=await prefill((await loadCatalog('710-3')).input);
  const ids=[309,311,313];
  const rows=m.pc.judgments.filter(j=>ids.includes(j.noteId));
  assert.deepEqual(rows.map(j=>j.noteId),ids);
  assert.equal(new Set(rows.map(j=>j.ms)).size,1);
  const q=atFrame(rows[0].ms)+9;
  for(const hands of [['R','L','R'],['L','R','L']]){
    const doc={notes:ids.map((noteId,i)=>({noteId,hand:hands[i],verified:true}))};
    const t={mode:'annotations_only',evalPoseAt:ms=>({L:{irMask:atFrame(ms)>=q?2:0},R:{irMask:0}})};
    const events=createJudgment({...m.pc,judgments:rows},t,doc).events;
    assert.deepEqual(events.map(e=>e.variant),['airUp','airUpTap','airDown']);
    assert.deepEqual(events.map(e=>[e.tier,e.q,e.enterMask]),Array(3).fill([0,q,2]));
  }
});

test('AIR-HOLD and AIR-SLIDE grace is measured from the last shared IR sample, never a future one',()=>{
  for(const kind of ['airhold','airslide']){
    for(const [age,tier] of [[0,0],[200,0],[200.001,1],[400,1],[400.001,2],[600,2],[600.001,3]]){
      const [e]=cabinet([rowAt(kind,1000+age,{role:'tick'})],k=>({R:{irMask:k===120?16:0}}));
      assert.equal(e.tier,tier,kind+' '+age);
    }
    const [e]=cabinet([rowAt(kind,999.99,{role:'tick'})],k=>({L:{irMask:k>=120?1:0}}));
    assert.equal(e.tier,3);
  }
});

test('AIR-ACTION requires a shared transition, while AIR-CRUSH particles accept occupancy',()=>{
  for(const raise of [false,true])boundaries(d=>{
    const [e]=cabinet([rowAt('airaction',1000-d,{role:'action'})],k=>({L:{irMask:(k>=120)===raise?8:2}}));
    return e.tier;
  },symmetricRows(100,183.333,266.667));
  boundaries(d=>cabinet([rowAt('crush',1000-d,{role:'particle'})],
    k=>({R:{irMask:k===120?8:0}}))[0].tier,symmetricRows(266.667));
  const rows=['air','airaction','crush','aircrush'].map((kind,i)=>rowAt(kind,1000,{noteId:i,role:i<2?'wave':'particle'}));
  for(const pose of [()=>({R:{irMask:4}}),k=>({L:{irMask:k<120?4:0},R:{irMask:k>=120?4:0}})]){
    assert.deepEqual(cabinet(rows,pose).map(e=>e.tier),[3,3,0,0]);
  }
  assert.deepEqual(cabinet(rows,()=>({L:padsAt(4)})).map(e=>e.tier),[3,3,3,3]);
});

test('compiled AIR-HOLD ends and sharp AIR-SLIDE knots require ACTION, curve knots remain sustain ticks',()=>{
  const notes=[{id:0,kind:'airhold',endTick:96},{id:1,kind:'airslide',
    nodes:[{tick:48,joinType:'curve'},{tick:96,joinType:'sharp'}]}];
  const rows=[48,96].flatMap(tick=>notes.map(p=>rowAt(p.kind,1000+tick,{tick,role:'tick',noteId:p.id})));
  assert.deepEqual(cabinet(rows,()=>({L:{irMask:1}}),{notes}).map(e=>e.tier),[0,0,3,3]);
});

test('takeoff and ACTION grace protect only ticks on the corresponding AIR-HOLD',()=>{
  for(const takeoff of [true,false]){
    const tick=rowAt('airhold',950,{role:'tick'});
    const trigger=takeoff?rowAt('airhold',900,{role:'wave'}):rowAt('airaction',1000,{noteId:2,role:'action',parentId:0});
    const rows=[tick,{...tick,noteId:1},trigger].sort((a,b)=>a.ms-b.ms);
    const events=cabinet(rows,k=>({R:{irMask:k>=120?1:0}}));
    const body=events.filter(e=>e.role==='tick');
    assert.deepEqual(body.map(e=>e.tier),[0,3]);
    assert.equal(body[0].reason,takeoff?'takeoff':'action-grace');
    assert.deepEqual(cabinet(rows,()=>({})).map(e=>e.tier),[3,3,3]);
  }
});

test('MINE and DAMAGE check both rows and palms, without off-deck wraparound',()=>{
  for(const kind of ['mine','damage']){
    const rows=[rowAt(kind),rowAt(kind,1000,{l:-1,r:-1,noteId:1})];
    for(const hand of [{palmSpan:[2,3.1]},{fingers:[pad(4,.9)]},padsAt(3.2)]){
      assert.deepEqual(cabinet(rows,k=>({R:k===125?hand:{}})).map(e=>e.tier),[3,0]);
      assert.equal(cabinet(rows,k=>({L:k===126?hand:{}}))[0].tier,0);
    }
  }
});
