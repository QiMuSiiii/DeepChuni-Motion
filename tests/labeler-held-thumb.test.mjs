import assert from 'node:assert/strict';
import {test} from 'node:test';
import {prefill} from '../labeler/core/prefill.mjs';
import {splitRelay,validateLabelDocument} from '../labeler/core/schema.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {spanAt} from '../runtime/v2/group-planner.mjs';

test('a held single-finger join keeps its pad and leaves the outside ring finger free',async()=>{
 for(const kind of ['slide','hold'])for(const relay of [true,false]){
  const lines=['bpm 0 190','beat 0 4/4'];
  for(const [inner,wide] of [['6-7','5-7'],['8-9','8-10']])
   lines.push(kind==='slide'?'slide 96 '+inner+' -> 288 '+wide+' -> 480 '+inner:'hold 96..480 '+inner);
  for(let i=0;i<10;i++)lines.push('tap '+(192+24*i)+(i%2?' 2-3':' 11-13'));
  const m=await prefill({chartText:lines.join('\n')});
  for(const n of m.doc.notes){
   const hand=n.l<8?'L':'R', long=n.kind===kind;
   Object.assign(n,{hand,source:'human_edited',verified:true,slideRelays:[],
    primitive:long?'PALM_JOIN':'INDEP_PRESS',subPrimitive:long?'join':'press',
    fingers:!long?[hand+'4']:relay?[hand+'2',hand+'3']:[hand+'1']});
   if(long&&relay){
    assert(splitRelay(n,n.ms+130));
    Object.assign(n.slideRelays[1],{hand,fingers:[hand+'1']});
   }
  }
  validateLabelDocument(m.doc,m.parsed);
  const before=structuredClone(m.doc);
  for(const mode of ['hybrid','annotations_only']){
   const synth=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
   const {events}=createJudgment(m.pc,synth,m.doc);
   const taps=events.filter(e=>e.kind==='tap');
   assert.equal(taps.length,10);
   for(const e of events)assert.equal(e.tier,0,JSON.stringify({kind,relay,mode,e}));
   for(const n of m.doc.notes.filter(n=>n.kind==='tap')){
    const hand=synth.evalPoseAt(n.ms)[n.hand];
    const thumb=hand.fingers[0],ring=hand.fingers[3];
    const grip=m.activeNotes.find(p=>p.id===thumb.noteId);
    assert(thumb.holding&&ring.pressed);
    const [l,r]=spanAt(grip,n.ms);
    assert(thumb.tip.x>=l&&thumb.tip.x<r);
    assert(ring.tip.x>=n.l&&ring.tip.x<n.r+1);
    assert.equal(ring.noteId,n.noteId);
   }
  }
  assert.deepEqual(m.doc,before);
 }
});
