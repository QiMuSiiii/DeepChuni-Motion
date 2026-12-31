import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {mark,noteTransaction} from '../labeler/core/note-edits.mjs';
import {exportJSONL,importJSONL,validateLabelDocument,splitRelay} from '../labeler/core/schema.mjs';
import {copyPreset,presetStroke} from '../labeler/ui/chart-canvas.mjs';
import {command} from '../labeler/ui/inspector.mjs';
import {partition,changes,restoreDraft} from '../labeler/ui/site.mjs';

const fixture=()=>prefill({chartText:'bpm 0 150\nbeat 0 4/4\nslide 96 0-5 -> 312 8-10\nslide 480 2-7 -> 720 10-13\ntap 864 1-3'});

test('slide positions allow both edges, reject absolute conflicts and stay on the complete slide',async()=>{
  const {doc,parsed}=await fixture();
  const legacy=structuredClone(doc),[slide,,tap]=doc.notes;
  validateLabelDocument(doc,parsed);
  assert.deepEqual(doc,legacy);
  for(const value of [0,.375,1,null]){
    slide.slidePosition=value;
    validateLabelDocument(doc,parsed);
  }
  for(const bad of [-.001,1.001,'0.5',false,NaN,Infinity]){
    slide.slidePosition=bad;
    assert.throws(()=>validateLabelDocument(doc,parsed),/条内位置/);
  }
  slide.slidePosition=0;
  slide.contactX=0;
  assert.throws(()=>validateLabelDocument(doc,parsed),/条内位置/);
  slide.contactX=null;
  tap.slidePosition=.5;
  assert.throws(()=>validateLabelDocument(doc,parsed),/条内位置/);
  delete tap.slidePosition;
  slide.slideRelays=[];
  assert(splitRelay(slide,(slide.ms+slide.endMs)/2));
  validateLabelDocument(doc,parsed);
  slide.slideRelays[1].slidePosition=.5;
  assert.throws(()=>validateLabelDocument(doc,parsed),/slideRelays/);
});

test('JSONL round-trips only approved fractions and legacy files restore automatic placement',async()=>{
  const {doc,timeline}=await fixture(),base=structuredClone(doc);
  mark(doc.notes[0]);
  doc.notes[1].slidePosition=.4;
  for(const value of [0,.625,1]){
    doc.notes[0].slidePosition=value;
    const text=exportJSONL(doc,timeline),rows=text.trim().split('\n').map(line=>JSON.parse(line));
    assert.equal(rows[1].slide_position,value);
    assert.equal(rows[2].slide_position,null);
    assert.equal(importJSONL(text,base).notes[0].slidePosition,value);
    delete rows[1].slide_position;
    assert.equal(importJSONL(rows.map(r=>JSON.stringify(r)).join('\n'),doc).notes[0].slidePosition,undefined);
  }
});

test('partial drafts restore explicit zero, null and a missing fraction without touching other measures',async()=>{
  const {doc,parsed}=await fixture(),[a,b]=doc.notes,starts=[0,1600,3200,4800];
  mark(a);mark(b);
  a.slidePosition=0;b.slidePosition=.75;
  const initial=partition(doc,starts);
  const restored=structuredClone(doc);
  restored.notes[0].slidePosition=1;
  restoreDraft(restored,[initial.get(1)],parsed);
  assert.equal(restored.notes[0].slidePosition,0);
  a.slidePosition=null;
  const delta=changes(initial,partition(doc,starts));
  assert.deepEqual(delta.map(m=>m.measure),[1]);
  restoreDraft(restored,delta,parsed);
  assert.equal(restored.notes[0].slidePosition,null);
  restored.notes[0].slidePosition=1;
  delete delta[0].notes[0].slidePosition;
  restoreDraft(restored,delta,parsed);
  assert.equal(restored.notes[0].slidePosition,undefined);
  assert.equal(restored.notes[1].slidePosition,.75);
});

test('pasting and editing retain only the applicable position and reset clears it',async()=>{
  const s=await fixture(),[a,b,tap]=s.doc.notes;
  s.selected=new Set([1]);
  const api={snapshot:ids=>({ids,notes:ids.map(i=>structuredClone(s.doc.notes[i]))}),commit(){},mark,edit(...args){
    const tx=noteTransaction(s,api);
    tx.apply(...args);tx.finish();
  }};
  a.slidePosition=0;b.contactX=6;
  const stroke=presetStroke(s,api,copyPreset(a));
  stroke.touch(1);stroke.touch(2);stroke.finish();
  assert.equal(b.slidePosition,0);assert.equal(b.contactX,null);
  assert.equal(tap.slidePosition,undefined);
  api.edit(n=>{n.contactX=0});
  assert.equal(b.slidePosition,undefined);assert.equal(b.contactX,0);
  api.edit(n=>{n.slidePosition=1});
  assert.equal(b.slidePosition,1);assert.equal(b.contactX,null);
  command(s,api,'reset');
  assert.equal(b.slidePosition??null,null);
  assert.equal(b.contactX,null);
  validateLabelDocument(s.doc,s.parsed);
});
