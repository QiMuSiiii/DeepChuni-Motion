import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {compileChart} from '../web/lexer.mjs';
import {loadCatalog} from '../tools/labeler-server.mjs';
import {spanAt} from '../runtime/v2/group-planner.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {validateLabelDocument,exportJSONL,importJSONL,primitives} from '../labeler/core/schema.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createSensorStream,spanMask} from '../labeler/core/arcade-sensors.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {createJudgment,summarize,tiers} from '../labeler/core/judgment.mjs';
import {command,syncFirst,chooseTechnique} from '../labeler/ui/inspector.mjs';
import {badge,copyPreset,presetStroke} from '../labeler/ui/chart-canvas.mjs';
import {judgmentEngine,bindEffects,judgedEffects} from '../labeler/ui/lxns-judgment.mjs';
import {dt,IR} from '../air-physics/air-sensor-refined.mjs';

const chart=body=>prefill({chartText:'bpm 0 150\nbeat 0 4/4\n'+body});
const stagger=()=>chart('hold 96..432 1-2\nhold 144..480 4-5\ntap 576 8-9');
const synth=(m,mode='annotations_only')=>createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
function catchHeads(m,joined=false){
  m.doc.notes.slice(0,2).forEach((n,i)=>Object.assign(n,{hand:'L',verified:true,source:'human_edited',
    primitive:joined?'PALM_JOIN':'INDEP_PRESS',subPrimitive:joined?'join':'press',
    fingers:joined?['L2','L3']:[i?'L2':'L5'],slideRelays:[],holdBodyPosture:'palm'}));
}
test('v1 remains sparse, validates ground bodies and round-trips masked training rows',async()=>{
  const m=await stagger(),legacy=JSON.parse(JSON.stringify(m.doc)),base=structuredClone(legacy);
  validateLabelDocument(legacy,m.parsed);
  assert.deepEqual(legacy,base);assert.equal(primitives.length,5);
  catchHeads(m);
  const [a,b,tap]=m.doc.notes;
  b.ambiguous=true;
  const text=exportJSONL(m.doc,synth(m)),rows=text.trim().split('\n').map(x=>JSON.parse(x));
  assert.equal(rows[1].primitive,'INDEP_PRESS');assert.equal(rows[1].sub_primitive,'press');
  assert.deepEqual(rows[1].fingers,['L5']);assert.equal(rows[1].hold_body_posture,'palm');
  assert.equal(rows[2].train_mask,0);assert.equal(rows[2].hold_body_posture,null);
  assert.equal(importJSONL(text,base).notes[0].holdBodyPosture,'palm');
  for(const r of rows)delete r.hold_body_posture;
  assert.equal(importJSONL(rows.map(r=>JSON.stringify(r)).join('\n'),base).notes[0].holdBodyPosture,undefined);
  a.holdBodyPosture='wide_palm';validateLabelDocument(m.doc,m.parsed);
  tap.holdBodyPosture='palm';assert.throws(()=>validateLabelDocument(m.doc,m.parsed),/转掌/);
  delete tap.holdBodyPosture;a.holdBodyPosture='invalid';
  assert.throws(()=>validateLabelDocument(m.doc,m.parsed),/转掌/);
});
test('T edits only ground longs and brush snapshots restore both head and body',async()=>{
  const m=await chart('hold 96..240 1-2\nslide 288 5-6 -> 432 8-9\ntap 480 2-3');
  const [a,b,c]=m.doc.notes;
  chooseTechnique(a,'j');m.selected=new Set([0,2]);
  const history=[];
  const api={edit(fn,auto,ids){for(const i of ids){fn(m.doc.notes[i]);syncFirst(m.doc.notes[i])}},
    mark(n){n.verified=true},snapshot(ids){return {ids,notes:ids.map(i=>structuredClone(m.doc.notes[i]))}},
    commit(s){history.push(s)}};
  command(m,api,'t');assert.equal(a.holdBodyPosture,'palm');assert.match(badge(a),/并→掌/);
  assert.ok(!c.holdBodyPosture);
  const saved=structuredClone(b),brush=presetStroke(m,api,copyPreset(a));
  brush.touch(1);brush.touch(1);brush.touch(2);brush.finish();
  assert.equal(b.holdBodyPosture,'palm');assert.ok(!c.holdBodyPosture);
  assert.equal(history.length,1);assert.deepEqual(history[0].notes[0],saved);
  validateLabelDocument(m.doc,m.parsed);
  command(m,api,'t');assert.ok(!a.holdBodyPosture);
  chooseTechnique(b,'p');assert.ok(!b.holdBodyPosture);
});
for(const joined of [false,true])test('staggered '+(joined?'joined':'single')+' heads stay grounded, then spread and contract smoothly',async()=>{
  const m=await stagger();catchHeads(m,joined);
  const t=synth(m),at=ms=>t.evalPoseAt(ms).L;
  const down=ms=>at(ms).fingers.filter(f=>f.pressed).map(f=>f.tip.x);
  for(const ms of [400,550,600,640]){
    assert.equal(at(ms).posture,joined?'join':'press');
    assert.ok(down(ms).some(x=>x>=1&&x<3));
    if(ms>=600)assert.ok(down(ms).some(x=>x>=4&&x<6));
  }
  assert.ok(at(700).palmBlend>.45&&at(700).palmBlend<.55);
  for(const ms of [775,1200,1799]){
    const a=at(ms);
    assert.equal(a.posture,'wide_palm');assert.equal(a.control,'palm');
    assert.ok(a.palmSpan[0]<=1&&a.palmSpan[1]>=6);assert.equal(down(ms).length,5);
  }
  assert.equal(at(1950).posture,'palm');assert.ok(!at(2020).palmSpan);
  for(let k=49;k<=240;k++)assert.ok(Math.abs(at(k*dt).wrist.x-at((k-1)*dt).wrist.x)<.35);
  assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t),[]);
  assert.equal(createJudgment(m.pc,t,m.doc).final.score,1010000);
});
test('three successive heads on either edge cover six lanes without a false span error',async()=>{
  for(const h of ['L','R']){
    const m=await chart([0,1,2].map(i=>{
      const l=h==='L'?2*i:14-2*i;
      return 'hold '+(96+48*i)+'..480 '+l+'-'+(l+1);
    }).join('\n'));
    m.doc.notes.forEach((n,i)=>Object.assign(n,{hand:h,primitive:'INDEP_PRESS',subPrimitive:'press',
      fingers:[h+[5,3,1][i]],holdBodyPosture:'palm',verified:true,slideRelays:[]}));
    const t=synth(m,'hybrid');
    assert.equal(t.evalPoseAt(790)[h].posture,'press');
    const [l,r]=t.evalPoseAt(1200)[h].palmSpan;
    assert.ok(h==='L'?l===0&&r>=6:r===16&&l<=10);
    assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t),[]);
    assert.equal(createJudgment(m.pc,t,m.doc).final.score,1010000);
  }
});
test('a moving slide flattens on its moving body and obeys wrist height',async()=>{
  const m=await chart('slide 96 1-3 -> 480 9-11');
  const n=m.doc.notes[0];Object.assign(n,{hand:'R',fingers:['R3'],slideRelays:[],verified:true,holdBodyPosture:'palm'});
  chooseTechnique(n,'f');
  const t=synth(m);
  assert.equal(t.evalPoseAt(400).R.posture,'press');
  assert.ok(t.evalPoseAt(1600).R.wrist.x-t.evalPoseAt(800).R.wrist.x>3);
  assert.equal(createJudgment(m.pc,t,m.doc).final.score,1010000);
  const before=t.anchorRevision;
  m.doc.wristAnchors.R.push({ms:1200,x:6,zCm:20,deckV:.62,interp:'pchip'});
  t.updateAnchors();assert.ok(t.anchorRevision>before);
  assert.ok(!t.evalPoseAt(1200).R.palmSpan);
  // The isolated anchor leaves a 125 ms gap, within the ATTACK grace.
  const lifted=createJudgment(m.pc,t,m.doc).events.find(j=>j.ms===1200);
  assert.deepEqual([lifted.dtMs,lifted.tier],[-125,2]);
  m.doc.wristAnchors.R.unshift({...m.doc.wristAnchors.R[0],ms:1100});
  t.updateAnchors();
  assert.equal(createJudgment(m.pc,t,m.doc).events.find(j=>j.ms===1200).tier,3);
  m.doc.wristAnchors.R.length=0;t.updateAnchors();
  assert.equal(createJudgment(m.pc,t,m.doc).final.score,1010000);
});

