import test from 'node:test';
import assert from 'node:assert/strict';
import {dt,onDeck} from '../air-physics/air-sensor-refined.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {mark,setHand,syncFirst} from '../labeler/core/note-edits.mjs';
import {chooseTechnique} from '../labeler/ui/inspector.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';

async function fixture(lines,action='r',hand='R'){
  const m=await prefill({chartText:['bpm 0 175','beat 0 4/4',...lines].join('\n')});
  for(const n of m.doc.notes){
    setHand(n,hand);mark(n);n.gestureGroupId=null;
    chooseTechnique(n,n.kind==='air'?'air_wave':action);syncFirst(n);
  }
  return m;
}
const make=(m,mode='hybrid')=>createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
function checkDeck(m,s,h){
  const a=Math.round(m.doc.notes[0].ms/dt),b=Math.round(m.doc.notes.at(-1).endMs/dt);
  for(let k=a;k<=b;k++)assert(s.evalPoseAt(k*dt)[h].fingers.some(onDeck),'no touch at '+k);
}

for(const h of ['L','R']){
  test(h+' continuous rub re-enters a sensor on each TAP/ExTAP without lifting',async()=>{
    for(const strip of ['7-7','6-9','0-15']){
      const m=await fixture(Array.from({length:6},(_,i)=>'tap '+(96+i*24)+' '+strip+(i%2?' ex up':'')),'r',h);
      for(const mode of ['annotations_only','hybrid']){
        const s=make(m,mode);
        checkDeck(m,s,h);
        assert.deepEqual(createJudgment(m.pc,s,m.doc).final.counts,[6,0,0,0]);
      }
    }
  });
  test(h+' long tails, fresh HOLD heads and mixed FLICK phrases stay on the deck',async()=>{
    for(const lines of [
      ['slide 96 4-5 -> 128 8-9','slide 144 9-10 -> 176 3-4'],
      ['hold 96..128 4-5','hold 144..176 4-5'],
      ['tap 96 4-5','flick 112 6-7','tap 128 8-9'],
      ['tap 96 2-3','tap 112 4-5','slide 128 6-7 -> 176 11-12','tap 192 11-12']
    ])for(const action of ['s','r']){
      const m=await fixture(lines,action,h),s=make(m);
      checkDeck(m,s,h);
      assert.ok(createJudgment(m.pc,s,m.doc).events.every(e=>e.tier<=1),lines.join(' '));
    }
  });
}

test('a real AIR, intervening ground action, mine or a long return can break contact',async()=>{
  for(const lines of [
    ['tap 96 1-3','  air up','tap 144 4-6'],
    ['tap 96 1-3','mine 120 4-5','tap 144 6-8'],
    ['tap 96 1-3','tap 216 6-8'],
    ['tap 96 1-3','tap 120 4-5','tap 144 6-8']
  ]){
    const m=await fixture(lines,'s');
    for(const n of m.doc.notes)n.gestureGroupId='same-stroke';
    if(m.doc.notes[1].kind==='tap'&&m.doc.notes.length===3)chooseTechnique(m.doc.notes[1],'press');
    const s=make(m);
    const k=Math.round(m.doc.notes[0].ms/dt)+6;
    assert.ok(!s.evalPoseAt(k*dt).R.fingers.some(onDeck),lines.join(' '));
  }
});
