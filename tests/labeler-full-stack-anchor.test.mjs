import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {dt} from '../air-physics/air-sensor-refined.mjs';
import {spanAt} from '../runtime/v2/group-planner.mjs';

async function fullStack(hand,explicit,start){
 const other=hand==='R'?'L':'R';
 const anchor=h=>h==='R'?14:2;
 const ratio=p=>hand==='R'?p:1-p;
 const lines=['bpm 0 190','beat 0 4/4'];
 for(let i=6;i>0;i--)lines.push('tap '+(start-i*24)+' 0-15');
 lines.push('tap '+start+' 0-15 ex center',
  'slide '+start+' 0-15 -> '+(start+1)+' '+(hand==='R'?'0-3':'12-15'),
  '  airhold -> '+(start+144),
  'slide '+start+' 0-15 ~> '+(start+864)+' 7-8 -> '+(start+960)+' 7-8');
 const m=await prefill({chartText:lines.join('\n')});
 const tap=m.doc.notes.find(n=>n.tick===start&&n.kind==='tap');
 const ribbon=m.doc.notes.find(n=>n.endTick===start+960);
 const short=m.doc.notes.find(n=>n.endTick===start+1);
 const air=m.doc.notes.find(n=>n.kind==='airhold');
 for(const n of m.doc.notes){
  const h=n===air||(n.tick<start&&(start-n.tick)%48!==0)?other:hand;
  Object.assign(n,{hand:h,fingers:[h+'2',h+'3'],primitive:n===air?'CLOTH_AIR':'PALM_JOIN',
   subPrimitive:n===air?'air_hold':'join',contactX:n.kind==='tap'?anchor(h):null,
   verified:true,source:'human_edited',slideRelays:[]});
 }
 if(!explicit)tap.contactX=null;
 air.airAction={motion:'hold',dir:'up',peakCm:17.25,targetX:anchor(other)};
 short.slidePosition=ratio(.6);
 ribbon.slidePosition=ratio(.69);
 assert.equal(air.parentId,short.noteId);
 assert(short.endMs-short.ms<dt);
 const prior=m.doc.notes.find(n=>n.tick===start-48);
 return {m,tap,ribbon,short,air,prior,x:anchor(hand)};
}

test('same-grip relay subdivisions never add a pre-head touch or reset placement',async()=>{
 for(const h of ['L','R']){
  const {m,ribbon,tap,x,short}=await fullStack(h,false,320);
  delete ribbon.slidePosition;
  const {hand,fingers,row,primitive,subPrimitive}=ribbon;
  const seg={hand,fingers,row,primitive,subPrimitive};
  ribbon.slideRelays=[
   {...seg,startMs:ribbon.ms,endMs:short.endMs,handoffMode:null},
   {...seg,startMs:short.endMs,endMs:ribbon.endMs,handoffMode:'overlap_relay'}
  ];
  const s=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,'hybrid');
  const i=Math.round(tap.ms/dt);
  for(const p of s.tracks[h].tips)assert.notEqual(p.note[i-1],ribbon);
  assert(Math.abs(s.tracks[h].entries.get(i).center-x)<.01);
  assert.equal(createJudgment(m.pc,s,m.doc).final.score,1010000);
 }
});

test('a bilateral wide rub has two lanes of travel through the reversal',async()=>{
 const m=await prefill({chartText:'bpm 0 190\nbeat 0 4/4\nflick 96 0-15\nflick 112 0-15\nflick 128 0-15'});
 for(const n of m.doc.notes)Object.assign(n,{hand:'BOTH',fingers:['L2','L3','R2','R3'],primitive:'LOCKED_RUB',
  subPrimitive:'rub_protect',source:'human_edited',verified:true,contactX:null});
 const s=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,'hybrid');
 assert.equal(createJudgment(m.pc,s,m.doc).final.score,1010000);
 assert(!diagnose(m.pc,m.activeNotes,m.doc,s).some(e=>e.severity==='error'));
 for(let k=0;k<s.count;k++){
  const left=s.tracks.L.tips.filter(p=>p.note[k]),right=s.tracks.R.tips.filter(p=>p.note[k]);
  if(left.length&&right.length)assert(Math.max(...left.map(p=>p.x[k]))<Math.min(...right.map(p=>p.x[k])));
 }
});

