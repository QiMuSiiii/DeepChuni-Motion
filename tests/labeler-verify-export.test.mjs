import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,statSync,rmSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {loadCatalog} from '../tools/labeler-server.mjs';
import {prefill,loadLabelDocument} from '../labeler/core/prefill.mjs';
import {statistics,validateLabelDocument,verified,exportJSONL,importJSONL} from '../labeler/core/schema.mjs';
import {mark,noteTransaction,restoreNotes,reviewNotes,setHand,verificationTarget} from '../labeler/core/note-edits.mjs';
import {command,inspector} from '../labeler/ui/inspector.mjs';
import {badge} from '../labeler/ui/chart-canvas.mjs';
import {isEditingText} from '../labeler/ui/view-state.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {ceiling,exportGold,normalizeGold,weightNotes} from '../labeler/scripts/export-clean-gold.mjs';

const fixture=(body='tap 96 1-2\ntap 192 2-3\ntap 480 6-7\ntap 576 8-9')=>
  prefill({chartText:'bpm 0 150\nbeat 0 4/4\n'+body});

function editor(s){
  const undo=[],redo=[],notes=s.doc.notes;
  s.selected=new Set();
  const api={mark,
    snapshot:ids=>({ids,notes:ids.map(i=>structuredClone(notes[i]))}),
    commit:a=>{undo.push(a);redo.length=0},
    edit(...args){const tx=noteTransaction(s,api);tx.apply(...args);tx.finish()}
  };
  function restore(from,to){
    const before=from.pop(),inverse=api.snapshot([...before.ids]);
    restoreNotes(s,before,inverse);to.push(inverse);
  }
  return {api,undo,redo,restore};
}

test('legacy flags default by origin, explicit false survives save/load and prefill approval survives JSONL',async()=>{
  const s=await fixture(),base=structuredClone(s.doc),doc=structuredClone(base);
  const [a,b,c,d]=doc.notes;
  a.source='human_edited';c.source='human_confirmed';
  for(const n of [a,b,c])delete n.verified;
  d.source='human_edited';d.verified=false;
  loadLabelDocument(s,doc);
  assert.deepEqual(doc.notes.map(n=>n.verified),[true,false,true,false]);
  const {api}=editor(s);
  s.selected.add(1);
  command(s,api,'v');
  assert.equal(b.source,'solver_prefill');
  assert.deepEqual(b.solverBaseline,base.notes[1].solverBaseline);
  const saved=JSON.parse(JSON.stringify(validateLabelDocument(doc,s.parsed)));
  loadLabelDocument(s,saved);
  assert.deepEqual(saved.notes,doc.notes);
  const stats=statistics(saved);
  assert.equal(stats.humanEditedCount,2);
  assert.equal(stats.verifiedCount,3);
  assert.equal(stats.humanConfirmedCount,2);
  const raw=exportJSONL(saved,createPoseSynth(s.pc,s.activeNotes,s.timeline,saved,'annotations_only'));
  const restored=importJSONL(raw,base);
  assert.equal(restored.notes[1].source,'solver_prefill');
  assert.ok(verified(restored.notes[1]));
  assert.equal(JSON.parse(raw.split('\n')[4]).train_mask,0);
});

test('toolbar uses measure for single focus, V uses any selection, including single-note ranges',async()=>{
  const s=await fixture();
  s.selected=new Set();
  for(const shortcut of [false,true])assert.deepEqual(verificationTarget(s,1,shortcut).ids,[2,3]);
  s.selected.add(0);
  assert.deepEqual(verificationTarget(s,1).ids,[2,3]);
  assert.deepEqual(verificationTarget(s,1,true).ids,[0]);
  s.rangeSelected=true;
  assert.equal(verificationTarget(s,1).selection,true);
  assert.deepEqual(verificationTarget(s,1).ids,[0]);
  s.rangeSelected=false;s.selected.add(3);
  for(const shortcut of [false,true])assert.deepEqual(verificationTarget(s,0,shortcut).ids,[0,3]);
  assert.ok(isEditingText({closest:selector=>selector.includes('input')}));
});

