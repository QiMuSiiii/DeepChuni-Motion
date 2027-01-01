import test from 'node:test';
import assert from 'node:assert/strict';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {onDeck} from '../air-physics/air-sensor-refined.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {propose} from '../labeler/core/hybrid.mjs';
import {splitRelay,validRelays} from '../labeler/core/schema.mjs';

const fixture=(...lines)=>prefill({chartText:['bpm 0 150','beat 0 4/4',...lines].join('\n')});
const predict=(ctx,rows)=>propose(ctx.doc,ctx.parsed,rows).doc.notes;
const grip=hand=>[hand,'press','4',false];
const keep=['L','join','23',true];
const opposite=h=>h==='L'?'R':'L';
function seedRelay(n,ms){
  n.slideRelays=[];
  assert(splitRelay(n,ms));
  n.solverBaseline={...n.solverBaseline,slideRelays:structuredClone(n.slideRelays)};
  assert(validRelays(n));
}

for(const hand of ['L','R']){
  const other=opposite(hand),near=hand==='L'?'0-2':'13-15',far=hand==='L'?'13-15':'0-2';
  test(hand+' a new grip can follow a crossing slide without inheriting an idle solver swap',async()=>{
    const ctx=await fixture('slide 96 '+near+' -> 576 '+far);
    seedRelay(ctx.doc.notes[0],1200);
    const saved=structuredClone(ctx.doc);
    const [n]=predict(ctx,[grip(hand)]);
    assert.deepEqual(n.slideRelays,[]);
    assert.deepEqual(n.fingers,[hand+'4']);
    assert.deepEqual(n.solverBaseline,saved.notes[0].solverBaseline);
    assert.deepEqual(ctx.doc,saved);
    assert.deepEqual(predict(ctx,[keep]),saved.notes);
    assert.throws(()=>propose({...ctx.doc,notes:[n]},ctx.parsed,[grip(hand)]));
  });
  test(hand+' a free hand can accept and return a held note, mirroring the current grip',async()=>{
    const ctx=await fixture('hold 96..576 '+near,'tap 288 '+far,'tap 432 '+far);
    seedRelay(ctx.doc.notes[0],1000);
    const [n]=predict(ctx,[grip(hand),grip(hand),grip(other)]);
    assert(validRelays(n));
    assert.deepEqual(n.slideRelays.map(s=>s.fingers),[[hand+'4'],[other+'4'],[hand+'4']]);
    assert(n.slideRelays.every(s=>s.subPrimitive==='press'&&s.endMs>s.startMs));
    assert.equal(n.slideRelays[1].startMs,1000);
    assert(n.slideRelays[2].startMs>ctx.doc.notes[1].ms);
    assert(n.slideRelays[2].startMs<=ctx.doc.notes[2].ms);
  });
  test(hand+' the same digit cannot hold across a gap and strike a separate key',async()=>{
    const ctx=await fixture('hold 96..576 '+near,'tap 288 '+(hand==='L'?'6-7':'8-9'));
    const {doc}=propose(ctx.doc,ctx.parsed,[grip(hand),grip(hand)]);
    const [hold,tap]=doc.notes;
    assert.deepEqual(hold.slideRelays.map(s=>s.hand),[hand,other]);
    const pose=createPoseSynth(ctx.pc,ctx.activeNotes,ctx.timeline,doc,'hybrid',{previewProposals:true}).evalPoseAt(tap.ms);
    assert([tap,hold].every(n=>pose[n===tap?hand:other].fingers.some(f=>onDeck(f)&&f.tip.x>=n.l&&f.tip.x<n.r+1)));
  });
  test(hand+' a reachable chord does not require a relay, and two occupied hands cannot swap',async()=>{
    const ctx=await fixture('slide 96 '+near+' -> 576 '+near,'tap 288 '+far,'tap 288 '+far);
    seedRelay(ctx.doc.notes[0],1100);
    const [n]=predict(ctx,[grip(hand),grip(hand),grip(other)]);
    assert.deepEqual(n.slideRelays,[]);
    const chord=await fixture('hold 96..576 '+near,'tap 288 '+(hand==='L'?'3-5':'10-12'));
    seedRelay(chord.doc.notes[0],1100);
    assert.deepEqual(predict(chord,[grip(hand),grip(hand)])[0].slideRelays,[]);
  });
  test(hand+' a sustained AIR covering a later strike blocks its hand across sampling offsets',async()=>{
    const ctx=await fixture('slide 96 '+near+' -> 576 '+near,'tap 191 '+far,'  airhold -> 492','tap 288 '+far);
    const [n]=predict(ctx,[grip(hand),grip(other),[other,'air_hold','23',false],grip(hand)]);
    assert.deepEqual(n.slideRelays,[]);
  });
  test(hand+' a pending strike inside the landing window prevents a short-lived handoff',async()=>{
    const ctx=await fixture('hold 96..576 '+near,'tap 288 '+far,'tap 296 '+far);
    const [n]=predict(ctx,[grip(hand),grip(hand),grip(other)]);
    assert.deepEqual(n.slideRelays,[]);
  });
  test(hand+' a separate AIR can free the holder without rewriting the airborne hand',async()=>{
    const ctx=await fixture('hold 96..576 '+near,'tap 288 '+near,'  air up');
    const [n,,air]=predict(ctx,[grip(hand),grip(hand),[hand,'air_wave','23',false]]);
    assert.deepEqual(n.slideRelays.map(s=>s.hand),[hand,other]);
    assert.equal(air.hand,hand);
    assert.equal(air.subPrimitive,'air_wave');
  });
}
test('diverging slides sharing one head keep the local branch regardless of input order',async()=>{
  const a='slide 96 6-9 -> 576 0-2',b='slide 96 6-9 -> 576 13-15';
  for(const lines of [[a,b],[b,a]]){
    const ctx=await fixture(...lines);
    for(const hand of ['L','R']){
      const notes=predict(ctx,[grip(hand),grip(hand)]);
      for(const n of notes){
        const path=ctx.activeNotes[n.eventIndex].nodes;
        const natural=path.at(-1).l<8?'L':'R';
        assert.equal(n.slideRelays.at(-1)?.hand??n.hand,natural);
        assert(validRelays(n));
      }
    }
  }
});