const hand=(pads=[],x=4,z=.885)=>({wrist:{x},palmHeightCm:z,
  fingers:pads.map(x=>({tip:{x,z:0,deckV:.4}}))});
const event=(ms,kind='tap',noteId=0,role='head')=>({ms,kind,noteId,role,l:3,r:4});
function simulate(judgments,pose,notes=[]){
  return createJudgment({judgments,notes},{evalPoseAt:ms=>({L:pose(Math.round(ms/dt)),R:hand()})});
}
test('120 Hz timing, EX window, score, gauge, seek and MISS combo break',()=>{
  const rows=[1,2,3,4,5].map(i=>event(i*1000,'tap',i));
  // Eight frames (66.667 ms) are still JUSTICE. Nine give ATTACK.
  const hits=new Set([120,245,369,600]);
  const r=simulate(rows,k=>hand(hits.has(k)?[4]:[]));
  assert.deepEqual(r.events.map(j=>j.judgment),[...tiers,tiers[0]]);
  assert.equal(r.at(999).score,0);assert.equal(r.at(1000).score,202000);
  assert.equal(r.at(4000).score,502000);assert.equal(r.at(4000).combo,0);
  assert.equal(r.final.maxCombo,3);assert.equal(r.final.combo,1);
  assert.deepEqual(r.final.counts,[2,1,1,1]);assert.equal(r.at(3000).combo,3);
  assert.equal(r.final.gauge,6960);assert.equal(r.final.progress,1);
  const ex=simulate([event(1000)],k=>hand(k===126?[4]:[]),[{id:0,isEx:true}]);
  assert.equal(ex.final.score,1010000);assert.equal(ex.final.gauge,12000);
});
test('ground contact uses actual geometry, detects a wrist warp, requires motion for flicks',()=>{
  const single=(pose,kind)=>simulate([event(1000,kind)],pose).events[0].tier;
  assert.equal(single(()=>hand([5])),3);
  assert.equal(single(k=>hand(k>=112?[4]:[])),1);
  assert.equal(single(k=>({...hand(),palmSpan:k>=120?[2,5]:null})),0);
  assert.equal(single(k=>hand(k>=120?[4]:[],k>=120?4:14)),3);
  assert.equal(single(()=>hand([4]),'flick'),3);
  // The slider sees physical cells, not wrist motion above fixed tips.
  assert.equal(single(k=>hand(k>=120?[4]:[],4+(k-120)*.15),'flick'),2);
  assert.equal(single(k=>hand(k<120?[]:[k<123?4:5]),'flick'),0);
  const jacks=simulate([event(1000),event(1100,'tap',1)],k=>hand(k>=120?[4]:[]));
  assert.deepEqual(jacks.final.counts,[1,0,0,1]);
});
for(const kind of ['hold','slide'])test(kind+' uses the last contact at the tick after a mid-interval release',()=>{
  const rows=[event(1000,kind),event(1200,kind,0,'tick'),event(1400,kind,0,'tick')];
  const r=simulate(rows,k=>hand(k<120||k>=127&&k<136?[]:[4]));
  assert.deepEqual(r.events.map(j=>j.tier),[0,0,0]);
  assert.equal(r.events[1].dropMs,0);assert.equal(r.final.combo,3);
  const dropped=simulate(rows,k=>hand(k===120||k>=145?[4]:[]));
  assert.deepEqual(dropped.events.map(j=>j.tier),[0,3,0]);
  assert.equal(dropped.final.combo,1);
});
const compile=(body,bpm=150,options)=>compileChart('bpm 0 '+bpm+'\nbeat 0 4/4\n'+body,options);
const longHold='hold 96..384 3-4';
const movingSlide='slide 96 1-2 -> 384 5-6';
const sharpSlide='slide 96 1-2 -> 216 5-6 -> 336 3-4 -> 360 4-5 -> 384 5-6';
const bodyTicks=(rows,id=0)=>rows.filter(j=>j.noteId===id&&j.role==='tick').map(j=>j.tick);