test('mixed batches verify then unverify in one undo/redo step each, manual edits re-verify',async()=>{
  const s=await fixture(),{api,undo,redo,restore}=editor(s);
  const notes=s.doc.notes;
  mark(notes[0]);notes[1].ambiguous=true;
  const before=structuredClone(notes);
  reviewNotes(s,api,verificationTarget(s,0,true).ids);
  assert.equal(undo.length,1);
  assert.deepEqual(notes.map(verified),[true,true,false,false]);
  assert.equal(notes[1].ambiguous,false);
  restore(undo,redo);assert.deepEqual(notes,before);
  restore(redo,undo);assert.equal(verificationTarget(s,0).count,2);
  reviewNotes(s,api,[0,1],true);reviewNotes(s,api,[]);
  assert.equal(undo.length,1);
  s.selected=new Set([0,1]);
  command(s,api,'v');
  assert.equal(undo.length,2);
  assert.deepEqual(notes.map(verified),[false,false,false,false]);
  assert.deepEqual(notes.slice(0,2).map(n=>n.source),['human_edited','solver_prefill']);
  restore(undo,redo);assert.equal(verificationTarget(s,0).count,2);
  restore(redo,undo);assert.equal(verificationTarget(s,0).count,0);
  s.selected=new Set([1,3]);command(s,api,'v');
  assert.deepEqual(notes.map(verified),[false,true,false,true]);
  command(s,api,'v');command(s,api,'w');
  for(const i of [1,3])assert.ok(notes[i].verified&&notes[i].source==='human_edited');
});

test('gold links only ground attachments by note ID and preserves independent mid-air handoffs',async()=>{
  const s=await fixture('mine 48 0-1\ntap 96 2-3\n  air up\n  airhold -> 192\ntap 288 3-4\n  airhold -> 384');
  const [tap,air,head,,relay]=s.doc.notes;
  assert.notEqual(tap.eventIndex,tap.noteId);
  setHand(tap,'L');setHand(air,'R');setHand(head,'R');
  relay.noteId=556;relay.parentId=head.noteId;relay.ms=head.endMs;setHand(relay,'R');
  const keep=structuredClone(relay),baseline=structuredClone(head.solverBaseline);
  Object.assign(head,{primitive:'PALM_JOIN',subPrimitive:'join'});
  const repairs=normalizeGold(s.doc.notes);
  assert.deepEqual(repairs.map(r=>r.type),['hand','primitive']);
  assert.deepEqual([head.hand,air.hand,head.primitive,head.subPrimitive],['R','L','CLOTH_AIR','air_hold']);
  assert.deepEqual(head.solverBaseline,baseline);
  assert.deepEqual(relay,keep);
  assert.deepEqual(normalizeGold(s.doc.notes),[]);
  assert.equal(head.verified,false);
});

test('710-3 chart geometry keeps #129 and #556 independent, and #649 masked',async()=>{
  const {input}=await loadCatalog('710-3');
  const s=await prefill(input),notes=s.doc.notes;
  const byId=id=>notes.find(n=>n.noteId===id);
  const parent=byId(551),relay=byId(556),pending=byId(649);
  setHand(byId(128),'L');setHand(byId(129),'R');mark(byId(129));
  const keptHead=structuredClone(byId(129));
  assert.equal(relay.parentId,parent.noteId);
  assert.equal(parent.kind,'airhold');
  assert.notEqual(relay.eventIndex,relay.noteId);
  setHand(parent,'R');setHand(relay,'L');
  pending.source='human_edited';pending.verified=false;
  const keep=structuredClone(relay);
  normalizeGold(notes);
  assert.deepEqual(byId(129),keptHead);
  assert.deepEqual(relay,keep);
  weightNotes(notes,true);
  assert.equal(pending.weight,0);
  validateLabelDocument(s.doc,s.parsed);
});

test('大巴掌拨 edits only ground pads and survives v1 JSONL, diagnostics and gold normalization',async t=>{
  const s=await fixture('tap 192 8-11\nflick 192 12-15\n  air up');
  const {api,undo}=editor(s),{notes}=s.doc;
  for(const n of notes)setHand(n,'R');
  const base=structuredClone(s.doc);
  s.selected=new Set([0,1,2]);
  const buttons=[];
  globalThis.Option=class {};
  globalThis.document={createElement(tag){
    const el={append(){},add(){},classList:{add(){},toggle(){}}};
    if(tag==='button')buttons.push(el);
    return el;
  }};
  t.after(()=>{delete globalThis.document;delete globalThis.Option});
  inspector({replaceChildren(){},append(){}},s,api)();
  const choices=buttons.filter(b=>b.textContent==='大巴掌拨');
  assert.equal(choices.length,1);
  choices[0].onclick();
  assert.equal(undo.length,1);
  assert.deepEqual(notes[2],base.notes[2]);
  for(const n of notes.slice(0,2)){
    assert.equal(badge(n),'R掌拨');
    assert.equal(n.primitive,'SWEEP_BLADE');
    assert.deepEqual(n.fingers,['R1','R2','R3','R4','R5']);
  }
  validateLabelDocument(s.doc,s.parsed);
  const synth=createPoseSynth(s.pc,s.activeNotes,s.timeline,s.doc,'annotations_only');
  const doc=importJSONL(exportJSONL(s.doc,synth),base);
  assert.equal(doc.schemaVersion,'deepchuni-label-v1');
  assert.deepEqual(normalizeGold(doc.notes),[]);
  assert.deepEqual(doc.notes.slice(0,2).map(n=>n.subPrimitive),['palm_flick','palm_flick']);
  const result=ceiling(s.parsed,s.timeline,doc);
  assert.equal(result.score,1010000);assert.equal(result.rigErrs,0);assert.equal(result.irWarp,0);
  assert.deepEqual(result.issues.filter(i=>i.severity==='error'),[]);
  doc.notes[0].subPrimitive='flick';
  Object.assign(doc.notes[1],{primitive:'PALM_JOIN',subPrimitive:'palm'});
  assert.deepEqual(normalizeGold(doc.notes),[]);
});

