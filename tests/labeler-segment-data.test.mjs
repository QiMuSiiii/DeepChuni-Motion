import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill,loadLabelDocument} from '../labeler/core/prefill.mjs';
import {exportJSONL,importJSONL,mergeSegment,segmentAt,segmentIgnored,setAllSegmentsIgnored,
  setSegmentIgnored,splitRelay,splitSegment,sustained,validateLabelDocument} from '../labeler/core/schema.mjs';
import {airHandLinks,mark,normalizeAirHands,noteTransaction,restoreNotes,setHand} from '../labeler/core/note-edits.mjs';
import {moveRelay} from '../labeler/core/relays.mjs';
import {verify} from '../tools/labeler-server.mjs';

const fixture=()=>prefill({chartText:[
  'bpm 0 150','beat 0 4/4','hold 96..288 0-3','slide 384 0-3 -> 576 8-11',
  'tap 672 4-7','  airhold -> 864','tap 960 6-8','  airslide h4 -> 1152 2-4 h5',
  'tap 1248 0-2','  air up'
].join('\n')});
const flags=n=>n.slideRelays.map(s=>segmentIgnored(n,s));

test('same-hand cuts keep gestures and exact ownership, while relay cuts switch hands',async()=>{
  const {doc,parsed}=await fixture();
  for(const n of doc.notes){
    const old=structuredClone(n);
    for(const t of [n.ms,n.endMs,NaN,Infinity,undefined,String(n.ms+1)])assert.equal(splitSegment(n,t),false);
    assert.deepEqual(n,old);
    if(!sustained(n))continue;
    const cut=n.ms+123.456,first=n.hand;
    assert(splitSegment(n,cut));
    const [a,b]=n.slideRelays;
    assert.deepEqual({...b,startMs:a.startMs,endMs:a.endMs,handoffMode:null},a);
    assert.notEqual(a.fingers,b.fingers);
    assert.equal(splitSegment(n,cut),false);
    assert.equal(segmentAt(n,n.ms-1),undefined);
    assert.equal(segmentAt(n,n.ms),a);
    assert.equal(segmentAt(n,cut),b);
    assert.equal(segmentAt(n,n.endMs),b);
    assert.equal(segmentAt(n,n.endMs+.01),undefined);
    assert(setSegmentIgnored(n,1,true));
    assert(splitRelay(n,cut+100));
    assert.notEqual(n.slideRelays[2].hand,first);
    assert.deepEqual(flags(n),[false,true,true]);
    assert(moveRelay(n,1,cut+5));
    assert.equal(segmentAt(n,cut),a);
    assert.equal(segmentAt(n,cut+5),b);
    assert.deepEqual(n.solverBaseline,old.solverBaseline);
  }
  validateLabelDocument(doc,parsed);
});

test('one exception to a legacy whole-note override keeps every other segment ignored',async()=>{
  const {doc,parsed}=await fixture();
  for(const n of doc.notes.filter(sustained)){
    assert(setAllSegmentsIgnored(n,true));
    assert(splitSegment(n,n.ms+200));
    assert(splitSegment(n,n.ms+500));
    assert.deepEqual(flags(n),[true,true,true]);
    const copy=structuredClone(n);
    for(const index of [-1,3,NaN,1.5])assert.equal(setSegmentIgnored(n,index,false),false);
    assert.equal(setSegmentIgnored(n,1,true),false);
    assert.deepEqual(n,copy);
    assert(setSegmentIgnored(n,1,false));
    assert(!n.ignoreHoldBody&&!n.ignoreAirMotion);
    assert.deepEqual(flags(n),[true,false,true]);
    assert(splitSegment(n,n.ms+100));
    assert.deepEqual(flags(n),[true,true,false,true]);
    assert(mergeSegment(n,2));
    assert.deepEqual(flags(n),[true,true,true]);
    assert(setAllSegmentsIgnored(n,false));
    assert.deepEqual(flags(n),[false,false,false]);
    assert(setAllSegmentsIgnored(n,true));
    assert.deepEqual(flags(n),[true,true,true]);
  }
  const arrow=doc.notes.at(-1);
  assert(setAllSegmentsIgnored(arrow,true)&&arrow.ignoreAirMotion);
  assert(setAllSegmentsIgnored(arrow,false)&&!arrow.ignoreAirMotion);
  assert(!setAllSegmentsIgnored(doc.notes.at(-2),true));
  validateLabelDocument(doc,parsed);
});

