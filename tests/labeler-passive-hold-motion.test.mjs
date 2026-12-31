import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {setHand,syncFirst} from '../labeler/core/note-edits.mjs';
import {dt} from '../air-physics/air-sensor-refined.mjs';

const play=(m,mode)=>createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
for(const mode of ['hybrid','annotations_only']){
  test(mode+': passive HOLD lets the adjacent grip do the work, retaining actual judgment ticks',async()=>{
    const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\nhold 96..480 0-15\nslide 96 0-2 -> 480 1-3'});
    const hold=m.doc.notes.find(n=>n.kind==='hold'),slide=m.doc.notes.find(n=>n.kind==='slide');
    for(const n of [hold,slide]){
      setHand(n,'L');n.verified=true;n.source='human_edited';
      Object.assign(n,{primitive:'PALM_JOIN',subPrimitive:'join',fingers:['L2','L3']});
      syncFirst(n);
    }
    hold.holdBodyPosture='wide_palm';
    const before=structuredClone(hold);
    hold.ignoreHoldBody=true;
    const s=play(m,mode),k=Math.round((hold.ms+hold.endMs)/2/dt);
    const down=s.tracks.L.tips.filter(p=>p.note[k]);
    assert.ok(down.length&&down.every(p=>p.note[k].noteId===slide.noteId&&p.x[k]<4));
    const j=createJudgment(m.pc,s,m.doc);
    const ticks=j.events.filter(e=>e.noteId===hold.noteId);
    assert.ok(ticks.length>1&&ticks.every(e=>e.tier===0));
    delete hold.ignoreHoldBody;
    assert.deepEqual(hold,before);
    const restored=play(m,mode);
    assert.ok(restored.tracks.L.tips.some(p=>p.note[k]?.noteId===hold.noteId)||restored.tracks.L.holds[k]);
  });
  test(mode+': ignoring an uncovered HOLD cannot hide misses or revive raw solver touches',async()=>{
    const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\nhold 96..480 2-5'});
    const n=m.doc.notes[0];
    const baseline=play(m,'solver_only');
    n.ignoreHoldBody=true;
    const s=play(m,mode),j=createJudgment(m.pc,s,m.doc);
    assert.ok(j.events.length>1&&j.events.every(e=>e.tier===3));
    assert.equal(j.events.length,createJudgment(m.pc,baseline,m.doc).events.length);
    assert.deepEqual(createJudgment(m.pc,play(m,'solver_only'),m.doc).final.counts,
      createJudgment(m.pc,baseline,m.doc).final.counts);
    assert.ok(!diagnose(m.pc,m.activeNotes,m.doc,s).some(e=>e.code==='FINGER_SPAN_OVERFLOW'));
  });
}
