import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {mark,noteTransaction,restoreNotes} from '../labeler/core/note-edits.mjs';
import {splitRelay,validateLabelDocument} from '../labeler/core/schema.mjs';
import {inspector} from '../labeler/ui/inspector.mjs';

async function fixture(t){
  const s=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 96 0-3\ntap 144 8-11\nslide 240 4-7 -> 768 8-11'});
  for(const n of s.doc.notes)Object.assign(n,{hand:'L',fingers:['L2'],primaryFinger:'L2',
    primitive:'INDEP_PRESS',subPrimitive:'press',slideRelays:[]});
  const original={document:globalThis.document,Option:globalThis.Option};
  t.after(()=>Object.assign(globalThis,original));
  const elements=[],history=[];
  globalThis.document={createElement(tag){
    const classes=new Set();
    const el={tag,children:[],append(child){this.children.push(child)},add(){},
      classes,classList:{add:k=>classes.add(k),toggle:(k,v)=>v?classes.add(k):classes.delete(k)}};
    elements.push(el);return el;
  }};
  globalThis.Option=class {};
  const api={mark,pause(){},seek(ms){s.now=ms},
    snapshot:ids=>({ids,notes:ids.map(i=>structuredClone(s.doc.notes[i]))}),
    commit:before=>{history.push(before);render()},
    edit(...args){const tx=noteTransaction(s,api);tx.apply(...args);tx.finish()}};
  const render=inspector({append(){},replaceChildren(){elements.length=0}},s,api);
  const show=(...ids)=>{s.selected=new Set(ids);s.now=s.doc.notes[ids[0]].ms;render()};
  const row=(i,relay=false)=>{
    const el=elements.filter(el=>relay?el.className==='relay-digits':el.classes.has('fingers'))[i];
    return el.children.filter(b=>b.tag==='button').map((b,j)=>{
      b.getBoundingClientRect=()=>({left:j*40,right:j*40+36,top:0,bottom:32});
      return b;
    });
  };
  const undo=()=>{const before=history.pop();restoreNotes(s,before,api.snapshot(before.ids));render()};
  return {s,history,show,row,undo};
}

function drag(buttons,from,to,{cancel=false,shiftKey=false,y=16}={}){
  const b=buttons[from-1],e={button:0,pointerId:1,clientX:(from-1)*40+18,clientY:16,shiftKey};
  b.onpointerdown(e);
  const release={...e,clientX:(to-1)*40+18,clientY:y};
  b.onpointermove(release);
  if(!cancel&&y===16&&from!==to){
    const selected=buttons.map((d,i)=>d.classes.has('digit-preview')?i+1:null).filter(Boolean);
    assert.deepEqual(selected,[1,2,3,4,5].filter(i=>i>=Math.min(from,to)&&i<=Math.max(from,to)));
  }
  if(cancel)b.onpointercancel(release);else b.onpointerup(release);
  b.onlostpointercapture(release);
  b.onclick({...e,detail:1});
}

test('dragging fills skipped digits in either direction and uses one undo for a mixed selection',async t=>{
  const {s,history,show,row,undo}=await fixture(t);
  const [a,b]=s.doc.notes;
  Object.assign(b,{hand:'BOTH',fingers:['L2','R1']});
  const original=structuredClone(s.doc.notes);
  show(0,1);
  drag(row(1),5,2);
  assert.deepEqual(a.fingers,['R2','R3','R4','R5']);
  assert.deepEqual(b.fingers,['L2','R2','R3','R4','R5']);
  assert.equal(a.hand,'R');assert.equal(b.hand,'BOTH');
  assert.equal(history.length,1);
  validateLabelDocument(s.doc,s.parsed);
  undo();assert.deepEqual(s.doc.notes,original);
  drag(row(0),1,3);
  assert.deepEqual(s.doc.notes[0].fingers,['L1','L2','L3']);
  assert.equal(history.length,1);
});

test('taps retain single-press semantics, cancelling or crossing rows never applies a ghost click',async t=>{
  const {s,history,show,row}=await fixture(t);
  show(0);
  drag(row(0),2,4,{cancel:true});
  drag(row(0),2,5,{y:61});
  assert.equal(history.length,0);
  drag(row(0),4,4);
  assert.deepEqual(s.doc.notes[0].fingers,['L4']);
  drag(row(0),1,2,{shiftKey:true});
  assert.deepEqual(s.doc.notes[0].fingers,['L1','L2','L4']);
  row(0)[5].onclick();
  assert.deepEqual(s.doc.notes[0].fingers,['L1','L2','L3','L4','L5']);
  assert.equal(history.length,3);
});

test('touch release works without a browser click and does not double-commit when it arrives',async t=>{
  const {s,history,show,row}=await fixture(t);
  show(0);
  const tap={button:0,pointerType:'touch',pointerId:42,clientX:18,clientY:16};
  const b=row(0)[0];
  b.onpointerdown(tap);b.onpointerup(tap);
  assert.deepEqual(s.doc.notes[0].fingers,['L1']);
  b.onclick({detail:1});
  assert.equal(history.length,1);
  const all=row(0)[5];
  all.onpointerup({...tap,clientX:218});
  assert.deepEqual(s.doc.notes[0].fingers,['L1','L2','L3','L4','L5']);
  all.onclick({detail:1});
  assert.equal(history.length,2);
});

test('drag and select-all on a relay are limited to its hand and segment',async t=>{
  const {s,history,show,row,undo}=await fixture(t);
  const n=s.doc.notes[2];
  splitRelay(n,1850);
  Object.assign(n.slideRelays[1],{hand:'R',fingers:['R1']});
  const original=structuredClone(n);
  show(2);
  drag(row(1,true),2,4);
  assert.deepEqual(n.slideRelays[1].fingers,['R2','R3','R4']);
  assert.deepEqual(n.slideRelays[0],original.slideRelays[0]);
  assert.equal(history.length,1);
  row(1,true)[5].onclick();
  assert.deepEqual(n.slideRelays[1].fingers,['R1','R2','R3','R4','R5']);
  drag(row(0,true),3,1);
  assert.deepEqual(n.fingers,['L1','L2','L3']);
  assert.deepEqual(n.slideRelays[0].fingers,n.fingers);
  assert.equal(history.length,3);
  validateLabelDocument(s.doc,s.parsed);
  undo();undo();undo();assert.deepEqual(s.doc.notes[2],original);
});
