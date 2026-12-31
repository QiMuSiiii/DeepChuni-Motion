import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {statistics,validateLabelDocument} from '../labeler/core/schema.mjs';
import {confirmReviewThrough,reviewThroughTarget,restoreNotes,setHand} from '../labeler/core/note-edits.mjs';
import {partition,changes,batches,restoreDraft} from '../labeler/ui/site.mjs';

function history(s){
  const undo=[];
  const snapshot=ids=>({ids,notes:ids.map(i=>structuredClone(s.doc.notes[i]))});
  function restore(before){
    const reverse=snapshot([...before.ids]);
    assert.equal(restoreNotes(s,before,reverse),0);
    return reverse;
  }
  return {undo,snapshot,restore,commit:before=>undo.push(before)};
}

test('prefix review confirms only the viewed measures as one reversible edit',async()=>{
  const chartText='bpm 0 150\nbeat 0 4/4\ntap 96 0-3\ntap 144 4-7\ntap 192 8-11\ntap 240 12-15\n'+
    'slide 480 2-5 -> 720 9-12\ntap 864 4-6\n  air up';
  const s=await prefill({chartText});
  const [solver,manual,ambiguous,done,model,tap,air]=s.doc.notes;
  Object.assign(manual,{source:'human_edited',verified:false,comment:'保留指法'});
  Object.assign(ambiguous,{ambiguous:true,comment:'先跳过'});
  done.verified=true;
  model.source='model_prefill';
  // Undo must not relink the untouched pair beyond the review boundary.
  setHand(tap,'L');setHand(air,'R');
  s.selected=new Set([tap.eventIndex,air.eventIndex]);
  const original=structuredClone(s.doc),api=history(s);
  const target=reviewThroughTarget(s.doc.notes,1);
  assert.deepEqual(target,{ids:[0,1,4],measures:new Set([1,2]),reviewed:1,ambiguous:1,edited:1});
  assert.deepEqual(s.doc,original,'preview and cancel have no side effects');
  assert.throws(()=>confirmReviewThrough(s,api,undefined),RangeError);
  assert.equal(confirmReviewThrough(s,api,1),3);
  assert.equal(confirmReviewThrough(s,api,1),0);
  assert.equal(api.undo.length,1);
  assert.deepEqual([solver.source,manual.source,model.source],['human_confirmed','human_edited','human_confirmed']);
  assert.equal(statistics(s.doc).verifiedCount,4);
  const expected=structuredClone(original);
  for(const i of [0,1,4]){
    expected.notes[i].verified=true;
    if(i!==1)expected.notes[i].source='human_confirmed';
  }
  assert.deepEqual(s.doc,expected);
  const redo=api.restore(api.undo.pop());
  assert.deepEqual(s.doc,original);
  api.restore(redo);
  assert.deepEqual(s.doc,expected);
  validateLabelDocument(s.doc,s.parsed);
  const starts=[0,1600,3200,4800],parts=partition(s.doc,starts);
  assert.deepEqual([...parts.keys()],[1,2]);
  const next=await prefill({chartText});
  restoreDraft(next.doc,[...parts.values()],next.parsed);
  assert.deepEqual(next.doc.notes.slice(0,5),s.doc.notes.slice(0,5));
});

test('long prefix uses existing per-account measure batches and keeps later edits intact',async()=>{
  const s=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 96 0-3'});
  const starts=Array.from({length:76},(_,i)=>1600*i);
  s.doc.notes=Array.from({length:1500},(_,i)=>({
    ...s.doc.notes[0],noteId:i,eventIndex:i,measureIndex:Math.floor(i/20),ms:i*80,endMs:i*80,
    comment:i===1499?'后面已留备注':''
  }));
  const saved=partition(s.doc,starts),api=history(s);
  assert.equal(confirmReviewThrough(s,api,71),1440);
  const next=partition(s.doc,starts);
  const chunks=batches(changes(saved,next));
  assert.ok(chunks.length>2);
  assert.deepEqual(chunks.flat().map(row=>row.measure),Array.from({length:72},(_,i)=>i+1));
  for(const chunk of chunks){
    assert.ok(chunk.length<=32);
    assert.ok(chunk.reduce((n,m)=>n+m.notes.length,0)<=768);
    assert.ok(Buffer.byteLength(JSON.stringify(chunk))<256*1024);
  }
  assert.deepEqual(saved.get(75),next.get(75));
  api.restore(api.undo[0]);
  assert.deepEqual(partition(s.doc,starts),saved);
});
