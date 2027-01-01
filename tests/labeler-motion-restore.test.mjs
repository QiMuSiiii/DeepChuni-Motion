import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {readSensors} from '../labeler/core/arcade-sensors.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {splitSegment,splitRelay} from '../labeler/core/schema.mjs';
import {dt,HZ,IR,onDeck} from '../air-physics/air-sensor-refined.mjs';
import {limits} from '../runtime/v2/motion-limits.mjs';
import {playbackDocument} from '../labeler/ui/site.mjs';
import {motionReference,labelState} from '../training/hybrid-data.mjs';

const create=body=>prefill({chartText:'bpm 0 180\nbeat 0 4/4\n'+body});
const play=(c,d=c.doc)=>createPoseSynth(c.pc,c.activeNotes,c.timeline,d,'hybrid');
const mark=(n,hand,op,digits)=>Object.assign(n,{hand,source:'human_edited',verified:true,slideRelays:[],
  primitive:op==='sweep'?'SWEEP_BLADE':'PALM_JOIN',subPrimitive:op,fingers:[...digits].map(i=>hand+i)});

test('overlapping palms separate their contact rows, including the interpolated palm area',async()=>{
  const c=await create('hold 96..384 0-15\nhold 96..384 0-15');
  for(const [i,n] of c.doc.notes.entries())mark(n,i?'R':'L','palm','2345');
  const s=play(c);
  for(let k=48;k<=138;k++){
    const p=s.evalPoseAt(k*dt),a=readSensors(p);
    assert.ok(a.L.padMask&&a.R.padMask);
    assert.equal(a.L.padMask&0xaaaaaaaa,0);
    assert.equal(a.R.padMask&0x55555555,0);
    assert.equal(p.L.fingers.filter(onDeck).length,4);
    assert.equal(p.R.fingers.filter(onDeck).length,4);
  }
  assert.ok(!diagnose(c.pc,c.activeNotes,c.doc,s).some(e=>e.code==='HAND_COLLISION'));
  for(const n of c.doc.notes)n.row='both';
  const f=readSensors(play(c).evalPoseAt(900));
  assert.ok(f.L.padMask&f.R.padMask);
});

test('the approved training reference preserves cuts, borrowed segments, dual thumbs and solver contacts',async()=>{
  const c=await create('slide 96 0-5 -> 384 8-13\ntap 250 6-9\ntap 540 1-3');
  const d=structuredClone(c.doc),[n,a,keep]=d.notes;
  mark(n,'L','join','23');mark(a,'BOTH','join','1');a.fingers=['L1','R1'];
  assert(splitRelay(n,700));assert(splitSegment(n,930));
  n.slideRelays[1].ignoreMotion=true;
  n.slideRelays[2].row='lower';n.slideRelays[2].fingers=['R4'];
  n.slidePosition=.75;
  const s=play(c,d);
  assert.throws(()=>motionReference(d,c.doc,c.parsed,s),/complete review/);
  keep.verified=true;
  const before=structuredClone(d);
  const {playback:restored}=motionReference(d,c.doc,c.parsed,play(c,playbackDocument(d)));
  assert.deepEqual(restored.notes[0].slideRelays,n.slideRelays);
  assert.equal(restored.notes[0].slidePosition,.75);
  assert.deepEqual(restored.notes[1].fingers,a.fingers);
  assert.equal(restored.notes[2].verified,false);
  assert.equal(labelState(keep),'keep');
  const round=play(c,restored);
  for(let k=0;k<s.count;k++){
    assert.deepEqual(readSensors(round.evalPoseAt(k*dt)),readSensors(s.evalPoseAt(k*dt)));
  }
  assert.deepEqual(d,before);
});

test('a rapid continuous sweep budgets both the turnaround and the release',async()=>{
  const c=await create([12,9,6,3,0,3,6,9,12].map((x,i)=>'tap '+(96+i*10)+' '+x+'-'+(x+3)).join('\n'));
  for(const n of c.doc.notes){mark(n,'R','sweep','23');n.gestureGroupId='sweep'}
  const s=play(c);
  const start=Math.round(c.doc.notes[0].ms/dt),end=Math.round(c.doc.notes.at(-1).ms/dt);
  for(let k=start;k<=end;k++){
    const w=s.sample('R',k*dt,k),prev=s.sample('R',(k-1)*dt,k-1);
    assert(Math.abs(w.x-prev.x)*IR.pitch*HZ<=limits.x);
    assert(s.evalPoseAt(k*dt).R.fingers.some(onDeck));
  }
  assert.deepEqual(diagnose(c.pc,c.activeNotes,c.doc,s).filter(e=>e.code==='RAPID_REV'),[]);
});
