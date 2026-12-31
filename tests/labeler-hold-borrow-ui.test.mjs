import assert from 'node:assert/strict';
import test from 'node:test';
import {inspector,command} from '../labeler/ui/inspector.mjs';
import {copyPreset,presetStroke} from '../labeler/ui/chart-canvas.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {mark,noteTransaction,restoreNotes} from '../labeler/core/note-edits.mjs';
import {splitRelay,validateLabelDocument} from '../labeler/core/schema.mjs';

async function setup(t){
  const s=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\nhold 96..384 0-3\n'+
    'tap 144 5-7\nslide 192 8-11 -> 384 4-7\nhold 288..480 12-15'});
  const first=s.doc.notes[0];
  Object.assign(first,{hand:'L',fingers:['L2','L3'],primaryFinger:'L2',
    primitive:'PALM_JOIN',subPrimitive:'join',holdBodyPosture:'wide_palm',slideRelays:[],contactX:2});
  splitRelay(first,1100);
  const before={document:globalThis.document,Option:globalThis.Option};
  t.after(()=>Object.assign(globalThis,before));
  const elements=[],history=[];
  globalThis.document={createElement(tag){
    const el={tag,append(){},add(){},classList:{add(){},toggle(){}},setAttribute(k,v){this[k]=v}};
    elements.push(el);return el;
  }};
  globalThis.Option=class {};
  const api={mark,pause(){},
    snapshot:ids=>({ids,notes:ids.map(i=>structuredClone(s.doc.notes[i]))}),
    commit:before=>{history.push(before);render()},
    edit(...args){const tx=noteTransaction(s,api);tx.apply(...args);tx.finish()}};
  const render=inspector({append(){},replaceChildren(){elements.length=0}},s,api);
  const select=(...ids)=>{s.selected=new Set(ids);s.now=s.doc.notes[ids[0]].ms;render()};
  const toggle=()=>elements.find(e=>e.textContent==='忽略 HOLD 动作');
  const hint=()=>elements.find(e=>e.id==='borrowHint')?.textContent;
  return {s,api,history,select,toggle,hint};
}

test('HOLD action can be ignored and restored without losing its original grip or relay',async t=>{
  const {s,api,select,history,toggle,hint}=await setup(t);
  select(0);
  const expected=structuredClone(s.doc.notes),n=s.doc.notes[0];
  assert.equal(toggle()['aria-pressed'],'false');
  assert.match(hint(),/保留判定，复用其他触点/);
  toggle().onclick();
  assert.equal(toggle()['aria-pressed'],'true');
  assert.match(hint(),/恢复后转掌生效/);
  mark(expected[0]);
  assert.deepEqual(n,{...expected[0],ignoreHoldBody:true});
  command(s,api,'t');
  assert.equal(history.length,1);
  toggle().onclick();
  assert.deepEqual(s.doc.notes,expected);
  assert(!Object.hasOwn(n,'ignoreHoldBody'));
  assert.equal(history.length,2);
  validateLabelDocument(s.doc,s.parsed);
});

test('mixed selection enables only remaining HOLDs, supports single undo and clears the flag on reset',async t=>{
  const {s,api,select,history,toggle}=await setup(t);
  select(1,2);
  assert.equal(toggle(),undefined);
  command(s,api,'ignoreHoldBody');
  assert.equal(history.length,0);
  select(0,1,2,3);
  const clean=structuredClone(s.doc.notes);
  toggle().onclick();
  assert.equal(history.length,1);
  assert.deepEqual(history[0].ids,[0,3]);
  assert.deepEqual(s.doc.notes.slice(1,3),clean.slice(1,3));
  for(const id of [0,3])assert.equal(s.doc.notes[id].ignoreHoldBody,true);
  restoreNotes(s,history.pop(),api.snapshot([0,3]));
  assert.deepEqual(s.doc.notes,clean);
  s.doc.notes[0].ignoreHoldBody=true;
  select(0,1,2,3);
  assert.equal(toggle()['aria-pressed'],'mixed');
  toggle().onclick();
  assert.deepEqual(history.at(-1).ids,[3]);
  assert.equal(s.doc.notes[0].verified,false);
  assert.equal(toggle()['aria-pressed'],'true');
  command(s,api,'reset');
  for(const n of s.doc.notes)assert(!Object.hasOwn(n,'ignoreHoldBody'));
  validateLabelDocument(s.doc,s.parsed);
});

test('copying the toggle across a mixed selection transfers the flag only to HOLDs',async t=>{
  const {s,api,select,history,toggle}=await setup(t);
  select(0);
  const brush=()=>{
    const stroke=presetStroke(s,api,copyPreset(s.doc.notes[0]));
    for(const id of [1,2,3])stroke.touch(id);
    stroke.finish();
  };
  toggle().onclick();brush();
  assert.deepEqual(s.doc.notes.map(n=>n.ignoreHoldBody),[true,undefined,undefined,true]);
  assert.equal(history.length,2);
  validateLabelDocument(s.doc,s.parsed);
  toggle().onclick();brush();
  assert.equal(history.length,4);
  for(const n of s.doc.notes)assert(!Object.hasOwn(n,'ignoreHoldBody'));
  validateLabelDocument(s.doc,s.parsed);
});
