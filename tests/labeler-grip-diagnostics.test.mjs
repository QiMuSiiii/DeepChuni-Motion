import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {splitRelay} from '../labeler/core/schema.mjs';
import {setHand,mark} from '../labeler/core/note-edits.mjs';
import {dt,onDeck} from '../air-physics/air-sensor-refined.mjs';
const chart=(body,bpm=150)=>prefill({chartText:'bpm 0 '+bpm+'\nbeat 0 4/4\n'+body});
const make=(n,h,op='press',digits='4')=>{
 setHand(n,h);mark(n);n.slideRelays=[];
 Object.assign(n,{primitive:op==='press'?'INDEP_PRESS':op==='sweep'?'SWEEP_BLADE':'PALM_JOIN',subPrimitive:op,fingers:[...digits].map(d=>h+d)});
};
const compose=(m,mode='hybrid')=>createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
const issues=(m,s)=>diagnose(m.pc,m.activeNotes,m.doc,s);
const spans=(m,s)=>issues(m,s).filter(e=>e.code==='FINGER_SPAN_OVERFLOW');

test('overlapping slides can share a grip, but fixed contacts and separated keys stay hard constraints',async()=>{
  for(const mode of ['hybrid','annotations_only']){
    const m=await chart('slide 96 0-15 -> 288 0-15\nslide 96 0-15 -> 288 0-15');
    const [a,b]=m.doc.notes;
    make(a,'L','palm','4');make(b,'L','join','2345');
    a.slidePosition=1;b.slidePosition=0;
    const s=compose(m,mode);
    assert.equal(s.evalPoseAt(a.ms).L.fingers.filter(onDeck).length,4);
    const info=issues(m,s).find(e=>e.code==='SLIDE_GRIP_ADJUSTED');
    assert.equal(info.severity,'info');assert.match(info.message,/触点中心 X/);
    assert.deepEqual(spans(m,s),[]);
    delete a.slidePosition;delete b.slidePosition;
    a.contactX=15;b.contactX=1;
    assert(spans(m,compose(m,mode)).some(e=>e.noteIds.length===2));
    const far=await chart('slide 96 0-1 -> 288 0-1\nslide 96 14-15 -> 288 14-15');
    for(const n of far.doc.notes){make(n,'R','palm','2345');n.slidePosition=.5}
    assert(spans(far,compose(far,mode)).some(e=>e.noteIds.length===2));
  }
});

test('continuous lateral slide travel and an unscored fan-out after the last held tick do not require stretching',async()=>{
  const m=await chart('slide 96 0-3 -> 120 12-15 -> 192 12-15 -> 216 0-3 -> 288 0-3',278);
  make(m.doc.notes[0],'L');
  const s=compose(m);
  const travel=Array.from({length:7},(_,i)=>s.evalPoseAt(m.doc.notes[0].ms+i*dt).L.fingers[3]);
  assert(travel.every(onDeck));
  assert(travel.at(-1).tip.x>travel[0].tip.x+2);
  assert.deepEqual(spans(m,s),[]);
  const q=await chart('slide 96 0-3 -> 180 0-3 -> 192 14-15\n  airhold -> 288\ntap 192 0-3');
  for(const n of q.doc.notes){
    if(n.kind==='airhold'){setHand(n,'R');mark(n)}
    else make(n,'L','join','23');
  }
  assert.deepEqual(spans(q,compose(q)),[]);
});

test('four real ring finger restrikes keep the high-speed jack warning',async()=>{
  const m=await chart('tap 96 12-15\ntap 120 9-11\ntap 144 12-15\ntap 168 9-11',180);
  for(const n of m.doc.notes)make(n,'R');
  const s=compose(m);
  for(const n of m.doc.notes){
    assert(!onDeck(s.evalPoseAt(n.ms-dt).R.fingers[3]));
    assert(onDeck(s.evalPoseAt(n.ms).R.fingers[3]));
  }
  const jack=issues(m,s).find(e=>e.code==='SINGLE_FINGER_JACK');
  assert.match(jack.message,/无名指连续四击，平均间隔 83\.3 ms/);
  assert.equal(jack.severity,'warn');assert.deepEqual(jack.noteIds,[0,1,2,3]);
});

test('wrist warnings target the moving hand and its relay, never a closer opposite-hand note',async()=>{
  for(const kind of ['slide','airhold','relay','idle']){
    const body=kind==='airhold'?'tap 96 0-3\n  airhold -> 384\n':kind==='idle'?'':'slide 96 0-3 -> 384 0-3\n';
    const m=await chart(body+'tap 192 12-15');
    for(const n of m.doc.notes){
      if(n.kind==='airhold'){setHand(n,'L');mark(n)}
      else make(n,n.l===0&&kind!=='relay'?'L':'R');
    }
    if(kind==='relay')splitRelay(m.doc.notes[0],600);
    const s=compose(m,'annotations_only');
    // During a brief lift a relay still owns the wrist, even with no tip claim.
    if(kind==='relay')for(const tip of s.tracks.L.tips)tip.note[96]=null;
    const spike={...s,sample(h,ms,k){
      const w=s.sample(h,ms,k);
      return h==='L'&&k===96?{...w,x:w.x+2}:w;
    }};
    const found=issues(m,spike);
    for(const code of ['OVERSPEED_X','OVERSPEED_ARM','RAPID_REV']){
      const e=found.find(e=>e.hand==='L'&&e.code===code&&e.ms<=800&&e.endMs>=800);
      assert(e,kind+' '+code);
      assert.deepEqual(e.noteIds,kind==='idle'?[]:[kind==='airhold'?1:0]);
    }
  }
});
