import test from 'node:test';
import assert from 'node:assert/strict';
import {noteReadout} from '../labeler/ui/stage3d-canvas.mjs';
import {cutLabel} from '../labeler/core/perspective-3d.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {splitSegment,splitRelay,setSegmentIgnored} from '../labeler/core/schema.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {readSensors} from '../labeler/core/arcade-sensors.mjs';
import {airStrikePlan} from '../labeler/core/air-strikes.mjs';
import {airTailPlan} from '../labeler/core/air-tails.mjs';
import {setHand,mark} from '../labeler/core/note-edits.mjs';
import {chooseTechnique} from '../labeler/ui/inspector.mjs';

const lines={hold:'hold 96..480 0-3',slide:'slide 96 0-3 -> 480 12-15',airhold:'tap 96 0-3\n  airhold -> 480',airslide:'tap 96 0-3\n  airslide h4 -> 480 4-7 h5'};
async function example(key){
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\n'+lines[key]});
  const n=m.doc.notes.at(-1);
  n.slideRelays=[];setHand(n,'L');mark(n);
  splitSegment(n,800);splitSegment(n,1600);
  setSegmentIgnored(n,1,true);
  return {m,n};
}
const play=(m,mode)=>createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);

for(const key of Object.keys(lines))test(key+' can release, borrow, then resume without removing judgments',async()=>{
  const {m,n}=await example(key);
  const air=key.startsWith('air'),mask=air?'irMask':'padMask',label=air?'借挥':'借按';
  assert.equal(cutLabel(n,1),'L→'+label);
  assert.equal(cutLabel(n,2),label+'→L');
  assert.equal(noteReadout(n,800).action,label);
  assert.notEqual(noteReadout(n,1600).action,label);
  const before=structuredClone(m.doc);
  const sensor=(s,t)=>readSensors(s.evalPoseAt(t));
  for(const mode of ['hybrid','annotations_only']){
    const s=play(m,mode),j=createJudgment(m.pc,s,m.doc);
    for(const t of [600,1800])assert.ok(sensor(s,t).L[mask]);
    assert.equal(sensor(s,1200)[mask],0);
    assert.ok(j.events.some(e=>e.ms===1200&&e.tier>0));
    assert.equal(j.events.length,m.pc.judgments.length);
  }
  assert.deepEqual(m.doc,before);
  const solver=sensor(play(m,'solver_only'),1200);
  setSegmentIgnored(n,1,false);
  assert.deepEqual(sensor(play(m,'solver_only'),1200),solver);
  assert.ok(sensor(play(m,'hybrid'),1200).L[mask]);
});

test('a second live HOLD can carry a borrowed interval through the sensor stream',async()=>{
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\nhold 96..480 0-3\nhold 96..480 0-3'});
  const [n]=m.doc.notes;
  for(const a of m.doc.notes){a.slideRelays=[];setHand(a,a===n?'L':'R');mark(a);}
  splitSegment(n,800);splitSegment(n,1600);setSegmentIgnored(n,1,true);
  const s=play(m,'hybrid');
  const sensors=readSensors(s.evalPoseAt(1200));
  assert.equal(sensors.L.padMask,0);
  assert.ok(sensors.R.padMask);
  assert.ok(createJudgment(m.pc,s,m.doc).events.every(e=>e.tier===0));
});

test('an ignored AIR HOLD tail requests neither a strike nor a lowering motion',async()=>{
  const {m,n}=await example('airhold');
  n.airAction={...n.airAction,tailMotion:'lower'};
  assert.ok(airStrikePlan(m.pc,m.doc.notes).L.size);
  assert.deepEqual(airTailPlan(n,m.doc.notes).hands,['L']);
  setSegmentIgnored(n,2,true);
  assert.equal(airStrikePlan(m.pc,m.doc.notes).L.size,0);
  assert.deepEqual(airTailPlan(n,m.doc.notes).hands,[]);
  assert.equal(readSensors(play(m,'hybrid').evalPoseAt(1800)).irMask,0);
});

test('a same-hand cut near an AIR tail does not delay the next TAP',async()=>{
  for(const [key,tick] of [['airhold',480],['airhold',504],['airslide',504]]){
    const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\n'+lines[key]+'\ntap '+tick+' 0-3'});
    for(const a of m.doc.notes){a.slideRelays=[];setHand(a,'L');mark(a);}
    const n=m.doc.notes[1],grades=()=>createJudgment(m.pc,play(m,'hybrid'),m.doc).events.map(e=>e.tier);
    const base=grades();
    assert.equal(base.at(-1),0);
    splitSegment(n,n.endMs-50);
    assert.deepEqual(grades(),base);
    setSegmentIgnored(n,1,true);
    setSegmentIgnored(n,1,false);
    assert.deepEqual(grades(),base);
  }
});

test('CLOTH_AIR follows the enabled intervals of a ground ribbon',async()=>{
  for(const key of ['hold','slide']){
    const {m,n}=await example(key);
    n.slideRelays=[];
    chooseTechnique(n,'cloth');
    splitSegment(n,800);splitSegment(n,1600);setSegmentIgnored(n,1,true);
    const s=play(m,'hybrid');
    for(const t of [600,1800])assert.ok(readSensors(s.evalPoseAt(t)).irMask);
    assert.equal(readSensors(s.evalPoseAt(1200)).irMask,0);
  }
});

test('each wrist flick owns only its own stroke, even after a borrowed interval',async()=>{
  const {m,n}=await example('hold');
  n.slideRelays=[];
  chooseTechnique(n,'flick');
  splitSegment(n,800);splitSegment(n,1600);
  for(const borrow of [false,true]){
    setSegmentIgnored(n,1,borrow);
    const s=play(m,'hybrid');
    assert.ok(readSensors(s.evalPoseAt(400)).padMask);
    for(const t of [600,1200,1800])assert.equal(readSensors(s.evalPoseAt(t)).padMask,0);
    assert.equal(Boolean(readSensors(s.evalPoseAt(1600)).padMask),borrow);
  }
});

test('overlap cannot reach into a borrowed interval across a 10ms handoff',async()=>{
  for(const key of ['hold','slide'])for(const cut of [790,1610]){
    const {m,n}=await example(key);
    splitRelay(n,cut);
    const s=play(m,'hybrid');
    for(let k=96;k<192;k++)assert.equal(readSensors(s.evalPoseAt(k*1000/120)).padMask,0);
  }
});
