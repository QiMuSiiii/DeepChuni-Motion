import {test} from 'node:test';
import assert from 'node:assert/strict';
import {partition,changes,batches,restoreDraft} from '../labeler/ui/site.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {mark,noteTransaction,setHand} from '../labeler/core/note-edits.mjs';
import {command} from '../labeler/ui/inspector.mjs';

test('a complete imported draft retains unreviewed siblings without uploading ordinary prefills',async t=>{
 const chartText='bpm 0 150\nbeat 0 4/4\ntap 96 1-4\n  air up\ntap 192 4-7\ntap 240 8-9\ntap 480 8-9';
 const imported=await prefill({chartText}),source={measureStartsMs:[0,1600,3200]};
 const [tap,air]=imported.doc.notes;
 setHand(tap,'L');setHand(air,'R');air.source='model_prefill';
 const initial=structuredClone(imported.doc);
 assert.equal(partition(initial,source.measureStartsMs).size,0);
 const all=partition(imported.doc,source.measureStartsMs,{includeAll:true});
 assert.deepEqual(imported.doc,initial);
 assert.equal(all.size,2);
 assert.deepEqual(all.get(1).notes.map(n=>n.source),['solver_prefill','model_prefill','solver_prefill','solver_prefill']);

 const elements={},writes=[],win={addEventListener(){}};
 let own=[...all.values()];
 const globals={location:{pathname:'/motion/index.html'},window:win,parent:win,setInterval(){},
  document:{body:{classList:{add(){}}},querySelectorAll:()=>[],addEventListener(){},
   getElementById:id=>elements[id]??={closest:()=>({}),querySelector:()=>({}),replaceChildren(...nodes){this.children=nodes}},
   createElement:()=>({dataset:{},setAttribute(){}})},
  fetch:async(path,init)=>{
   if(init.method==='PUT'){
    const data=JSON.parse(init.body);
    writes.push(data);
    return Response.json({ok:true,revision:data.baseRevision+1,measures:[1,2]});
   }
   if(path.includes('/coverage?'))return Response.json({ok:true,measures:[1,2]});
   return Response.json({ok:true,revision:own.length?1:0,ownerId:'owner',measures:own});
  }};
 for(const [key,value] of Object.entries(globals)){
  const before=Object.getOwnPropertyDescriptor(globalThis,key);
  Object.defineProperty(globalThis,key,{configurable:true,writable:true,value});
  t.after(()=>{if(before)Object.defineProperty(globalThis,key,before);else delete globalThis[key]});
 }
 const {siteWorkspace}=await import('../labeler/ui/site.mjs?imported-draft');
 const s={view:{tapAirSameHand:true},selected:new Set([2])};
 const api={mark,snapshot:ids=>({ids,notes:ids.map(i=>structuredClone(s.doc.notes[i]))}),commit(){},
  edit(...args){const tx=noteTransaction(s,api);tx.apply(...args);tx.finish()}};
 const site=siteWorkspace(s,api,{});
 async function open(){
  const ctx=await prefill({chartText});
  await site.open(ctx,source);
  Object.assign(s,ctx);
 }
 await open();
 assert.deepEqual(elements.sectionStrip.children.slice(0,2).map(b=>b.dataset.state),['mine','mine']);
 assert.equal(s.doc.notes[1].hand,'R');
 assert.equal(s.doc.stats.verifiedCount,0);
 await site.persist(s.doc);
 assert.equal(writes.length,0);
 api.edit(n=>{n.comment='one change'});
 assert.equal(s.doc.notes[1].hand,'R');
 await site.persist(s.doc);
 assert.equal(writes.length,1);
 assert.deepEqual(writes[0].measures.map(m=>m.measure),[1]);
 const changed=writes[0].measures[0].notes;
 assert.equal(changed.length,4);
 for(const i of [0,1,3])assert.deepEqual(changed[i],all.get(1).notes[i]);
 command(s,api,'reset');
 await site.persist(s.doc);
 assert.deepEqual(writes[1].measures[0].notes,all.get(1).notes.filter((_,i)=>i!==2));

 // The next account has only public coverage. Its first save is sparse.
 own=[];
 await open();
 assert.equal(elements.sectionStrip.children[0].dataset.state,'shared');
 api.edit(n=>{n.comment='ordinary edit'});
 await site.persist(s.doc);
 assert.deepEqual(writes[2].measures[0].notes.map(n=>n.noteId),[s.doc.notes[2].noteId]);
 command(s,api,'reset');
 await site.persist(s.doc);
 assert.deepEqual(writes[3].measures[0].notes,[]);
});

test('saved draft keeps explicit nulls and isolates nested edits, including undo and deletion',async()=>{
 const {doc,parsed}=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 192 1-4\n  air up\ntap 384 1-4'});
 const starts=[0,1600,3200];
 doc.notes.forEach(n=>Object.assign(n,{verified:true,source:'human_edited'}));
 const before=partition(doc,starts);
 const air=doc.notes.find(n=>n.airAction);
 air.airAction.peakCm=11;
 const after=partition(doc,starts);
 assert.equal(changes(before,after).length,1);
 assert.equal(changes(after,after).length,0);
 const copy=structuredClone(doc);
 copy.notes[0].gestureGroupId='proposal-1';
 doc.notes[0].gestureGroupId=null;
 restoreDraft(copy,[...partition(doc,starts).values()],parsed);
 assert.equal(copy.notes[0].gestureGroupId,null);
 assert(changes(after,new Map()).every(m=>m.notes.length===0));
 assert.deepEqual(batches(Array.from({length:33},()=>({notes:[]}))).map(b=>b.length),[32,1]);
});

test('overlapping fast FLICKs keep a joined grip through reversals on either side of the deck',async()=>{
 for(const hand of ['L','R'])for(const bpm of [170,190,215,250]){
  const keys=hand==='L'?['0-5','2-7']:['10-15','8-13'];
  const m=await prefill({chartText:'bpm 0 '+bpm+'\nbeat 0 4/4\n'+Array.from({length:6},(_,i)=>'flick '+(192+24*i)+' '+keys[i%2]).join('\n')});
  for(const sub of ['rub_protect','flick']){
   m.doc.notes.forEach(n=>Object.assign(n,{hand,fingers:[hand+'2',hand+'3'],source:'human_edited',verified:true,
     primitive:sub==='flick'?'SWEEP_BLADE':'LOCKED_RUB',subPrimitive:sub}));
   const synth=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,'hybrid');
   const events=createJudgment(m.pc,synth,m.doc).events;
   assert.equal(events.length,6);
   for(const e of events)assert.equal(e.tier,0,JSON.stringify({hand,bpm,sub,e}));
   for(let t=m.doc.notes[0].ms+9;t<m.doc.notes.at(-1).ms;t+=1000/120){
    const active=synth.evalPoseAt(t)[hand].fingers.filter(f=>f.pressed||f.holding);
    assert.equal(active.length,2);
   }
  }
 }
});
