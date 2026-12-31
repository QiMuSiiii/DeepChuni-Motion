import test from 'node:test';
import assert from 'node:assert/strict';
import {dt,onDeck} from '../air-physics/air-sensor-refined.mjs';
import {spanAt} from '../runtime/v2/group-planner.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {readSensors} from '../labeler/core/arcade-sensors.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';

async function passage(held,rows={},duration='96..192'){
  const lane=(x,w=4)=>held==='L'?x+'-'+(x+w-1):(16-x-w)+'-'+(15-x);
  const m=await prefill({chartText:[
    'bpm 0 200','beat 0 4/4','hold '+duration+' '+lane(0,3),'hold '+duration+' '+lane(3,3),
    'slide 96 '+lane(8)+' ~> 104 '+lane(7)+' ~> 126 '+lane(1)+' ~> 138 '+lane(0)+
      ' ~> 150 '+lane(0)+' ~> 162 '+lane(1)+' ~> 184 '+lane(7)+' -> 192 '+lane(8)
  ].join('\n')});
  for(const n of m.doc.notes){
    const hand=n.kind==='hold'?held:held==='L'?'R':'L';
    Object.assign(n,{hand,row:rows[hand]??'auto',primitive:'INDEP_PRESS',subPrimitive:'press',
      fingers:[hand+(n.l===0||n.r===15?'4':'2')],slideRelays:[],source:'human_edited',verified:true});
  }
  return m;
}
const play=(m,mode='hybrid')=>createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);

test('a returning SLIDE uses a separate row without dragging the held chord',async()=>{
  for(const held of ['L','R'])for(const rows of [{},{L:'lower',R:'upper'},{L:'lower'}]){
    const m=await passage(held,rows),before=structuredClone(m.doc);
    for(const mode of ['hybrid','annotations_only']){
      const s=play(m,mode),first=s.evalPoseAt(300),order=rows.L==='lower'?-1:1;
      let sharedLane=false;
      for(let k=36;k<=72;k++){
        const ms=k*dt,p=s.evalPoseAt(ms),sensors=readSensors(p);
        assert.ok(p.R.wrist.x>p.L.wrist.x);
        assert.ok(Math.abs(p[held].wrist.x-first[held].wrist.x)<.1);
        for(const part of ['wrist','palm'])assert.ok(order*(p.R[part].deckV-p.L[part].deckV)>.4);
        const lanes=new Set();
        for(const n of m.doc.notes){
          const f=p[n.hand].fingers.find(f=>f.id===n.fingers[0]);
          const [l,r]=spanAt(m.activeNotes[n.eventIndex],ms);
          assert.ok(onDeck(f)&&f.tip.x>=l&&f.tip.x<r,[held,k,f.id,l,f.tip.x,r].join(' '));
          const lower=(n.hand==='R')===(order===1),lane=Math.floor(f.tip.x);
          assert.equal(f.tip.deckV>=.5,lower);
          assert.equal((sensors[n.hand].padMask>>>(2*lane))&3,lower?2:1);
          lanes.add(lane);
        }
        if(lanes.size<3)sharedLane=true;
      }
      assert.ok(sharedLane);
      assert.ok(createJudgment(m.pc,s,m.doc).events.every(e=>e.tier===0));
      assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,s).filter(e=>e.severity!=='info'),[]);
      assert.deepEqual(m.doc,before);
    }
  }
});

test('authored same-row grips and wrist anchors are not split automatically',async()=>{
  for(const row of ['upper','lower']){
    const m=await passage('L',{L:row,R:row}),p=play(m).evalPoseAt(450);
    assert.equal(p.L.wrist.deckV,p.R.wrist.deckV);
    const down=[...p.L.fingers,...p.R.fingers].filter(onDeck);
    assert.equal(down.length,3);
    for(const f of down)assert.equal(f.tip.deckV>=.5,row==='lower');
  }
  const m=await passage('L');
  m.doc.wristAnchors.L.push({ms:450,x:1.9,zCm:.885,deckV:.58,interp:'linear'});
  const p=play(m).evalPoseAt(450);
  assert.ok(p.L.anchored);
  assert.equal(p.L.wrist.x,1.9);
  assert.equal(p.L.deckV,.58);
  assert.ok(Math.abs(p.R.deckV-.62)<.001);
});

test('a longer held chord stays on its original pads before and after the other hand passes',async()=>{
  for(const held of ['L','R']){
    const m=await passage(held,{},'62..220'),s=play(m);
    const mask=q=>readSensors(s.evalPoseAt(q*dt))[held].padMask;
    assert.notEqual(mask(28),0);
    for(let q=28;q<=82;q++)assert.equal(mask(q),mask(28),held+' moved at '+q);
    assert.equal(createJudgment(m.pc,s,m.doc).final.score,1010000);
  }
});