// Independent pad and curtain traces isolate the release boundary from
// motion planning. Follow the moving ribbon only up to the last contact.
function playTail(pc,lastMs){
  const p=pc.notes[0],start=Math.round(p.ms/dt),stop=Math.round(lastMs/dt),end=Math.round(p.endMs/dt);
  const down=pc.notes.some(a=>a.airDir==='down');
  return createJudgment(pc,{evalPoseAt(ms){
    const k=Math.round(ms/dt),[l,r]=spanAt(p,ms);
    const irMask=Number(down?k>=end-9&&k<end:k>=end);
    return {L:hand(k>=start&&k<=stop?[(l+r)/2]:[]),R:{irMask}};
  }});
}

for(const [ground,expected] of [
  [longHold,[144,192,240,288,336]],
  [movingSlide,[144,192,240,288,336]],
  [sharpSlide,[144,192,216,264,312,336]]
])for(const dir of ['up','down'])test(ground+' + AIR '+dir+' permits release at the last surviving tick or 50 ms earlier',()=>{
  const pc=compile(ground+'\n  air '+dir);
  assert.deepEqual(bodyTicks(pc.judgments),expected);
  assert.equal(pc.notes[1].parentId,0);
  const last=pc.tickToMs(336);
  for(const age of [0,50]){
    const r=playTail(pc,last-age);
    assert.deepEqual(bodyTicks(r.events),expected);
    assert.equal(r.events.at(-2).dtMs,age?-age:0);
    assert.equal(r.events.at(-1).variant,dir==='down'?'airDown':'airUp');
    assert.deepEqual(r.final.counts,[expected.length+2,0,0,0]);
    assert.equal(r.final.score,1010000);
  }
  // The AIR never upgrades a weak contact on the surviving boundary.
  for(const [age,tier] of [[75,1],[125,2],[175,3]]){
    const r=playTail(pc,last-age);
    assert.equal(r.events.at(-2).tier,tier);
    assert.equal(r.events.at(-1).tier,0);
  }
});