test('gold vocabulary applies to ground heads and relay segments without changing handoffs',async()=>{
  const s=await fixture('slide 96 1-2 -> 384 6-7');
  const n=s.doc.notes[0],mid=(n.ms+n.endMs)/2;
  Object.assign(n,{primitive:'PALM_JOIN',subPrimitive:'beat'});
  const seg={hand:n.hand,fingers:n.fingers,row:n.row,primitive:'PALM_JOIN',subPrimitive:'beat'};
  n.slideRelays=[{...seg,startMs:n.ms,endMs:mid,handoffMode:null},
    {...seg,startMs:mid,endMs:n.endMs,handoffMode:'overlap_relay'}];
  setHand(n.slideRelays[1],n.hand==='L'?'R':'L');
  const hand=n.slideRelays[1].hand;
  const repairs=normalizeGold(s.doc.notes);
  assert.deepEqual(repairs,[]);
  assert.equal(n.slideRelays[1].hand,hand);
  assert.equal(n.slideRelays[0].endMs,mid);
  assert.ok([n,...n.slideRelays].every(a=>a.subPrimitive==='beat'));
  mark(n);
  for(const a of [n,...n.slideRelays])Object.assign(a,{primitive:'INDEP_PRESS',subPrimitive:'press'});
  const before=structuredClone(n);
  assert.deepEqual(normalizeGold(s.doc.notes),[]);
  assert.deepEqual(n,before);
  validateLabelDocument(s.doc,s.parsed);
});

test('verified instantaneous child cannot inherit the hand of an unverified TAP',async()=>{
  const {doc}=await fixture('tap 96 2-3\n  air up');
  const [p,c]=doc.notes;
  setHand(p,'L');setHand(c,'R');mark(c);
  const before=structuredClone(c);
  normalizeGold(doc.notes);
  assert.deepEqual(c,before);
  const gap=[{source:'human_edited',verified:false,ms:1},{source:'solver_prefill',verified:false,ms:2},
    {source:'human_edited',verified:true,ms:3}];
  weightNotes(gap,true);
  assert.equal(gap[1].weight,0);
});

test('blind replay preserves solo flick pads and all frame poses across review metadata',async()=>{
  const s=await fixture('flick 96 1-10\ntap 240 1-2\ntap 240 7-8\nslide 384 8-9 -> 576 5-6');
  const {pc,activeNotes,timeline,doc}=s;
  for(const n of doc.notes){setHand(n,'R');n.fingers=['R2','R3']}
  const replay=d=>createPoseSynth(pc,activeNotes,timeline,d,'annotations_only',{ignoreProvenance:true});
  const original=structuredClone(doc),a=replay(doc);
  assert.deepEqual(original,doc);
  const stroke=a.evalPoseAt(doc.notes[0].ms).R;
  assert.deepEqual(stroke.fingers.filter(f=>f.noteId===doc.notes[0].noteId).map(f=>f.id),['R2','R3']);
  doc.notes.forEach((n,i)=>{n.verified=!!(i%2);n.source=['model_prefill','human_edited','solver_prefill','human_confirmed'][i]});
  const b=replay(doc);
  assert.equal(a.count,b.count);
  for(let i=0;i<a.count;i++)assert.deepEqual(a.evalPoseAt(i*1000/120),b.evalPoseAt(i*1000/120));
  assert.throws(()=>createPoseSynth(pc,activeNotes,timeline,doc,'hybrid',{ignoreProvenance:true}),/annotations_only/);
});

