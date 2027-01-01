import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {mark,setHand} from '../labeler/core/note-edits.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createSensorStream} from '../labeler/core/arcade-sensors.mjs';
import {publishedReference,partition,playbackDocument,restoreDraft} from '../labeler/ui/site.mjs';

const chartText='bpm 0 150\nbeat 0 4/4\ntap 96 0-3\n  air up\ntap 240 10-13\ntap 480 4-7';
const starts=[0,1600,3200];
async function fixture(){
  const m=await prefill({chartText});
  const doc=structuredClone(m.doc),[tap,air,accepted]=doc.notes;
  setHand(tap,'R');mark(tap);
  setHand(air,'L');mark(air);
  setHand(accepted,'L');
  doc.wristAnchors.L.push({id:'ref',ms:460,x:7,zCm:3,deckV:.5,interp:'linear',verified:true,groupId:null,comment:''});
  const rows=[...partition(doc,starts,{includeAll:true}).values()];
  return {m,doc,rows};
}

test('hybrid preview preserves the author’s motion but exports no private comments or review credit',async()=>{
  const {m,doc,rows}=await fixture();
  rows[0].notes[0].comment='PRIVATE';
  rows[0].notes[1].airAction.ownerId='PRIVATE';
  rows[0].wristAnchors.L[0].comment='PRIVATE';
  const ref=publishedReference(m.doc,rows,[],m.parsed);
  assert.equal(ref.doc.stats.verifiedCount,0);
  assert.equal(ref.doc.stats.humanEditedCount,0);
  assert.equal(partition(ref.doc,starts,ref).size,0);
  assert(!JSON.stringify(ref.doc).includes('PRIVATE'));
  assert.equal(ref.doc.notes[2].hand,'L','accepted prefill is also shown');
  const playback=playbackDocument(ref.doc,ref.originals);
  assert.equal(playback.notes[0].verified,true);
  assert.equal(playback.notes[2].source,'solver_prefill');
  const stream=d=>createSensorStream(createPoseSynth(m.pc,m.activeNotes,m.timeline,d,'hybrid'));
  const a=stream(doc),b=stream(playback);
  assert.equal(a.maxFrame,b.maxFrame);
  for(let k=0;k<=a.maxFrame;k++){
    const p=a.frame(k),q=b.frame(k);
    assert.deepEqual([p.padMask,p.irMask],[q.padMask,q.irMask],'frame '+k);
  }
});

test('reviewing unchanged solver notes preserves every hybrid contact for owners and viewers',async()=>{
  const {m,doc}=await fixture();
  const before=structuredClone(doc);
  for(const n of doc.notes)n.verified=true;
  const rows=[...partition(doc,starts).values()];
  const owner=structuredClone(m.doc),accepted=restoreDraft(owner,rows,m.parsed);
  const viewer=publishedReference(m.doc,rows,[],m.parsed);
  assert.equal(accepted.size,0,'the completed draft has no unreviewed prefills');
  const local=playbackDocument(owner,null,accepted);
  const shared=playbackDocument(viewer.doc,viewer.originals);
  for(const playback of [local,shared]){
    assert.equal(playback.notes[0].verified,true,'an authored action retains its priority');
    assert.equal(playback.notes[2].source,'solver_prefill');
    assert.equal(playback.notes[2].verified,false,'only the playback copy leaves the solver in control');
  }
  assert.equal(owner.stats.verifiedCount,owner.notes.length);
  assert.deepEqual([...partition(owner,starts).values()],rows,'all approval flags remain saved');
  assert.equal(viewer.doc.stats.verifiedCount,0);
  assert.equal(partition(viewer.doc,starts,viewer).size,0);
  const trace=d=>{
    const stream=createSensorStream(createPoseSynth(m.pc,m.activeNotes,m.timeline,d,'hybrid'));
    return Array.from({length:stream.maxFrame+1},(_,k)=>{
      const {padMask,irMask,pressedMask}=stream.frame(k);
      return [padMask,irMask,pressedMask];
    });
  };
  const reference=trace(before);
  assert.deepEqual(trace(local),reference);
  assert.deepEqual(trace(shared),reference);
});