test('one-step and shorter HOLD/SLIDE + AIR score exactly like TAP + AIR',()=>{
  for(const length of [12,48])for(const ground of [
    'hold 96..'+(96+length)+' 3-4','slide 96 3-4 -> '+(96+length)+' 4-5'
  ]){
    const pc=compile(ground+'\n  air up');
    assert.deepEqual(pc.judgments.map(j=>j.role),['head','wave']);
    assert.deepEqual([pc.combo.tap,pc.combo.hold,pc.combo.slide,pc.combo.air],[1,0,0,1]);
    const r=playTail(pc,pc.notes[0].ms);
    assert.deepEqual(r.final.counts,[2,0,0,0]);
    assert.equal(r.at(pc.notes[0].ms).gauge,6000);
  }
});

for(const ground of [longHold,movingSlide])test(ground+' keeps its end without a child, and an AIR alone cannot play its body',()=>{
  const bare=compile(ground),attached=compile(ground+'\n  air up');
  const unrelated=compile(ground+'\ntap 384 '+(ground===longHold?'3-4':'5-6')+'\n  air up');
  assert.equal(unrelated.notes.at(-1).parentId,1);
  for(const pc of [bare,unrelated])for(const [age,tier] of [[50,0],[75,1],[100,1],[125,2],[150,2],[175,3]]){
    const r=playTail(pc,pc.notes[0].endMs-age);
    const tail=r.events.findLast(j=>j.noteId===0);
    assert.equal(tail.tick,384);
    assert.equal(tail.tier,tier);
    if(pc===unrelated)assert.equal(r.events.at(-1).tier,0);
  }
  const missed=playTail(attached,-Infinity);
  assert.deepEqual(missed.events.map(j=>j.tier),[3,3,3,3,3,3,0]);
});