test('deleting the first segment adopts the next grip, retaining the last SLIDE override',async()=>{
  const {doc,parsed}=await fixture(),n=doc.notes[1];
  assert(splitRelay(n,n.ms+300));
  const b=n.slideRelays[1];
  Object.assign(b,{primitive:'INDEP_PRESS',subPrimitive:'press',row:'lower',fingers:[b.hand+'4'],ignoreMotion:true});
  n.primaryFinger=n.fingers[0];
  assert(mergeSegment(n,0));
  assert.equal(n.primaryFinger,undefined);
  assert.deepEqual(n.fingers,b.fingers);
  assert.notEqual(n.fingers,b.fingers);
  assert.equal(n.row,'lower');
  assert.equal(n.subPrimitive,'press');
  assert.equal(b.handoffMode,null);
  assert.deepEqual(flags(n),[true]);
  assert(!mergeSegment(n,0));
  validateLabelDocument(doc,parsed);
});

test('verified segment flags round-trip through JSON and JSONL, masked rows leak no relays',async()=>{
  const {doc,parsed,timeline}=await fixture(),base=structuredClone(doc);
  for(const n of doc.notes.filter(sustained)){
    assert(splitSegment(n,n.ms+333));
    n.slideRelays[0].ignoreMotion=false;
    assert(setSegmentIgnored(n,1,true));
    mark(n);
  }
  const saved=JSON.parse(JSON.stringify(doc)),copy=await fixture();
  loadLabelDocument(copy,saved);
  await verify(saved,doc.chart.chartKey);
  const restored=importJSONL(exportJSONL(doc,timeline),base);
  for(const n of doc.notes.filter(sustained)){
    assert.deepEqual(copy.doc.notes[n.eventIndex].slideRelays,n.slideRelays);
    assert.deepEqual(restored.notes[n.eventIndex].slideRelays,n.slideRelays);
  }
  const n=doc.notes[1];
  n.verified=false;
  const rows=exportJSONL(doc,timeline).trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(rows.find(r=>r.note_id===n.noteId).slide_relays,[]);
  n.verified=true;
  for(const bad of [null,1,0,'false',[],{}]){
    n.slideRelays[0].ignoreMotion=bad;
    assert.throws(()=>validateLabelDocument(doc,parsed),/slideRelays/);
    assert.throws(()=>importJSONL(exportJSONL(doc,timeline),base),/slideRelays/);
  }
  n.slideRelays[0].ignoreMotion=false;
  n.ignoreMotion=true;
  assert.throws(()=>validateLabelDocument(doc,parsed),/ignoreMotion/);
  delete n.ignoreMotion;
  n.solverBaseline={...n.solverBaseline,slideRelays:structuredClone(n.slideRelays)};
  n.solverBaseline.slideRelays[0].ignoreMotion=1;
  assert.throws(()=>validateLabelDocument(doc,parsed),/solverBaseline/);
});

test('undo and redo restore mixed segment choices and whole-note flags as one edit',async()=>{
  const s=await fixture(),ids=s.doc.notes.filter(sustained).map(n=>n.eventIndex);
  const history=[],api={mark,snapshot:indices=>({ids:[...indices],notes:indices.map(i=>structuredClone(s.doc.notes[i]))}),
    commit:entry=>history.push(entry)};
  s.doc.notes[0].ignoreHoldBody=true;
  const original=structuredClone(s.doc.notes),tx=noteTransaction(s,api);
  tx.apply(n=>splitSegment(n,n.ms+225),true,ids);
  tx.apply(n=>setSegmentIgnored(n,1,!n.ignoreHoldBody),true,ids);
  tx.finish();
  assert.equal(history.length,1);
  const edited=structuredClone(s.doc.notes),redo=api.snapshot(ids);
  restoreNotes(s,history[0],redo);
  assert.deepEqual(s.doc.notes,original);
  restoreNotes(s,redo,api.snapshot(ids));
  assert.deepEqual(s.doc.notes,edited);
  validateLabelDocument(s.doc,s.parsed);
});

test('an ignored AIR HOLD head does not relink its hand when aligning simultaneous holds',async()=>{
  const {doc}=await fixture(),n=doc.notes[3],parent=doc.notes[2];
  setHand(n,parent.hand==='L'?'R':'L');
  splitSegment(n,n.ms+300);
  const links=airHandLinks(doc.notes,{includeSameTimeHolds:true});
  setSegmentIgnored(n,0,true);
  normalizeAirHands(doc.notes,links);
  assert.notEqual(n.hand,parent.hand);
  setSegmentIgnored(n,0,false);
  setSegmentIgnored(n,1,true);
  normalizeAirHands(doc.notes,links);
  assert.equal(n.hand,parent.hand);
  assert.deepEqual(flags(n),[false,true]);
});
