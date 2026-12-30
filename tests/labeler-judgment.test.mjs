import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {validateLabelDocument,exportJSONL,importJSONL,primitives} from '../labeler/core/schema.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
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