const silent={evalPoseAt:()=>({})};
test('imported ground ticks use the step just before the tail, including sharp relays and serialized BPM changes',()=>{
  for(const [bpm,step] of [[119,24],[120,48],[239.9,48],[240,96]])for(const ground of [longHold,sharpSlide]){
    for(const child of ['air up','airhold -> 576','airslide h4 -> 576 2-4 h5']){
      const pc=compile('bpm 383 '+bpm+'\nbpm 384 '+(step===48?90:150)+'\n'+ground+'\n  '+child);
      const cutoff=384-step;
      // Include a tick exactly on the boundary even if this segment's
      // usual grid would skip it. The filter must keep it and every AIR row.
      const ticks=[cutoff-1,cutoff,cutoff+1,383,384];
      const extra=ticks.map(tick=>({...pc.judgments[1],tick,ms:pc.tickToMs(tick)}));
      const judgments=[pc.judgments[0],...extra,...pc.judgments.filter(j=>j.noteId===1)];
      const imported={notes:pc.notes,judgments,bpms:pc.bpms,bpmAt:pc.bpmAt};
      for(const input of [imported,JSON.parse(JSON.stringify(imported))]){
        const before=structuredClone(input.judgments);
        const r=createJudgment(input,silent);
        assert.deepEqual(bodyTicks(r.events),[cutoff-1,cutoff]);
        assert.deepEqual(r.events.filter(j=>j.noteId===1).map(j=>j.tick),
          pc.judgments.filter(j=>j.noteId===1).map(j=>j.tick));
        assert.equal(r.final.counts[3],judgments.length-3);
        assert.deepEqual(input.judgments,before);
      }
    }
  }
});

test('a fixed combo BPM keeps the compiled grid even when the playback BPM has a longer step',()=>{
  for(const ground of [longHold,sharpSlide]){
    const pc=compile(ground+'\n  air up',240,{comboBpmOverride:90});
    const expected=bodyTicks(pc.judgments);
    assert.equal(expected.at(-1),360);
    assert.deepEqual(bodyTicks(createJudgment(pc,silent).events),expected);
    const extra=[361,384].map(tick=>({...pc.judgments[1],tick,ms:pc.tickToMs(tick)}));
    const imported={...pc,comboBpmOverride:90,judgments:[...pc.judgments.slice(0,-1),...extra,pc.judgments.at(-1)]};
    assert.deepEqual(bodyTicks(createJudgment(imported,silent).events),expected);
  }
});

test('timestamp-only rows use the chart timeline across the final BPM change',()=>{
  const pc=compile('bpm 360 240\n'+longHold+'\n  air up');
  const judgments=[288,289,336,384].map(tick=>event(pc.tickToMs(tick),'hold',0,'tick'));
  const r=createJudgment({...pc,judgments},silent);
  assert.deepEqual(r.events.map(j=>j.ms),[pc.tickToMs(288)]);
});

test('unfiltered short ribbons lose all body rows, regardless of whether AIR is played',()=>{
  for(const ground of ['hold 96..144 3-4','slide 96 3-4 -> 120 4-5 -> 144 5-6']){
    const pc=compile(ground+'\n  air down'),bare=compile(ground);
    const imported={...pc,judgments:[...bare.judgments,pc.judgments.at(-1)]};
    assert.deepEqual(createJudgment(imported,silent).events.map(j=>j.role),['head','wave']);
    assert.deepEqual(playTail(imported,pc.notes[0].ms).final.counts,[2,0,0,0]);
    // A non-tail child or a different type cannot erase the ground rows.
    for(const edit of [{tick:96},{kind:'airaction'},{parentId:null}]){
      const notes=[pc.notes[0],{...pc.notes[1],...edit}];
      assert.deepEqual(bodyTicks(createJudgment({...imported,notes},silent).events),bodyTicks(bare.judgments));
    }
  }
});

