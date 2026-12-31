import test from 'node:test';
import assert from 'node:assert/strict';
import {verify} from '../tools/labeler-server.mjs';
import {prefill,loadLabelDocument} from '../labeler/core/prefill.mjs';
import {airborne,exportJSONL,importJSONL,splitRelay,validateLabelDocument,verified} from '../labeler/core/schema.mjs';
import {mark} from '../labeler/core/note-edits.mjs';
import {actionLabel,badge,borrowedAirInk,copyPreset,drawAirTail,noteInk,presetStroke} from '../labeler/ui/chart-canvas.mjs';
import {noteReadout} from '../labeler/ui/stage3d-canvas.mjs';
import {changes,partition,playbackDocument,publishedReference,restoreDraft} from '../labeler/ui/site.mjs';

const fixture=()=>prefill({chartText:[
  'bpm 0 150','beat 0 4/4','tap 96 4-7','  air up','tap 480 8-11','  airhold -> 672',
  'slide 768 0-3 -> 864 4-7','hold 960..1152 12-15','tap 1248 6-9','  air down'
].join('\n')});
function borrow(n){
  mark(n);
  n.ignoreAirMotion=true;
  if(n.kind==='airhold'){
    n.slideRelays=[];
    n.airAction.tailMotion='lower';
    assert(splitRelay(n,(n.ms+n.endMs)/2));
  }
  return n;
}

test('borrowed AIR validates only as an optional true flag on the entire airborne note',async()=>{
  const {doc,parsed}=await fixture(),before=structuredClone(doc);
  validateLabelDocument(doc,parsed);
  assert.deepEqual(doc,before);
  const air=borrow(doc.notes[1]),hold=borrow(doc.notes[3]);
  const saved=JSON.parse(JSON.stringify(doc)),other=await fixture();
  loadLabelDocument(other,saved);
  assert.deepEqual(other.doc.notes[3],hold);
  await verify(saved,doc.chart.chartKey);
  for(const bad of [false,null,0,1,'true',{},[]]){
    air.ignoreAirMotion=bad;
    assert.throws(()=>validateLabelDocument(doc,parsed),/借挥/);
  }
  air.ignoreAirMotion=true;
  hold.slideRelays[1].ignoreAirMotion=true;
  assert.throws(()=>validateLabelDocument(doc,parsed),/slideRelays/);
  delete hold.slideRelays[1].ignoreAirMotion;
  for(const ground of doc.notes.filter(n=>!airborne(n))){
    ground.ignoreAirMotion=true;
    assert.throws(()=>validateLabelDocument(doc,parsed),/借挥/);
    await assert.rejects(verify(doc,doc.chart.chartKey),/借挥/);
    delete ground.ignoreAirMotion;
    const old=ground.solverBaseline;
    ground.solverBaseline={...old,ignoreAirMotion:true};
    assert.throws(()=>validateLabelDocument(doc,parsed),/借挥/);
    ground.solverBaseline=old;
  }
  for(const kind of ['air','airhold','airslide','airaction','crush']){
    const copy=structuredClone(doc);
    copy.notes[1].kind=kind;
    validateLabelDocument(copy);
  }
  validateLabelDocument(doc,parsed);
});

test('AIR JSONL masks unreviewed overrides and preserves the approved relay and tail settings',async()=>{
  const {doc,timeline}=await fixture(),base=structuredClone(doc);
  borrow(doc.notes[1]).verified=false;
  const hold=borrow(doc.notes[3]);
  const text=exportJSONL(doc,timeline),rows=text.trim().split('\n').map(line=>JSON.parse(line));
  const masked=rows[2],kept=rows[4];
  assert.equal(masked.train_mask,0);
  assert(!Object.hasOwn(masked,'ignore_air_motion'));
  assert.equal(kept.ignore_air_motion,true);
  assert.equal(exportJSONL(doc,timeline,{verifiedOnly:true}).trim().split('\n').length,2);
  const restored=importJSONL(text,base);
  assert(!Object.hasOwn(restored.notes[1],'ignoreAirMotion'));
  assert.equal(restored.notes[3].ignoreAirMotion,true);
  assert.deepEqual(restored.notes[3].slideRelays,hold.slideRelays);
  assert.deepEqual(restored.notes[3].airAction,hold.airAction);
  const encode=()=>rows.map(r=>JSON.stringify(r)).join('\n');
  kept.ignore_air_motion=false;
  assert.throws(()=>importJSONL(encode(),base),/借挥/);
  delete kept.ignore_air_motion;
  assert(!Object.hasOwn(importJSONL(encode(),doc).notes[3],'ignoreAirMotion'));
});

