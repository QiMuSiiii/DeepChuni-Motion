import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {mark,restoreNotes,setHand} from '../labeler/core/note-edits.mjs';
import {splitRelay,validateLabelDocument,verified} from '../labeler/core/schema.mjs';
import {applyQuick,quickActions} from '../labeler/ui/quick-actions.mjs';

async function fixture(chart){
  const s=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\n'+chart});
  const notes=s.doc.notes,history=[];
  s.selected=new Set(notes.map(n=>n.eventIndex).reverse());
  const api={mark,snapshot:ids=>({ids,notes:ids.map(i=>structuredClone(notes[i]))}),commit:snapshot=>history.push(snapshot)};
  return {s,notes,api,history};
}

test('quick alternation counts beats in time order, keeps doubles together and skips long heads and AIR',async()=>{
  const {s,notes,api,history}=await fixture('mine 48 0-1\ntap 96 0-3\ntap 96 4-7 ex up\n  air up\nhold 120..144 12-15\ntap 192 6-9\nflick 216 8-10\ntap 264 10-13\n  airhold -> 400');
  const taps=notes.filter(n=>n.kind==='tap'),air=notes.find(n=>n.kind==='air');
  setHand(air,'R');
  setHand(taps.find(n=>n.noteId===air.parentId),'R');
  const old=structuredClone(notes);
  assert.equal(applyQuick(s,api,'L','alternate'),4);
  assert.equal(history.length,1);
  assert.deepEqual(taps.map(n=>n.hand),['L','L','R','L']);
  assert.deepEqual(taps.map(n=>n.subPrimitive),['palm','palm','join','join']);
  assert(taps.every(verified));
  assert.equal(air.hand,'L');
  assert.equal(air.verified,false);
  assert.deepEqual(air.airAction,old[air.eventIndex].airAction);
  for(const n of notes)if(!['tap','air'].includes(n.kind))assert.deepEqual(n,old[n.eventIndex]);
  validateLabelDocument(s.doc,s.parsed);
  restoreNotes(s,history[0],api.snapshot([...history[0].ids]));
  assert.deepEqual(notes,old);
  applyQuick(s,api,'R','alternate');
  assert.deepEqual(notes.filter(n=>n.kind==='tap').map(n=>n.hand),['R','R','L','R']);
});

test('quick presets respect the AIR link preference and do not rewrite a later relay',async()=>{
  const {s,notes,api}=await fixture('tap 96 1-2\n  air up\nslide 192 3-4 -> 672 13-14');
  const air=notes.find(n=>n.kind==='air'),slide=notes.find(n=>n.kind==='slide');
  s.view={tapAirSameHand:false};
  setHand(air,'L');
  slide.slideRelays=[];
  assert(splitRelay(slide,(slide.ms+slide.endMs)/2));
  const old=structuredClone(notes);
  assert.equal(applyQuick(s,api,'R','swipe'),2);
  assert.deepEqual(air,old[air.eventIndex]);
  assert.equal(slide.subPrimitive,'glide');
  assert.equal(slide.slideRelays[0].hand,'R');
  assert.deepEqual(slide.fingers,['R2','R3']);
  assert.deepEqual(slide.slideRelays.slice(1),old[slide.eventIndex].slideRelays.slice(1));
  assert.deepEqual(slide.solverBaseline,old[slide.eventIndex].solverBaseline);
  validateLabelDocument(s.doc,s.parsed);
});

test('FLICK is never finger-pressed, real sweeps stay grouped and disjoint sections stay apart',async()=>{
  const {s,notes,api,history}=await fixture('tap 96 0-1\ntap 108 2-3 ex up\ntap 120 4-5\ntap 240 8-9\nflick 288 12-15');
  const flick=notes.at(-1);
  applyQuick(s,api,'R','swipe');
  const stroke=notes[0].gestureGroupId;
  assert(stroke);
  assert(notes.slice(0,3).every(n=>n.gestureGroupId===stroke));
  assert.notEqual(notes[3].gestureGroupId,stroke);
  assert.equal(flick.subPrimitive,'flick');
  assert.deepEqual(flick.fingers,['R2','R3']);
  s.selected=new Set([flick.eventIndex]);
  for(const command of ['press','thumb','ring','alternate','unknown'])assert.equal(applyQuick(s,api,'L',command),0);
  assert.equal(history.length,1);
  assert.equal(applyQuick(s,api,'R','rub'),1);
  assert.equal(flick.subPrimitive,'rub_protect');
  assert.deepEqual(flick.fingers,['R2','R3']);
  applyQuick(s,api,'L','palm');
  assert.equal(flick.subPrimitive,'palm_flick');
  assert.deepEqual(flick.fingers,['L1','L2','L3','L4','L5']);
  s.selected=new Set([0,1]);
  applyQuick(s,api,'R','rub');
  assert.deepEqual(notes.slice(0,2).map(n=>n.subPrimitive),['rub_protect','rub_ex']);
  applyQuick(s,api,'R','press');
  assert(notes.slice(0,2).every(n=>n.fingers.join()==='R2'&&!n.gestureGroupId));
  validateLabelDocument(s.doc,s.parsed);
});