test('same-hand tail flights keep the last required pad contact and cross IR even at chart end',async()=>{
  for(const [ground,child,bpm] of [
    [longHold,'air up',150],[sharpSlide,'air up',150],
    [longHold,'air down',239.9],[sharpSlide,'air down',239.9],['hold 96..108 3-4','air down',150],
    [longHold,'airhold -> 576',150],[movingSlide,'airslide h4 -> 396 5-6 h4',150]
  ]){
    const m=await prefill({chartText:'bpm 0 '+bpm+'\nbeat 0 4/4\n'+ground+'\n  '+child});
    for(const n of m.doc.notes)Object.assign(n,{hand:'L',fingers:['L2','L3'],slideRelays:[],verified:true});
    for(const mode of ['annotations_only','hybrid']){
      const t=synth(m,mode),r=createJudgment(m.pc,t,m.doc);
      const wave=r.events.find(j=>j.role==='wave'),lastPad=r.events.findLast(j=>j.noteId===0);
      assert.deepEqual(r.final.counts,[m.pc.totalCombo,0,0,0],ground+' '+child+' '+mode);
      assert.ok(wave.enterMask||wave.leaveMask);
      assert.ok(t.evalPoseAt(lastPad.q*dt).L.contact);
      assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,t),[]);
    }
  }
});

function checkTailStrike(m,mode,h,parentId,hitId,airIds){
  const t=synth(m,mode),{events}=createJudgment(m.pc,t,m.doc),{frame}=createSensorStream(t);
  const hit=events.find(e=>e.noteId===hitId),k=Math.round(hit.ms/dt),mask=spanMask(hit.l,hit.r+1);
  const body=events.filter(e=>e.noteId===parentId&&e.role==='tick');
  assert.ok(body.length>0);
  for(const e of body)assert.deepEqual([e.tier,e.dropMs],[0,0]);
  assert.equal(frame(k-1)[h].padMask,0);
  const down=airIds.filter(id=>m.doc.notes.find(n=>n.noteId===id)?.airDir?.startsWith('down'));
  if(!down.length)for(let q=body.at(-1).q;q<k;q++)assert.equal(frame(q)[h].irMask,0);
  assert.ok(frame(k).pressedMask&frame(k)[h].padMask&mask,mode+' missing edge #'+hitId);
  assert.deepEqual([hit.tier,hit.q,hit.hand],[0,k,h]);
  if(hit.kind==='flick')assert.ok(hit.slideQ>k&&hit.slideQ<=k+5);
  const release=hit.kind==='flick'?k+5:k;
  for(let q=k;q<=release;q++)assert.ok(frame(q)[h].padMask&&!frame(q)[h].irMask);
  for(const id of airIds){
    const wave=events.find(e=>e.noteId===id&&e.role==='wave');
    if(down.includes(id)){
      assert.ok(wave.q<k&&wave.leaveMask&&frame(wave.q-1)[h].irMask);
      for(let q=wave.q;q<k;q++)assert.ok(!frame(q)[h].padMask&&!frame(q)[h].irMask);
    }else assert.ok(wave.q>release&&frame(wave.q)[h].irMask&&!frame(wave.q)[h].padMask);
  }
  return events;
}

