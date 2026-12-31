import test from 'node:test';
import assert from 'node:assert/strict';
import {verify} from '../tools/labeler-server.mjs';
import {prefill,loadLabelDocument} from '../labeler/core/prefill.mjs';
import {exportJSONL,importJSONL,splitRelay,validateLabelDocument,verified} from '../labeler/core/schema.mjs';
import {mark} from '../labeler/core/note-edits.mjs';
import {actionLabel,badge} from '../labeler/ui/chart-canvas.mjs';
import {noteReadout} from '../labeler/ui/stage3d-canvas.mjs';
import {partition,changes,restoreDraft,publishedReference,playbackDocument} from '../labeler/ui/site.mjs';

const fixture=()=>prefill({chartText:'bpm 0 150\nbeat 0 4/4\nhold 96..312 0-5\nhold 480..720 8-15\nslide 864 0-4 -> 1056 6-9\ntap 1248 4-7\n  airhold -> 1440'});
function borrowed(n){
  Object.assign(n,{hand:'L',primitive:'PALM_JOIN',subPrimitive:'join',fingers:['L2','L3'],slideRelays:[],
    holdBodyPosture:'wide_palm',ignoreHoldBody:true});
  delete n.primaryFinger;
  mark(n);
  assert(splitRelay(n,(n.ms+n.endMs)/2));
  return n;
}

test('borrowed contact is a sparse HOLD-only flag, never a relay property or a change of geometry',async()=>{
  const s=await fixture(),{doc,parsed}=s;
  const original=structuredClone(doc);
  validateLabelDocument(doc,parsed);
  assert.deepEqual(doc,original);
  const n=borrowed(doc.notes[0]);
  const serialized=JSON.parse(JSON.stringify(doc));
  const copy=await fixture();
  loadLabelDocument(copy,serialized);
  assert.equal(copy.doc.notes[0].ignoreHoldBody,true);
  await verify(serialized,doc.chart.chartKey);
  for(const value of [false,null,1,'true',{}]){
    n.ignoreHoldBody=value;
    assert.throws(()=>validateLabelDocument(doc,parsed),/借按/);
  }
  n.ignoreHoldBody=true;
  n.slideRelays[0].ignoreHoldBody=true;
  assert.throws(()=>validateLabelDocument(doc,parsed),/slideRelays/);
  delete n.slideRelays[0].ignoreHoldBody;
  for(const other of doc.notes.slice(2)){
    other.ignoreHoldBody=true;
    assert.throws(()=>validateLabelDocument(doc,parsed),/借按/);
    await assert.rejects(verify(doc,doc.chart.chartKey),/借按/);
    delete other.ignoreHoldBody;
    const base=other.solverBaseline;
    other.solverBaseline={...base,ignoreHoldBody:true};
    assert.throws(()=>validateLabelDocument(doc,parsed),/借按/);
    other.solverBaseline=base;
  }
  assert.deepEqual(doc.notes[0].solverBaseline,original.notes[0].solverBaseline);
  validateLabelDocument(doc,parsed);
});

test('JSONL preserves approved HOLD overrides, ignores masked ones and resets a missing flag',async()=>{
  const {doc,timeline}=await fixture(),base=structuredClone(doc);
  const a=borrowed(doc.notes[0]),b=borrowed(doc.notes[1]);
  b.verified=false;
  const text=exportJSONL(doc,timeline),rows=text.trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(rows[1].ignore_hold_body,true);
  assert.equal(rows[2].train_mask,0);
  assert(!Object.hasOwn(rows[2],'ignore_hold_body'));
  const result=importJSONL(text,base);
  assert.equal(result.notes[0].ignoreHoldBody,true);
  assert.equal(result.notes[0].holdBodyPosture,a.holdBodyPosture);
  assert.deepEqual(result.notes[0].slideRelays,a.slideRelays);
  assert(!Object.hasOwn(result.notes[1],'ignoreHoldBody'));
  const encode=()=>rows.map(row=>JSON.stringify(row)).join('\n');
  rows[1].ignore_hold_body='true';
  assert.throws(()=>importJSONL(encode(),base),/借按/);
  delete rows[1].ignore_hold_body;
  assert(!Object.hasOwn(importJSONL(encode(),doc).notes[0],'ignoreHoldBody'));
  assert.equal(exportJSONL(doc,timeline,{verifiedOnly:true}).trim().split('\n').length,2);
});

test('draft and shared restoration preserve borrowed contact without inheriting review or overwriting personal edits',async()=>{
  const {doc,parsed}=await fixture(),base=structuredClone(doc),starts=[0,1600,3200,4800,6400];
  const a=borrowed(doc.notes[0]),b=borrowed(doc.notes[1]);
  const before=partition(doc,starts);
  const shared=publishedReference(base,[...before.values()],[],parsed);
  assert.equal(shared.doc.notes[0].ignoreHoldBody,true);
  assert(!verified(shared.doc.notes[0]));
  const playback=playbackDocument(shared.doc,shared.originals);
  assert.equal(playback.notes[0].ignoreHoldBody,true);
  assert(verified(playback.notes[0]));
  const restored=structuredClone(base);
  restoreDraft(restored,[...before.values()],parsed);
  assert.deepEqual(restored.notes[0].slideRelays,a.slideRelays);
  assert.equal(restored.notes[0].ignoreHoldBody,true);
  delete a.ignoreHoldBody;
  const delta=changes(before,partition(doc,starts));
  assert.deepEqual(delta.map(m=>m.measure),[1]);
  restoreDraft(restored,delta,parsed);
  assert(!Object.hasOwn(restored.notes[0],'ignoreHoldBody'));
  assert.equal(restored.notes[0].holdBodyPosture,'wide_palm');
  assert.equal(restored.notes[1].ignoreHoldBody,b.ignoreHoldBody);
  const own=publishedReference(base,[...before.values()],delta,parsed);
  assert(!Object.hasOwn(own.doc.notes[0],'ignoreHoldBody'));
  assert.equal(own.doc.notes[1].ignoreHoldBody,true);
});

test('2D and 3D borrowed labels suppress inactive digits, palm and relay instructions',async()=>{
  const {doc}=await fixture(),n=borrowed(doc.notes[0]);
  for(const width of [10,120])assert.equal(actionLabel(n,width),'借按');
  assert.equal(badge(n),'借按');
  const now=n.slideRelays[1].startMs+1;
  assert.equal(noteReadout(n,now).action,'借按');
  assert.doesNotMatch(noteReadout(n,now).fingers,/[1-5]/);
  delete n.ignoreHoldBody;
  assert.match(badge(n),/宽掌/);
  assert.equal(noteReadout(n,now).hand,'R');
});
