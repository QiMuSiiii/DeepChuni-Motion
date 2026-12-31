import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {limits} from '../runtime/v2/motion-limits.mjs';
import {dt,HZ,IR,onDeck} from '../air-physics/air-sensor-refined.mjs';

async function crossing(hand,tick,turn){
  const right=hand==='R',other=right?'L':'R',head=tick+72;
  const lane=(x,w=4)=>right?x+'-'+(x+w-1):(16-x-w)+'-'+(15-x);
  const m=await prefill({chartText:[
    'bpm 0 200','beat 0 4/4',
    'tap '+tick+' '+lane(10,6),'  air '+(right?'upleft':'upright'),
    'slide '+tick+' '+lane(0)+' -> '+(tick+60)+' '+lane(12)+' -> '+head+' '+lane(12),
    'slide '+head+' '+lane(0)+' ~> '+(head+turn)+' '+lane(3)+' ~> '+(head+turn*3)+' '+lane(7)+
      ' ~> '+(head+27)+' '+lane(10)+' -> '+(head+72)+' '+lane(12)
  ].join('\n')});
  for(const n of m.doc.notes){
    const side=n.tick===tick&&n.kind==='slide'?other:hand;
    const air=n.kind==='air';
    Object.assign(n,{hand:side,primitive:air?'CLOTH_AIR':'PALM_JOIN',subPrimitive:air?'air_wave':'join',
      fingers:air?[side+'4']:[side+'2',side+'3'],slideRelays:[],source:'human_edited',verified:true});
  }
  return m;
}

test('a diagonal AIR approaches the opposite SLIDE head while the other hand holds its ribbon',async()=>{
  // On-time, early and late samples. In the last case the curve has already moved a full pad.
  for(const hand of ['R','L'])for(const [tick,turn] of [[192,5],[193,5],[191,3]]){
    const m=await crossing(hand,tick,turn),head=m.doc.notes.at(-1);
    for(const [subPrimitive,digits] of [['press','2'],['join','23'],['palm','12345']]){
      Object.assign(head,{primitive:subPrimitive==='press'?'INDEP_PRESS':'PALM_JOIN',subPrimitive,
        fingers:[...digits].map(d=>hand+d)});
      const before=structuredClone(m.doc);
      for(const mode of ['hybrid','annotations_only']){
        const s=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
        const q=Math.round(head.ms/dt),at=k=>s.evalPoseAt(k*dt)[hand];
        const landing=at(q),raised=at(q-15);
        assert.ok(raised.irMask&&!raised.fingers.some(onDeck));
        assert.ok(Math.abs(raised.wrist.x-8)<4);
        const held=s.evalPoseAt((q-1)*dt)[hand==='L'?'R':'L'];
        assert.ok(held.fingers.some(f=>onDeck(f)&&f.holding));
        assert.deepEqual(landing.fingers.filter(onDeck).map(f=>f.id),head.fingers);
        assert.ok(landing.fingers.some(f=>onDeck(f)&&f.tip.x>=head.l&&f.tip.x<head.r+1),
          [hand,tick,mode,digits,landing.fingers.filter(onDeck).map(f=>f.tip.x)].join(' '));
        for(let k=q;k<q+8;k++){
          const prev=at(k),next=at(k+1);
          for(const [i,f] of prev.fingers.entries())if(onDeck(f)&&onDeck(next.fingers[i])){
            const a=f.tip,b=next.fingers[i].tip;
            assert.ok(HZ*Math.hypot((a.x-b.x)*IR.pitch,(a.deckV-b.deckV)*IR.depth,(a.z-b.z)*IR.zScale)<=limits.tip+.01);
          }
        }
        assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,s).filter(e=>e.severity!=='info'),[]);
        assert.ok(createJudgment(m.pc,s,m.doc).events.every(e=>e.tier===0));
        assert.deepEqual(m.doc,before);
      }
    }
  }
});

test('manual AIR targeting takes precedence over a distant slide',async()=>{
  const m=await crossing('R',191,3);
  m.doc.notes.find(n=>n.kind==='air').airAction.targetX=15;
  const s=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,'hybrid');
  const peak=s.evalPoseAt(m.doc.notes.at(-1).ms-15*dt).R;
  assert.ok(peak.irMask&&peak.wrist.x>12);
});