for(const [h,ground,tail,hit,previous] of [
  ['R','slide 96 8-11 -> 384 12-15','air up','tap 384 8-11 ex up'],
  ['L','hold 96..384 3-6','air up','tap 384 3-6'],
  ['R','slide 96 12-15 -> 384 8-11','air down','flick 384 8-11'],
  ['L','hold 96..384 0-3','airhold -> 672','flick 384 4-7'],
  ['R','hold 96..384 8-11','air up','flick 384 8-11','flick 336 8-11']
])test(ground+' with '+tail+' releases for '+hit+' before takeoff',async()=>{
  const m=await chart([ground,'  '+tail,previous,hit,!tail.startsWith('airhold')&&'  airhold -> 672'].filter(Boolean).join('\n'));
  for(const n of m.doc.notes){
    Object.assign(n,{hand:h,fingers:[h+'2',h+'3'],slideRelays:[],verified:true,source:'human_edited'});
    if(!n.kind.startsWith('air'))Object.assign(n,n.kind==='flick'?
      {primitive:'SWEEP_BLADE',subPrimitive:'flick'}:{primitive:'PALM_JOIN',subPrimitive:'beat'});
  }
  const hitId=m.doc.notes.find(n=>n.tick===384&&['tap','flick'].includes(n.kind)).noteId;
  const airIds=m.doc.notes.filter(n=>n.kind.startsWith('air')).map(n=>n.noteId);
  for(const mode of ['annotations_only','hybrid']){
    const events=checkTailStrike(m,mode,h,0,hitId,airIds);
    assert.equal(events.length,m.pc.totalCombo);
    assert.deepEqual(events.filter(e=>e.tier!==0),[]);
    assert.equal(events.at(-1).variant,'action');
  }
});

test('710-3 at 134.118s strikes ExTAP #1081 between slide #1076 and the shared AIR rise',async()=>{
  const m=await prefill((await loadCatalog('710-3')).input);
  const file=new URL('../output/labels/710-3.label.json',import.meta.url);
  if(existsSync(file))m.doc=JSON.parse(readFileSync(file,'utf8'));
  else {
    // Saved labels are local. Reproduce the same assignments on a clean checkout.
    for(const [id,h,digits] of [[1075,'R','234'],[1076,'R','34'],[1077,'L','234'],[1078,'L','234'],
      [1080,'L','23'],[1081,'R','234']]){
      Object.assign(m.doc.notes.find(n=>n.noteId===id),{hand:h,fingers:[...digits].map(i=>h+i),
        primitive:'PALM_JOIN',subPrimitive:id===1080?'join':'beat',slideRelays:[],verified:true,source:'human_edited'});
    }
  }
  for(const mode of ['hybrid','annotations_only']){
    const events=checkTailStrike(m,mode,'R',1076,1081,[1079,1082]);
    const section=events.filter(e=>e.noteId>=1076&&e.noteId<=1082);
    assert.equal(section.length,11);
    assert.deepEqual(section.filter(e=>e.tier!==0),[]);
  }
});

for(const [key,expected] of [
  ['3-2',{total:1051,tap:599,hold:172,slide:268,air:12,flick:0}],
  ['710-3',{total:1832,tap:916,hold:119,slide:329,air:390,flick:78}]
])test(key+' retains the official combo and category counts in both lexer and replay',async()=>{
  const {parsed:{pc}}=await loadCatalog(key);
  const before=structuredClone(pc.judgments);
  const {events}=createJudgment(pc,silent);
  assert.equal(pc.totalCombo,expected.total);
  assert.deepEqual(pc.judgments,before);
  assert.deepEqual(events.map(j=>j.id),before.map(j=>j.id));
  const counts={total:events.length,tap:0,hold:0,slide:0,air:0,flick:0};
  for(const j of events){
    const category=j.kind.startsWith('air')?'air':j.kind==='flick'?'flick':j.role==='head'?'tap':j.kind;
    counts[category]++;
  }
  assert.deepEqual(counts,expected);
  for(const k of Object.keys(expected))assert.equal(pc.combo[k],expected[k],k);
  if(key==='710-3'){
    const parents=new Set(pc.notes.filter(a=>a.kind.startsWith('air')).map(a=>a.parentId));
    const tails=pc.notes.filter(p=>['hold','slide'].includes(p.kind)&&parents.has(p.id));
    assert.equal(tails.length,47);
    assert.equal(tails.filter(p=>!bodyTicks(events,p.id).length).length,10);
    for(const p of tails)assert.ok(bodyTicks(events,p.id).every(tick=>tick<=p.endTick-48));
    for(const [id,last] of [[237,8976],[283,10512],[285,undefined],[294,10992]]){
      assert.ok(parents.has(id));
      assert.equal(bodyTicks(events,id).at(-1),last);
    }
    // These HOLDs share time and lanes with AIRs attached to other notes.
    for(const id of [974,975]){
      assert.ok(!parents.has(id));
      assert.equal(bodyTicks(events,id).at(-1),pc.notes[id].endTick);
    }
  }
});

