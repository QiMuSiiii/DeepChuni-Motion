import test from 'node:test';
import assert from 'node:assert/strict';
import {dt,onDeck} from '../air-physics/air-sensor-refined.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {splitRelay,validateLabelDocument} from '../labeler/core/schema.mjs';
import {spanAt} from '../runtime/v2/group-planner.mjs';

const chart=(h,body)=>prefill({chartText:'bpm 0 190\nbeat 0 4/4\n'+(h==='L'?body:
  body.replace(/(\d+)-(\d+)/g,(_,l,r)=>(15-r)+'-'+(15-l)))});
const assign=(n,h,digits,sub='join')=>Object.assign(n,{hand:h,fingers:[...digits].map(i=>h+i),
  primitive:{join:'PALM_JOIN',press:'INDEP_PRESS',flick:'SWEEP_BLADE'}[sub],subPrimitive:sub,
  slideRelays:[],verified:true,source:'human_edited'});
const cases=[
  'hold 96..384 4-7\ntap 192 0-3\nhold 192..288 0-3',
  'slide 96 0-1 -> 384 0-1\ntap 192 3-5',
  'slide 96 0-1 -> 288 0-1 ~> 292 1-2 ~> 298 3-4 ~> 306 4-5 ~> 320 6-7 -> 384 6-7\ntap 192 3-5\nflick 288 1-4',
  'slide 96 0-1 -> 288 0-1 ~> 292 1-2 ~> 298 3-4 ~> 306 4-5 ~> 320 6-7 -> 384 6-7\nflick 288 1-6'
];
async function build(h,index){
 const m=await chart(h,cases[index]);
 const [a,b,c]=m.doc.notes;
 if(index===0){assign(a,h,'2','press');assign(b,h,'23');assign(c,h,'23')}
 if(index===1){
  assign(a,h,'4');assign(b,h,'2','press');
  assert(splitRelay(a,b.ms));Object.assign(a.slideRelays[1],{hand:h,fingers:[h+'2']});
 }
 if(index===2){assign(a,h,'23');assign(b,h,'2','press');assign(c,h,'23','flick')}
 if(index===3){assign(a,h,'4');assign(b,h,'23','flick')}
 validateLabelDocument(m.doc,m.parsed);
 return m;
}

function check(m,h,mode){
 const before=structuredClone(m.doc);
 const synth=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
 const judge=createJudgment(m.pc,synth,m.doc);
 assert.equal(judge.final.score,1010000);
 assert.deepEqual(diagnose(m.pc,m.activeNotes,m.doc,synth).filter(i=>i.severity!=='info'),[]);
 assert.deepEqual(m.doc,before);
 const at=k=>synth.evalPoseAt(k*dt)[h];
 const down=k=>at(k).fingers.filter(onDeck);
 return {at,down};
}
const owns=(pad,n)=>pad.noteId===n.noteId&&pad.tip.x>=n.l&&pad.tip.x<n.r+1;
for(const h of ['L','R']){
 test(h+' stacked TAP and HOLD share one new grip without displacing a held index',async()=>{
  const m=await build(h,0);
  const [index,tap,held]=m.doc.notes;
  for(const mode of ['hybrid','annotations_only']){
   const {down}=check(m,h,mode);
   const pads=down(Math.round(tap.ms/dt));
   assert(pads.some(p=>p.id===h+'2'&&owns(p,index)));
   assert.equal(pads.filter(p=>owns(p,held)).length,2);
  }
 });
 test(h+' incoming relay finger strikes a separate tap while its predecessor keeps the ribbon',async()=>{
  const m=await build(h,1);
  const [slide,tap]=m.doc.notes;
  for(const mode of ['hybrid','annotations_only']){
   const {down}=check(m,h,mode),start=Math.round(tap.ms/dt);
   for(const k of [start,start+1]){
    const pads=down(k);
    assert(pads.some(p=>p.id===h+'2'&&owns(p,tap)));
    assert(pads.some(p=>p.id===h+'4'&&owns(p,slide)));
   }
   assert.deepEqual(down(start+4).map(p=>p.id),[h+'2']);
  }
 });
 test(h+' isolated flick follows the moving slide and restores the intended grip',async()=>{
  for(const scenario of [2,3]){
   const m=await build(h,scenario),slide=m.doc.notes[0],hit=m.doc.notes.at(-1);
   for(const mode of ['hybrid','annotations_only']){
    const {at,down}=check(m,h,mode);
    const start=Math.round(hit.ms/dt);
    const flow=h==='L'?1:-1;
    assert((at(start+5).wrist.x-at(start).wrist.x)*flow>1);
    for(let k=start;k<start+6;k++){
     const pads=down(k);
     assert(hit.fingers.every(id=>pads.some(f=>f.id===id)));
     assert((at(k+1).wrist.x-at(k).wrist.x)*flow>=-.02);
    }
    for(let k=start+6;k<=start+11;k++){
     const [l,r]=spanAt(m.activeNotes[slide.eventIndex],k*dt);
     const pads=down(k);
     assert.deepEqual(pads.map(f=>f.id),slide.fingers);
     assert(pads.every(f=>f.noteId===slide.noteId&&f.tip.x>=l&&f.tip.x<r));
    }
   }
  }
 });
}
