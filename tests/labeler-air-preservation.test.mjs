import assert from 'node:assert/strict';
import test from 'node:test';
import {prefill,loadLabelDocument} from '../labeler/core/prefill.mjs';
import {mark,normalizeAirHands,noteTransaction,restoreNotes,setHand} from '../labeler/core/note-edits.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {partition,restoreDraft} from '../labeler/ui/site.mjs';

// A grounded left hand can keep both ribbons. Raising it to follow the
// attached arrow instead of raising the right hand interrupts the first tick.
const source={chartText:`bpm 0 190
beat 0 4/4
tap 96 5-10
  air up
slide 96 0-15 -> 288 0-15
slide 96 0-15 -> 288 0-15
tap 480 8-9`};
const child=doc=>doc.notes.find(n=>n.kind==='air');
function authored(base){
  const doc=structuredClone(base);
  for(const n of doc.notes){
    if(n.kind==='air'){
      setHand(n,'R');n.fingers=['R3'];n.primaryFinger='R3';
    }else if(n.tick===96){
      setHand(n,'L');
      Object.assign(n,{primitive:'PALM_JOIN',subPrimitive:'join',fingers:['L2','L3'],slideRelays:[]});
    }
    mark(n);
  }
  return doc;
}

test('opening a saved split-hand AIR preserves the hybrid slide ticks and explicit relinking still works',async()=>{
  const s=await prefill(source),saved=authored(s.doc);
  assert.equal(loadLabelDocument(s,JSON.parse(JSON.stringify(saved))),0);
  assert.deepEqual(s.doc,saved);
  const synth=createPoseSynth(s.pc,s.activeNotes,s.timeline,s.doc,'hybrid');
  const judged=createJudgment(s.pc,synth,s.doc);
  const ticks=judged.events.filter(e=>e.kind==='slide'&&e.ordinal===1);
  assert.equal(ticks.length,2);
  assert.ok(ticks.every(e=>e.tier===0&&e.hand==='L'));
  assert.equal(judged.final.counts[0],judged.events.length);
  assert.equal(normalizeAirHands(s.doc.notes,s.airLinks),1);
  assert.equal(child(s.doc).hand,'L');
  assert.equal(child(s.doc).primaryFinger,undefined);
});

test('local and partial web loads preserve both confirmed prefills and unverified edits',async()=>{
  const s=await prefill(source),base=s.doc;
  for(const [origin,verified] of [['solver_prefill',true],['model_prefill',true],['human_edited',false],['human_confirmed',false]]){
    const d=authored(base);
    Object.assign(child(d),{source:origin,verified});
    assert.equal(loadLabelDocument(s,structuredClone(d)),0);
    assert.deepEqual(child(s.doc),child(d));
    const web=structuredClone(base),parts=partition(d,[0,1263,2526]);
    restoreDraft(web,[parts.get(1)],s.parsed);
    assert.deepEqual(child(web),child(d));
  }
  const pending=authored(base);
  Object.assign(child(pending),{source:'model_prefill',verified:false});
  assert.equal(loadLabelDocument(s,pending),1);
  assert.equal(child(s.doc).hand,'L');
});

test('an unrelated edit cannot relink the saved AIR, and undo restores an intentional split',async()=>{
  const s=await prefill(source);
  loadLabelDocument(s,authored(s.doc));
  const air=child(s.doc),before=structuredClone(air),history=[];
  const api={mark,commit:snap=>history.push(snap),
    snapshot:ids=>({ids,notes:ids.map(i=>structuredClone(s.doc.notes[i]))})};
  const edit=(n,change,assignHand=false)=>{
    const tx=noteTransaction(s,api);
    tx.apply(change,true,[n.eventIndex],{assignHand});
    tx.finish();
  };
  edit(s.doc.notes.at(-1),n=>{n.comment='reviewed'});
  assert.deepEqual(air,before);
  const tap=s.doc.notes.find(n=>n.noteId===air.parentId);
  edit(tap,n=>setHand(n,'L'),true);
  assert.equal(air.hand,'L');
  const snapshot=history.pop(),inverse=api.snapshot([...snapshot.ids]);
  assert.equal(restoreNotes(s,snapshot,inverse),0);
  assert.deepEqual(child(s.doc),before);
  restoreNotes(s,inverse,api.snapshot([...inverse.ids]));
  assert.equal(child(s.doc).hand,'L');
});