test('thumb and ring apply a single press to ground heads without rewriting the next handoff or flick',async()=>{
  const {s,notes,api,history}=await fixture('tap 96 1-2\nhold 144..168 8-9\nslide 192 3-4 -> 672 13-14\nflick 288 12-15');
  const slide=notes.find(n=>n.kind==='slide');
  slide.slideRelays=[];
  assert(splitRelay(slide,(slide.ms+slide.endMs)/2));
  const old=structuredClone(notes);
  for(const [h,action,digit] of [['R','ring',4],['L','thumb',1],['L','ring',4],['R','thumb',1]]){
    assert.equal(applyQuick(s,api,h,action),3);
    for(const n of notes.slice(0,3)){
      assert.equal(n.hand,h);assert.equal(n.primitive,'INDEP_PRESS');
      assert.equal(n.subPrimitive,'press');assert.deepEqual(n.fingers,[h+digit]);
    }
    assert.deepEqual(slide.slideRelays[0].fingers,[h+digit]);
    assert.deepEqual(slide.slideRelays[1],old[slide.eventIndex].slideRelays[1]);
    assert.deepEqual(notes.at(-1),old.at(-1));
    validateLabelDocument(s.doc,s.parsed);
  }
  assert.equal(history.length,4);
});

test('quick action controls optionally advance single edits once, never selections or anchors',async t=>{
  const {s,api,history}=await fixture('tap 96 1-2\ntap 192 5-6');
  const elements=[];
  function mock(){
    const el={classList:{add(){},toggle(){}},dataset:{},setAttribute(){},append(){}};
    elements.push(el);return el;
  }
  const original=globalThis.document;
  t.after(()=>{if(original===undefined)delete globalThis.document;else globalThis.document=original});
  globalThis.document={createElement:mock};
  let next=0;
  const panel=quickActions(mock(),s,api,{next:()=>++next});
  const toggle=elements.find(e=>e.className==='qa-auto'),join=elements.find(e=>e.dataset.quick==='join');
  if(!panel.autoNext)toggle.onclick();
  join.onclick();
  assert.equal(next,0);
  s.selected=new Set([0]);panel.render();join.onclick();
  assert.equal(next,1);
  toggle.onclick();join.onclick();
  assert.equal(next,1);
  for(const [key,shift,finger] of [['i',false,'L1'],['o',true,'R4'],['o',false,'L4'],['i',true,'R1']]){
    panel.shortcut(key,shift);
    assert.deepEqual(s.doc.notes[0].fingers,[finger]);
  }
  s.anchor='wrist';panel.render();
  panel.shortcut('i',false);
  assert(join.disabled);
  assert.equal(applyQuick(s,api,'L','join'),0);
  assert.equal(history.length,7);
});

test('quick alternation rejects a far chord atomically and sweep does not bridge an unselected red key',async()=>{
  const {s,notes,api,history}=await fixture('tap 96 0-1\ntap 96 14-15\ntap 192 4-5\ntap 204 6-7\ntap 216 8-9');
  const initial=structuredClone(notes);
  assert.equal(applyQuick(s,api,'R','alternate'),0);
  assert.deepEqual(notes,initial);
  assert.equal(history.length,0);
  s.selected=new Set([2,4]);
  assert.equal(applyQuick(s,api,'L','swipe'),2);
  assert.notEqual(notes[2].gestureGroupId,notes[4].gestureGroupId);
  assert.deepEqual(notes[3],initial[3]);
});
