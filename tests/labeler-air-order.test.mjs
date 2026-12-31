import test from 'node:test';
import assert from 'node:assert/strict';
import {dt} from '../air-physics/air-sensor-refined.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {createSensorStream,spanMask} from '../labeler/core/arcade-sensors.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';

// All arrows and pads use one hand. The shared IR stream can also see
// the other hand, so a perfect chart grade is not proof of stroke order.
async function check(lines,{bpm=150,down=false,up=false,edit=()=>{}}){
  for(const h of ['L','R']){
    const chartText=['bpm 0 '+bpm,'beat 0 4/4',...lines].join('\n').replaceAll('@',h==='L'?'4-7':'8-11');
    const m=await prefill({chartText});
    for(const n of m.doc.notes){
      Object.assign(n,{hand:h,fingers:[h+'2',h+'3'],slideRelays:[],source:'human_edited',verified:true});
      if(n.kind==='flick')Object.assign(n,{primitive:'SWEEP_BLADE',subPrimitive:'flick'});
      if(['tap','hold','slide'].includes(n.kind))Object.assign(n,{primitive:'PALM_JOIN',subPrimitive:'join'});
      edit(n);
    }
    const before=structuredClone(m.doc);
    const pad=m.doc.notes.find(n=>n.tick===192&&['tap','flick'].includes(n.kind));
    const k=Math.round(pad.ms/dt),last=pad.kind==='flick'?5:0;
    for(const mode of ['hybrid','annotations_only']){
      const s=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
      const {frame}=createSensorStream(s),at=i=>frame(k+i)[h];
      const label=[h,mode,bpm,lines.join(' / ')].join(' ');
      assert.equal(at(-1).padMask,0,label);
      assert.ok(at(0).padMask&frame(k).pressedMask&spanMask(pad.l,pad.r+1),label);
      for(let i=0;i<=last;i++)assert.ok(at(i).padMask&&!at(i).irMask,label+' grounded '+i);
      const raised=Array.from({length:16},(_,i)=>i+1);
      assert.equal(raised.some(i=>at(-i).irMask!==0),down,label+' before contact');
      assert.equal(raised.some(i=>at(last+i).irMask!==0),up,label+' after release');
      if(down)assert.ok(at(-6).z>at(-1).z&&at(-1).z>at(0).z,label+' descending');
      if(up)assert.ok(at(last+6).z>at(last).z,label+' ascending');
      const j=createJudgment(m.pc,s,m.doc),head=j.events.find(e=>e.noteId===pad.noteId);
      assert.equal(head.q,k,label);
      if(last)assert.ok(head.slideQ>k&&head.slideQ<=k+last,label+' travel');
      assert.deepEqual(j.final.counts,[m.pc.totalCombo,0,0,0],label);
      assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,s).filter(e=>e.severity==='error'),[],label);
      assert.deepEqual(m.doc,before);
    }
  }
}

for(const pad of ['tap','flick']){
  test(pad+' keeps the attached chart direction after editing the gesture',async()=>{
    for(const arrow of ['up','down'])for(const gesture of ['wave',null,arrow==='down'?'raise':'lower']){
      await check([pad+' 192 @','  air '+arrow],{down:arrow==='down',up:arrow==='up',edit:n=>{
        if(n.kind!=='air')return;
        if(gesture)n.airAction.motion=gesture;
        else Object.assign(n,{airAction:null,primitive:'PALM_JOIN',subPrimitive:'join'});
      }});
    }
  });
  test('a DOWN reaches '+pad+' at the end of an explicitly sustained AIR HOLD',async()=>{
    await check(['tap 96 @','  airhold -> 192',pad+' 192 @','  air down'],{down:true,edit:n=>{
      if(n.kind==='airhold')n.airAction.tailMotion='hold';
    }});
  });
}

test('a short ground tail leaves time for DOWN, the full FLICK, then a new AIR HOLD',async()=>{
  for(const bpm of [239,239.9])for(const parent of ['slide 96 @ -> 192 @','hold 96..192 @'])
    await check([parent,'  air down','flick 192 @','  airhold -> 288'],{bpm,down:true,up:true});
});

test('a hand inside AIR HOLD returns to the board for the full FLICK before raising again',async()=>{
  await check(['tap 96 @','  airhold -> 384','flick 192 @','  air up'],{down:true,up:true});
});

test('an incompatible slide blocks a tap-linked rise without erasing either judgment',async()=>{
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\nslide 96 0-3 -> 384 0-3\ntap 192 11-14\n  air up'});
  for(const n of m.doc.notes){
    Object.assign(n,{hand:'L',slideRelays:[],fingers:['L2','L3'],verified:true,source:'human_edited'});
    if(n.kind!=='air')Object.assign(n,{primitive:'PALM_JOIN',subPrimitive:'join'});
  }
  const doc=structuredClone(m.doc);
  for(const mode of ['hybrid','annotations_only']){
    const s=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
    const issue=diagnose(m.pc,m.activeNotes,m.doc,s).find(e=>e.code==='AIR_GROUND_BLOCKED');
    assert.deepEqual(issue.noteIds,[1,2]);
    const events=createJudgment(m.pc,s,m.doc).events;
    assert.deepEqual(events.filter(e=>e.noteId!==0).map(e=>e.tier),[3,3]);
    assert.ok(events.filter(e=>!e.noteId).every(e=>e.tier===0));
    assert.deepEqual(m.doc,doc);
  }
});

test('the hand leaves a wide ribbon, presses both keys, then raises',async()=>{
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\nslide 96 0-5 -> 192 0-5\ntap 192 8-11\n  air up\ntap 192 12-15\n  air up'});
  for(const n of m.doc.notes){
    Object.assign(n,{hand:'R',slideRelays:[],fingers:['R2','R3'],verified:true,source:'human_edited'});
    if(n.kind==='tap')Object.assign(n,{primitive:'INDEP_PRESS',subPrimitive:'press',fingers:[n.l===8?'R2':'R4']});
    if(n.kind==='slide')Object.assign(n,{primitive:'PALM_JOIN',subPrimitive:'join'});
  }
  for(const mode of ['hybrid','annotations_only']){
    const s=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
    const events=createJudgment(m.pc,s,m.doc).events;
    assert.ok(events.every(e=>e.tier===0));
    const taps=events.filter(e=>e.kind==='tap'),waves=events.filter(e=>e.role==='wave');
    assert.equal(taps.length,2);
    assert.equal(waves.length,2);
    assert.equal(taps[0].q,taps[1].q);
    assert.ok(waves.every(e=>e.q>taps[1].q));
    assert.ok(!diagnose(m.pc,m.activeNotes,m.doc,s).some(e=>e.code==='FINGER_SPAN_OVERFLOW'));
  }
});