test('reviewed model proposals stay active and ordinary projects keep the zero-copy path',async()=>{
  const {doc}=await fixture();
  assert.equal(playbackDocument(doc),doc);
  Object.assign(doc.notes[2],{source:'model_prefill',verified:true});
  doc.notes[3].verified=true;
  const playback=playbackDocument(doc);
  assert.equal(playback.notes[2].verified,true);
  assert.equal(playback.notes[3].verified,false);
  assert.equal(doc.notes[3].verified,true);
});

test('one personal edit to a published measure remains sparse, with personal rows restored first in priority',async t=>{
  const {m,rows}=await fixture(),writes=[],notices=[];
  const win={addEventListener(){}},elements={};
  let mine=[],shared=rows;
  const env={location:{pathname:'/motion/index.html'},window:win,parent:win,setInterval(){},
    document:{body:{classList:{add(){}}},querySelectorAll:()=>[],addEventListener(){},
      getElementById:id=>elements[id]??={closest:()=>({}),querySelector:()=>({}),replaceChildren(...items){this.children=items}},
      createElement:()=>({dataset:{},setAttribute(){}})},
    fetch:async(path,opts)=>{
      if(opts.method==='PUT'){
        const body=JSON.parse(opts.body);writes.push(body);mine=body.measures;
        return Response.json({ok:true,revision:body.baseRevision+1,measures:[1,2]});
      }
      if(path.includes('/shared?'))return shared?Response.json({ok:true,measures:shared}):new Response('',{status:503});
      if(path.includes('/coverage?'))return Response.json({ok:true,measures:[1,2]});
      if(path.includes('/draft?'))return Response.json({ok:true,revision:writes.length,ownerId:'me',measures:mine});
      throw Error('Unexpected endpoint');
    }};
  for(const [key,value] of Object.entries(env)){
    const before=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
    t.after(()=>{if(before)Object.defineProperty(globalThis,key,before);else delete globalThis[key]});
  }
  const {siteWorkspace}=await import('../labeler/ui/site.mjs?published');
  const state={view:{tapAirSameHand:true}};
  const site=siteWorkspace(state,{},{toast:message=>notices.push(message)});
  async function open(){
    const ctx={...m,doc:structuredClone(m.doc)};
    const saved=await site.open(ctx,{measureStartsMs:starts});
    Object.assign(state,ctx);
    return saved;
  }
  assert.equal(await open(),false);
  assert.match(elements.sharedTotal.textContent,/已发布手法/);
  assert.equal(elements.sectionStrip.children[0].dataset.state,'shared');
  await site.persist(state.doc);
  assert.equal(writes.length,0);
  const tap=state.doc.notes[0];
  setHand(tap,'L');mark(tap);
  assert.equal(site.playback(state.doc).notes[0].hand,'L');
  await site.persist(state.doc);
  assert.equal(writes.length,1);
  assert.deepEqual(writes[0].measures.map(m=>m.notes.map(n=>n.noteId)),[[tap.noteId]]);
  assert.deepEqual(writes[0].measures[0].wristAnchors,{L:[],R:[]});
  assert.equal(await open(),true);
  assert.equal(state.doc.notes[0].hand,'L');
  assert.equal(state.doc.stats.verifiedCount,1);
  assert.equal(elements.sectionStrip.children[0].dataset.state,'mine');
  assert.equal(elements.sectionStrip.children[1].dataset.state,'shared');
  await site.persist(state.doc);
  assert.equal(writes.length,1);
  shared=null;
  await open();
  assert.match(site.origin,/未载入/);
  assert.equal(notices.length,1);
  assert.equal(state.doc.notes[0].hand,'L');
  assert.equal(state.doc.wristAnchors.L.length,0);
  shared=[];
  await open();
  assert.equal(site.origin,'');
  assert.equal(state.doc.stats.verifiedCount,1);
});