test('restoring a partial draft removes a revoked AIR override, shared playback retains its provenance',async()=>{
  const {doc,parsed}=await fixture(),base=structuredClone(doc),starts=[0,1600,3200,4800,6400];
  borrow(doc.notes[1]);
  const hold=borrow(doc.notes[3]),before=partition(doc,starts);
  const shared=publishedReference(base,[...before.values()],[],parsed);
  assert(!verified(shared.doc.notes[3]));
  const play=playbackDocument(shared.doc,shared.originals);
  assert(verified(play.notes[3])&&play.notes[3].ignoreAirMotion);
  assert.deepEqual(play.notes[3].airAction,hold.airAction);
  const copy=structuredClone(base);
  restoreDraft(copy,[...before.values()],parsed);
  assert.deepEqual(copy.notes[3].slideRelays,hold.slideRelays);
  delete hold.ignoreAirMotion;
  const delta=changes(before,partition(doc,starts));
  assert.deepEqual(delta.map(m=>m.measure),[2]);
  restoreDraft(copy,delta,parsed);
  assert.equal(copy.notes[1].ignoreAirMotion,true);
  assert(!Object.hasOwn(copy.notes[3],'ignoreAirMotion'));
  const own=publishedReference(base,[...before.values()],delta,parsed);
  assert(!Object.hasOwn(own.doc.notes[3],'ignoreAirMotion'));
  assert.equal(own.doc.notes[1].ignoreAirMotion,true);
});

test('a borrowed brush cannot apply the flag to ground notes and a normal air preset removes it',async()=>{
  const s=await fixture(),notes=s.doc.notes;
  const brush=source=>presetStroke(s,{mark,commit(){},
    snapshot:ids=>({ids,notes:ids.map(i=>structuredClone(notes[i]))})},copyPreset(source));
  const air=borrow(notes[1]),stroke=brush(air);
  const before=structuredClone(notes);
  for(const i of [0,3,4,5])stroke.touch(i);
  stroke.finish();
  for(const i of [0,4,5])assert.deepEqual(notes[i],before[i]);
  assert.deepEqual(notes[3].airAction,before[3].airAction);
  assert.equal(notes[3].hand,before[3].hand);
  assert.equal(notes[3].ignoreAirMotion,true);
  const normal=brush(notes[7]);
  normal.touch(3);normal.finish();
  assert(!Object.hasOwn(notes[3],'ignoreAirMotion'));
  validateLabelDocument(s.doc,s.parsed);
});

test('borrowed AIR labels and tail use the shared infrared color without a false downward stroke',async()=>{
  const {doc}=await fixture(),hold=borrow(doc.notes[3]),snapshot=structuredClone(hold);
  assert.equal(badge(hold),'借挥');
  assert.equal(actionLabel(hold,180),'借挥');
  assert.equal(noteInk({},hold,0,40),borrowedAirInk);
  const at=hold.slideRelays[1].startMs+1,readout=noteReadout(hold,at);
  assert.equal(readout.action,'借挥');
  assert.match(readout.side,/红外/);
  const labels=[];
  const c=new Proxy({fillText:t=>labels.push(t)},{get:(o,k)=>o[k]??(()=>{})});
  const tail={n:hold,xL:20,xR:80,y:90};
  drawAirTail(c,tail,{doc,selected:new Set()});
  assert.deepEqual(labels,['借挥']);
  assert(tail.badgeBox);
  assert.deepEqual(hold,snapshot);
  delete hold.ignoreAirMotion;
  assert.equal(noteReadout(hold,at).hand,hold.slideRelays[1].hand);
});