test('a free wide FLICK starts beside the opposite held fingers in either direction',async()=>{
 for(const h of ['L','R']){
  const other=h==='L'?'R':'L';
  const m=await prefill({chartText:'bpm 0 190\nbeat 0 4/4\nhold 96..192 6-9\nflick 192 0-15'});
  const [hold,swipe]=m.doc.notes;
  Object.assign(hold,{hand:other,fingers:[other+'2',other+'3'],primitive:'PALM_JOIN',subPrimitive:'join',verified:true});
  Object.assign(swipe,{hand:h,fingers:[h+'2',h+'3'],primitive:'SWEEP_BLADE',subPrimitive:'flick',verified:true});
  const s=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,'hybrid');
  assert.equal(createJudgment(m.pc,s,m.doc).final.score,1010000);
  assert(!diagnose(m.pc,m.activeNotes,m.doc,s).some(e=>e.code==='HAND_COLLISION'));
  const {L,R}=s.evalPoseAt(swipe.ms);
  assert(R.wrist.x-L.wrist.x>=1.5);
 }
});

// The two SLIDEs share the ground head. Only the other hand needs to go
// to the sub-frame tail for AIR-HOLD. A perfect score alone misses a
// visible jump to that tail and back, since both ground heads are full width.
for(const hand of ['L','R'])for(const explicit of [true,false]){
 test('full-width stack keeps '+hand+' joined on the '+(explicit?'authored TAP anchor':'previous same-hand strike'),async()=>{
  // A sub-frame tail may round to the head frame or to the next one.
  for(const start of [304,320]){
   const {m,tap,ribbon,short,air,prior,x}=await fullStack(hand,explicit,start);
   const before=structuredClone(m.doc);
   for(const mode of ['hybrid','annotations_only']){
    const s=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
    const where=hand+' '+mode+' tick '+start;
    const pose=ms=>s.evalPoseAt(ms)[hand];
    const grip=ms=>{
     const down=pose(ms).fingers.filter(f=>f.pressed);
     assert.deepEqual(down.map(f=>f.id),[hand+'2',hand+'3'],where+' fingers at '+ms);
     return down.map(f=>f.tip.x);
    };
    const mean=xs=>(xs[0]+xs[1])/2;
    const entry=mean(grip(tap.ms));
    assert(Math.abs(mean(grip(prior.ms))-x)<.07,where+' prior');
    assert(Math.abs(entry-x)<.07,where+' expected '+x+', hit '+entry);
    const wrist=pose(prior.ms).wrist.x;
    assert(Math.abs(pose(tap.ms).wrist.x-wrist)<.55,where+' wrist shifted at the stack');
    for(let ms=prior.ms;ms<tap.ms;ms+=dt){
     assert(Math.abs(pose(ms).wrist.x-wrist)<.55,where+' wrist left the anchor before the stack at '+ms);
    }
    let previous=entry;
    for(let ms=tap.ms+dt;ms<ribbon.endMs-dt;ms+=dt){
     const pads=grip(ms),center=mean(pads);
     const [l,r]=spanAt(m.activeNotes[ribbon.eventIndex],ms);
     const target=l+(r-l)*ribbon.slidePosition;
     assert(pads.every(v=>v>=l-.03&&v<r+.03),where+' outside the ribbon at '+ms);
     assert((center-8)*(x-8)>=0,where+' jumped to the AIR side at '+ms);
     assert(center>=Math.min(x,target)-.1&&center<=Math.max(x,target)+.1,where+' overshot the grip at '+ms);
     assert(Math.abs(center-previous)<.5,where+' jump '+previous+' → '+center+' at '+ms);
     if(ms-tap.ms>=250){
      assert(Math.abs(center-target)<.07,where+' expected '+target+', got '+center+' at '+ms);
     }
     previous=center;
    }
    const judgment=createJudgment(m.pc,s,m.doc);
    for(const n of [tap,short,ribbon,air]){
     const hits=judgment.events.filter(e=>e.noteId===n.noteId);
     assert(hits.length&&hits.every(e=>e.tier===0),where+' '+n.kind+' #'+n.noteId);
    }
    assert.equal(judgment.final.score,1010000,where);
    assert.deepEqual(m.doc,before);
   }
  }
 });
}
