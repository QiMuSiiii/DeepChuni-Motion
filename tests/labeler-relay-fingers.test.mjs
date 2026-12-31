import test from 'node:test';
import assert from 'node:assert/strict';
import {inspector} from '../labeler/ui/inspector.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {mark,noteTransaction,restoreNotes} from '../labeler/core/note-edits.mjs';
import {splitRelay,validateLabelDocument} from '../labeler/core/schema.mjs';

async function fixture(t){
  const s=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\nslide 96 0-15 -> 768 6-7\nslide 96 0-15 -> 768 8-9'});
  const [left,right]=s.doc.notes;
  for(const n of s.doc.notes){
    Object.assign(n,{hand:'L',fingers:['L2','L3'],primaryFinger:'L2',slideRelays:[],primitive:'PALM_JOIN',subPrimitive:'join'});
    if(n===right)splitRelay(n,1100);
    splitRelay(n,2100);
    const h=n===left?'L':'R';
    Object.assign(n.slideRelays.at(-1),{hand:h,fingers:[h+'2']});
  }
  const original={document:globalThis.document,Option:globalThis.Option};
  t.after(()=>Object.assign(globalThis,original));
  const elements=[],history=[];
  globalThis.document={createElement(tag){
    const classes=new Set();
    const el={tag,append(){},add(){},classList:{add:key=>classes.add(key),toggle:(key,value)=>value?classes.add(key):classes.delete(key)},classes};
    elements.push(el);return el;
  }};
  globalThis.Option=class {};
  const api={mark,pause(){},seek(ms){s.now=ms;render.updateSegment?.()},
    snapshot:ids=>({ids,notes:ids.map(i=>structuredClone(s.doc.notes[i]))}),
    commit:snapshot=>{history.push(snapshot);render()},
    edit(...args){const tx=noteTransaction(s,api);tx.apply(...args);tx.finish()}};
  const render=inspector({replaceChildren(){elements.length=0},append(){}},s,api);
  const pick=title=>elements.find(el=>el.title===title);
  const show=n=>{s.selected=new Set([n.eventIndex]);s.now=n.ms;render()};
  return {s,left,right,api,history,pick,show,elements};
}

test('relay digit picks one exact interval of stacked slides and supports a single undo',async t=>{
  const {s,left,right,api,history,pick,show,elements}=await fixture(t);
  const original=structuredClone(s.doc.notes);
  show(left);
  pick('第 2 段 · 左手只用拇指').onclick();
  assert.deepEqual(left.slideRelays[1].fingers,['L1']);
  assert.deepEqual(left.slideRelays[0],original[0].slideRelays[0]);
  assert.deepEqual(left.fingers,['L2','L3']);
  assert.equal(left.primaryFinger,'L2');
  assert.deepEqual(right,original[1]);
  assert(s.now>2100&&s.now<left.endMs);
  assert.equal(elements.filter(el=>el.classes.has('current')).length,1);
  assert.equal(history.length,1);
  pick('第 2 段 · 左手只用拇指').onclick();
  assert.equal(history.length,1,'an identical digit cannot consume an undo');
  validateLabelDocument(s.doc,s.parsed);
  restoreNotes(s,history.pop(),api.snapshot([0]));
  assert.deepEqual(s.doc.notes,original);
  show(right);
  pick('第 3 段 · 右手只用拇指').onclick();
  assert.deepEqual(right.slideRelays.at(-1).fingers,['R1']);
  assert.deepEqual(right.slideRelays.slice(0,2),original[1].slideRelays.slice(0,2));
  validateLabelDocument(s.doc,s.parsed);
});

test('locating a segment is read-only, first segment mirrors the head, BOTH preserves the other hand',async t=>{
  const {s,right,history,pick,show,elements}=await fixture(t);
  const tail=right.slideRelays.at(-1);
  Object.assign(tail,{hand:'BOTH',fingers:['L2','L3','R4','R5']});
  show(right);
  const rows=elements.filter(el=>el.className==='relay-card');
  assert(rows[0].classes.has('current'));
  pick('定位到第 3 段 · L2 L3 R4 R5').onclick();
  assert(!rows[0].classes.has('current')&&rows[2].classes.has('current'));
  assert(s.now>tail.startMs&&s.now<tail.endMs);
  assert.equal(history.length,0);
  pick('第 3 段 · 右手只用拇指').onclick();
  assert.deepEqual(tail.fingers,['L2','L3','R1']);
  pick('第 1 段 · 左手只用拇指').onclick();
  assert.deepEqual(right.slideRelays[0].fingers,['L1']);
  assert.deepEqual(right.fingers,['L1']);
  assert.equal(right.primaryFinger,undefined);
  assert.deepEqual(tail.fingers,['L2','L3','R1']);
  assert.equal(history.length,2);
  validateLabelDocument(s.doc,s.parsed);
});
