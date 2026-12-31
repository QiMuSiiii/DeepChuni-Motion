import test from 'node:test';
import assert from 'node:assert/strict';
import {dt,HZ,IR} from '../air-physics/air-sensor-refined.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {airStrikePlan} from '../labeler/core/air-strikes.mjs';
import {setHand} from '../labeler/core/note-edits.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';

const chart=lanes=>['bpm 0 150','beat 0 4/4',...lanes.flatMap(l=>[
  'tap 96 '+l,'  airhold -> 288','  airhold -> 480'
])].join('\n');
const create=(m,mode)=>createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);

for(const [hand,group,single] of [['L',['1-2','3-4','5-6'],'3-4'],['R',['9-10','11-12','13-14'],'11-12']]){
  test(hand+' simultaneous AIR-HOLD actions share one moving wrist and stay airborne',async()=>{
    const prepare=async lanes=>{
      const m=await prefill({chartText:chart(lanes)});
      for(const n of m.doc.notes){setHand(n,hand);n.verified=true}
      return m;
    };
    const m=await prepare(group),one=await prepare([single]);
    const before=structuredClone(m.doc);
    const ticks=airStrikePlan(m.pc,m.doc.notes)[hand];
    assert.deepEqual([...ticks].sort((a,b)=>a-b),[144,240]);
    for(const mode of ['hybrid','annotations_only']){
      const t=create(m,mode),solo=create(one,mode);
      let changes=0,last;
      for(let k=128;k<=160;k++){
        const h=t.evalPoseAt(k*dt)[hand];
        assert.ok(!h.contact&&h.palmHeightCm>=IR.beams[0].z);
        assert.ok(Math.abs(h.palmHeightCm-solo.evalPoseAt(k*dt)[hand].palmHeightCm)<.01);
        if(last){
          const speed=(h.palmHeightCm-last.palmHeightCm)*HZ;
          assert.ok(speed<=IR.up+.01&&speed>=-IR.down-.01);
          if(h.irMask&&last.irMask!==h.irMask)changes++;
        }
        last=h;
      }
      assert.ok(changes>=2);
      const high=t.evalPoseAt(146*dt)[hand];
      assert.ok(high.airStrike&&high.palmHeightCm>=IR.peak+4);
      assert.ok(!t.evalPoseAt(152*dt)[hand].airStrike);
      assert.ok(!t.evalPoseAt(144*dt)[hand==='L'?'R':'L'].airStrike);
      const judged=createJudgment(m.pc,t,m.doc).events.filter(j=>j.variant==='action');
      assert.equal(judged.length,6);assert(judged.every(j=>j.tier===0));
    }
    assert.deepEqual(m.doc,before);
  });
}
test('curve joins and body ticks do not trigger a strike, relay terminal follows the incoming hand',()=>{
  const notes=[{noteId:5,hand:'L',kind:'airslide',slideRelays:[]},
    {noteId:7,kind:'airhold',hand:'L',slideRelays:[{startMs:0,endMs:900,hand:'L'},{startMs:900,endMs:1500,hand:'R'}]}];
  const pc={notes:[{id:5,nodes:[{tick:1,joinType:'curve'},{tick:2,joinType:'sharp'}]},
    {id:7,endTick:3}],judgments:[1,2,3].flatMap(tick=>[5,7].map(noteId=>({
      role:'tick',tick,ms:500*tick,kind:noteId===5?'airslide':'airhold',noteId
    })))};
  const {L,R}=airStrikePlan(pc,notes);
  assert.deepEqual([...L],[120]);assert.deepEqual([...R],[180]);
});