test('fallback only weights short, time-bounded prefill runs and never promotes pending edits',()=>{
  const human=ms=>({ms,source:'human_edited',verified:true});
  const pre=ms=>({ms,source:'solver_prefill',verified:false});
  const notes=[pre(0),human(1),pre(501),human(1001),pre(1002),human(1503),
    pre(1503),pre(1504),pre(1505),human(1506),pre(1507),pre(1508),pre(1509),pre(1510),human(1511),
    {...pre(1512),verified:true},{...human(1513),verified:false},pre(1514)];
  weightNotes(notes);
  assert.deepEqual(notes.map(n=>n.weight),notes.map(n=>+n.verified));
  weightNotes(notes,true);
  assert.deepEqual(notes.flatMap((n,i)=>n.weight===.7?[i]:[]),[2,6,7,8]);
  assert.equal(notes[15].weight,1);assert.equal(notes[16].weight,0);
  assert.equal(notes[2].verified,false);
});

test('annotations-only arcade check keeps tail omission, reports non-JC rows including exact times',async()=>{
  const s=await fixture('hold 96..144 3-4\n  air up\ntap 384 1-2');
  const tap=s.doc.notes.at(-1);
  // Force a miss by anchoring both wrists off the deck throughout the tap.
  for(const h of ['L','R'])s.doc.wristAnchors[h]=[-250,250].map(delta=>({
    id:h+delta,ms:tap.ms+delta,x:10,deckV:.62,zCm:20,interp:'hold',groupId:null,verified:true,comment:''}));
  const result=ceiling(s.parsed,s.timeline,s.doc);
  assert.equal(result.mode,'annotations_only');
  assert.equal(result.total,3);
  const expected=createJudgment(s.pc,createPoseSynth(s.pc,s.activeNotes,s.timeline,s.doc,'annotations_only'),s.doc);
  assert.equal(result.score,expected.final.score);
  assert.deepEqual([result.JC,result.JUSTICE,result.ATTACK,result.MISS],expected.final.counts);
  const drop=result.drops.find(d=>d.noteId===tap.noteId);
  assert.equal(drop.eventIndex,tap.eventIndex);assert.equal(drop.timeSec,tap.ms/1000);
  assert.equal(drop.judgment,'MISS');assert.equal(drop.reason,'no-input');
  assert.equal(result.attackMissRate,(result.ATTACK+result.MISS)/3);
});

test('export recomputes diagnostics, keeps all context, writes only to the supplied directory',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'chu57-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const s=await fixture('tap 96 1-2\n  airhold -> 192\ntap 384 8-9');
  const {doc}=s,key=doc.chart.chartKey,src=join(dir,key+'.label.json'),out=mkdtempSync(join(tmpdir(),'chu57-out-'));
  t.after(()=>rmSync(out,{recursive:true,force:true}));
  doc.stats.errorCount=65;doc.stats.warnCount=249;
  Object.assign(doc.notes[1],{primitive:'PALM_JOIN',subPrimitive:'join'});
  mark(doc.notes[0]);delete doc.notes[0].verified;
  writeFileSync(src,JSON.stringify(doc));
  const original=readFileSync(src),stamp=statSync(src,{bigint:true}).mtimeNs;
  await assert.rejects(exportGold({inputDir:dir,out:join(dir,'forbidden')}),/read-only/);
  assert.ok(!existsSync(join(dir,'forbidden')));
  await exportGold({inputDir:dir,out});
  const gold=JSON.parse(readFileSync(join(out,key+'.gold.json')));
  const [r]=JSON.parse(readFileSync(join(out,'report.json'))).charts;
  assert.deepEqual(gold.notes.map(n=>n.weight),[1,0,0]);
  assert.equal(gold.notes[1].subPrimitive,'air_hold');
  assert.ok(r.repairs.some(a=>a.type==='verified'));
  assert.ok(r.repairs.some(a=>a.type==='primitive'));
  assert.deepEqual(gold.goldRepairs,r.repairs);
  assert.equal(r.ignoreProvenance,true);
  assert.equal(r.savedStats.errorCount,65);
  const issues=diagnose(s.pc,s.activeNotes,gold,createPoseSynth(s.pc,s.activeNotes,s.timeline,gold,'annotations_only'));
  assert.deepEqual(gold.stats,statistics(gold,issues));assert.deepEqual(gold.stats,r.stats);
  assert.notEqual(r.stats.errorCount,65);
  assert.deepEqual(readFileSync(src),original);
  assert.equal(statSync(src,{bigint:true}).mtimeNs,stamp);
});
