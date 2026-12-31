import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dt,onDeck} from '../air-physics/air-sensor-refined.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';

const chart=body=>prefill({chartText:'bpm 0 150\nbeat 0 4/4\n'+body});
const synth=m=>createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,'hybrid');
const issues=(m,s)=>diagnose(m.pc,m.activeNotes,m.doc,s);
const mines=(m,s)=>issues(m,s).filter(i=>i.code.startsWith('MINE_'));
const damage=(m,s)=>createJudgment(m.pc,s,m.doc).events.filter(j=>j.kind==='mine'||j.kind==='damage');
const position=(n,contactX)=>Object.assign(n,{hand:'L',contactX,primitive:'INDEP_PRESS',
  subPrimitive:'press',fingers:['L2'],verified:true,source:'human_edited'});

test('mine hits follow the occupied cells and five-sample timing, with separate warnings for close calls',async()=>{
  for(const [tick,mine,x,code] of [
    [96,96,7.5,'MINE_HIT'],[96,96,6.96,'MINE_NEAR'],[96,96,9,'MINE_NEAR'],[96,96,6.9,null],
    [106,96,7.5,'MINE_HIT'],[108,97,7.5,'MINE_NEAR'],[114,96,7.5,null]
  ]){
    const m=await chart('mine '+mine+' 7-8\ntap '+tick+' 4-9');
    const note=m.doc.notes[0];
    position(note,x);
    const s=synth(m),alerts=mines(m,s),[j]=damage(m,s);
    const context=JSON.stringify({tick,mine,x,alerts,j});
    assert.equal(j.reason,code==='MINE_HIT'?'damage':'avoided',context);
    assert.deepEqual(alerts.map(a=>a.code),code?[code]:[],context);
    if(!code)continue;
    const [a]=alerts;
    assert.equal(a.hand,'L');
    assert.deepEqual(a.noteIds,[j.noteId,note.noteId]);
    assert.equal(a.severity,code==='MINE_HIT'?'error':'warn');
    if(code==='MINE_HIT')assert.equal(a.ms,j.q*dt);
  }
});

test('a palm can hit two mines on the same frame even when the fingertips do not touch either cell',async()=>{
  const m=await chart('tap 96 3-6\nmine 96 7-7\nmine 96 8-8');
  position(m.doc.notes[0],5);
  const original=synth(m);
  assert.deepEqual(mines(m,original),[]);
  // Expose the deck span of a flattened palm at one sensor sample.
  const s={...original,evalPoseAt(ms){
    const p=original.evalPoseAt(ms);
    if(Math.abs(ms-400)>1e-7)return p;
    assert(p.L.fingers.filter(onDeck).every(f=>f.tip.x<7));
    return {...p,L:{...p.L,palmSpan:[5,9]}};
  }};
  const events=damage(m,s),alerts=mines(m,s);
  assert.equal(events.length,2);
  assert(events.every(j=>j.reason==='damage'));
  assert.deepEqual(alerts.map(a=>[a.code,a.ms,a.noteIds[0]]),events.map(j=>['MINE_HIT',j.q*dt,j.noteId]));
});

test('full-width heads can both score perfectly while the two hands actually collide',async()=>{
  const m=await chart('tap 96 0-15\ntap 96 0-15');
  for(const [left,right,collides] of [[8,8,true],[6,10,false]]){
    for(const [i,n] of m.doc.notes.entries()){
      const h=i?'R':'L';
      Object.assign(n,{hand:h,contactX:i?right:left,primitive:'PALM_JOIN',subPrimitive:'join',
        fingers:[h+'2',h+'3'],verified:true,source:'human_edited'});
    }
    const s=synth(m),{L,R}=s.evalPoseAt(400);
    assert.equal(createJudgment(m.pc,s,m.doc).final.score,1010000);
    const touches=L.fingers.filter(onDeck).some(a=>R.fingers.filter(onDeck).some(b=>
      Math.abs(a.tip.x-b.tip.x)<.01&&Math.abs(a.tip.deckV-b.tip.deckV)<.1));
    assert.equal(touches,collides);
    const alerts=issues(m,s).filter(i=>i.code==='HAND_COLLISION');
    if(collides)assert(alerts.some(i=>i.severity==='error'&&i.ms<=400&&i.endMs>=400));
    else assert.deepEqual(alerts,[]);
  }
});