test('AIR waves, sustained IR breaks, actions and crush use height, not ground touches',()=>{
  for(const kind of ['air','airhold','airslide','airaction','crush']){
    const rows=[event(1000,kind,0,kind==='crush'?'particle':'wave')];
    assert.equal(simulate(rows,()=>hand([4])).final.score,0);
    // Static occupancy sustains a ribbon or crush particle, but only a
    // transition through the shared curtain can start a wave or action.
    assert.equal(simulate(rows,()=>hand([],4,IR.peak)).final.score,kind==='crush'?1010000:0);
    assert.equal(simulate(rows,k=>hand([],4,k<120?1:IR.peak)).final.score,1010000);
    if(kind==='airhold'||kind==='airslide'){
      rows.push(event(1400,kind,0,'tick'));
      assert.equal(simulate(rows,k=>hand([],4,k>130&&k<150?1:IR.peak)).events[1].tier,0);
      assert.equal(simulate(rows,k=>hand([],4,k===120?IR.peak:1)).events[1].tier,1);
      assert.equal(simulate(rows,()=>hand()).events[1].tier,3);
    }
  }
});
test('edited contact, preview mode, and anchor changes invalidate a paused result',async()=>{
  const m=await chart('tap 96 3-4');
  const n=m.doc.notes[0];chooseTechnique(n,'f');n.verified=true;
  const score=mode=>createJudgment(m.pc,synth(m,mode),m.doc).at(n.ms).score;
  assert.equal(score('hybrid'),1010000);n.contactX=13;
  assert.equal(score('hybrid'),0);assert.equal(score('solver_only'),1010000);
  n.contactX=null;assert.equal(score('hybrid'),1010000);
});
test('LXNS facade overrides both HUD readers and refreshes native effects on paused edits',async()=>{
  const events=[event(1000),{...event(1000,'tap',1),l:9,r:10},event(1000,'air',2,'wave')];
  const instances={created:Int32Array.of(119,119,119,119,120,120,125),
    end:new Int32Array(7).fill(222),group:Uint8Array.of(2,0,2,1,2,0,3),
    kind:Uint8Array.of(0,0,0,0,7,7,255),posX:Float32Array.of(8,8,-16,-16,-16,-16,0),
    displayState:new Int8Array(7)};
  const chart={effects:{instances},timeline:{column:()=>[1,1,0,0,0,0,2]}};
  const {links,missing}=bindEffects(chart,events);
  assert.deepEqual([...links],[1,1,0,0,2,2,-1]);assert.deepEqual(missing,[]);
  const result=grades=>summarize(events.map((j,i)=>({...j,tier:grades[i]})));
  const state={now:1000,judgment:result([3,1,2])};
  let read;
  const engine=judgmentEngine({createNoteHost:opts=>opts,createHudHost:()=>({readValuesFrom:r=>read=r})},state);
  engine.createHudHost({});
  const host=await engine.createNoteHost({first:Promise.resolve(chart)});
  const bad=host.liveEffects();
  assert.deepEqual([...bad.instances.displayState],[1,0,7,0,4,0,0]);
  assert.equal(bad.instances.end[3],119);assert.equal(instances.end[3],222);
  assert.equal(read(120,{}).score,500000);
  state.judgment=result([0,0,0]);
  assert.notEqual(host.liveEffects().sequence,bad.sequence);
  assert.equal(host.liveEffects().instances.displayState[2],0);
  assert.equal(engine.createHudValueReader()(120,{}).score,1010000);
  state.now=999;assert.equal(read(119,{}).score,0);
  assert.equal(judgedEffects(chart.effects,new Int32Array(7).fill(-1),[]).instances.end[0],119);
});
