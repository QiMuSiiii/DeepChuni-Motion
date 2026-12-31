import test from 'node:test';
import assert from 'node:assert/strict';
import {assertUnlabeled,labelState} from '../training/hybrid-data.mjs';
import {propose} from '../training/hybrid-decode.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {prefill} from '../labeler/core/prefill.mjs';

test('saved or previously labeled charts stay protected even when renamed or re-imported',()=>{
  const saved={chartKey:'99-3',songId:99,diff:3,geometrySha256:'abc',chartTextSha256:'def'};
  const fresh={chartKey:'100-3',songId:100,diff:3,geometrySha256:'ghi',chartTextSha256:'jkl'};
  for(const args of [[{saved},{}],[{},{saved}]]){
    for(const field of ['chartKey','geometrySha256','chartTextSha256','songId'])
      assert.throws(()=>assertUnlabeled({...fresh,[field]:saved[field]},...args),/protected/);
    assertUnlabeled(fresh,...args);
    assert.throws(()=>assertUnlabeled({},...args),/identity/);
  }
});
test('unreviewed personal edits never become implicit approvals',()=>{
  assert.equal(labelState({source:'human_edited',verified:false}),'skip');
  assert.equal(labelState({source:'solver_prefill',verified:false}),'keep');
  assert.equal(labelState({source:'model_prefill',verified:false}),'skip');
  assert.equal(labelState({source:'human_edited',verified:true}),'edit');
  assert.equal(labelState({source:'solver_prefill',verified:true,ambiguous:true}),'skip');
});
test('hybrid overrides are opt-in and never mark proposals as human',async()=>{
  const ctx=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 96 1-2\ntap 576 8-9'});
  const saved=structuredClone(ctx.doc);
  const rows=[['R','join','23',.1,.85],['L','press','1',.9,.05]];
  const {doc}=propose(ctx.doc,ctx.parsed,rows);
  assert.deepEqual(saved,ctx.doc);
  assert.deepEqual(doc.notes[1],saved.notes[1]);
  const play=opts=>createPoseSynth(ctx.pc,ctx.activeNotes,ctx.timeline,doc,'hybrid',opts);
  const initial=play({}).mask;
  const mask=play({previewProposals:true}).mask;
  assert(mask.some((m,i)=>m>initial[i]));
  assert.deepEqual(play({}).mask,initial);
  assert(doc.notes.every(n=>!n.verified));
  assert.equal(doc.notes[0].source,'model_prefill');
  doc.notes[0].source='human_edited';
  assert.throws(()=>propose(doc,ctx.parsed,rows));
  assert.throws(()=>play({previewProposals:true}),/unlabeled/);
});
