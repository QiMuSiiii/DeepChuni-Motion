import test from 'node:test';
import assert from 'node:assert/strict';
import {dt,onDeck} from '../air-physics/air-sensor-refined.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {mark,setHand,syncFirst} from '../labeler/core/note-edits.mjs';
import {chooseTechnique} from '../labeler/ui/inspector.mjs';

const frame=n=>Math.round(n.ms/dt);
function play(m,mode){
  return createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
}
function label(n,hand,tech){
  setHand(n,hand);chooseTechnique(n,tech);syncFirst(n);mark(n);
}
const load=lines=>prefill({chartText:['bpm 0 175','beat 0 4/4',...lines].join('\n')});
for(const mode of ['annotations_only','hybrid'])for(const hand of ['R','L']){
  const other=hand==='R'?'L':'R';
  const lane=(l,r)=>hand==='R'?l+'-'+r:(15-r)+'-'+(15-l);
  test(mode+' '+hand+' sweeps through successive narrow FLICKs with one grounded reversal',async()=>{
    const m=await load([9,6,3,6,9].map((l,i)=>'flick '+(96+i*16)+' '+lane(l,l+2)));
    const notes=m.doc.notes;
    for(const n of notes)label(n,hand,'sweep');
    const synth=play(m,mode),xs=[];
    for(let k=frame(notes[0]);k<=frame(notes.at(-1));k++){
      const down=synth.evalPoseAt(k*dt)[hand].fingers.filter(onDeck);
      assert.deepEqual(down.map(f=>f.id),[hand+'2',hand+'3']);
      const x=(down[0].tip.x+down[1].tip.x)/2;
      xs.push(hand==='R'?x:16-x);
    }
    assert.ok(Math.min(...xs)<5&&xs[0]>10&&xs.at(-1)>10);
    const turn=xs.indexOf(Math.min(...xs));
    for(let i=1;i<xs.length;i++){
      assert.ok(Math.abs(xs[i]-xs[i-1])<.83);
      assert.ok(i<=turn?xs[i]<=xs[i-1]+.02:xs[i]>=xs[i-1]-.02);
    }
    assert.ok(createJudgment(m.pc,synth,m.doc).events.every(e=>e.tier===0));
    for(const n of notes)n.gestureGroupId='one-stroke';
    const grouped=play(m,mode);
    assert.deepEqual(grouped.tracks[hand].x,synth.tracks[hand].x);
  });

  test(mode+' '+hand+' bridges adjacent stacked heads while the other hand takes off towards two AIRs',async()=>{
    const m=await load(['tap 96 '+lane(0,3)+' ex up','  air up','tap 96 '+lane(4,11)+' ex up','  air up',
      'slide 96 '+lane(4,11)+' -> 168 '+lane(5,10),'tap 96 '+lane(12,15)+' ex up',
      'slide 96 '+lane(12,15)+' -> 168 '+lane(11,14)]);
    for(const n of m.doc.notes){
      const outer=n.l===(hand==='R'?0:12);
      label(n,outer||n.kind==='air'?other:hand,n.kind==='air'&&outer?'air_wave':'palm');
    }
    const s=play(m,mode),k=frame(m.doc.notes[0]);
    const toward=x=>hand==='R'?x:16-x;
    const pose=s.evalPoseAt(k*dt);
    const pads=pose[hand].fingers.filter(onDeck).map(f=>toward(f.tip.x));
    assert.equal(pads.filter(x=>x<12).length,2);
    assert.equal(pads.filter(x=>x>=12).length,2);
    assert.ok(Math.abs(toward(pose[other].wrist.x)-2)<.15);
    const reach=toward(s.evalPoseAt((k+14)*dt)[other].wrist.x);
    assert.ok(Math.abs(reach-6)<.3);
    assert.ok(toward(s.evalPoseAt((k+27)*dt)[hand].wrist.x)<11.4);
    const heads=createJudgment(m.pc,s,m.doc).events.filter(e=>e.ms===m.doc.notes[0].ms);
    assert.equal(heads.length,7);
    assert.ok(heads.every(e=>e.tier===0));
  });
}

test('sweeping TAPs are not treated as FLICK, and a new grip breaks the automatic bridge',async()=>{
  const m=await load(['tap 96 5-7','flick 192 9-11','flick 232 6-8']);
  for(const n of m.doc.notes)label(n,'R','sweep');
  m.doc.notes[2].fingers=['R4'];
  const s=play(m,'annotations_only');
  const [tap,a,b]=m.doc.notes;
  assert.ok(!s.evalPoseAt((frame(tap)+5)*dt).R.fingers.some(onDeck));
  assert.ok(!s.evalPoseAt((frame(b)-2)*dt).R.fingers.some(onDeck));
  assert.equal(s.evalPoseAt(frame(a)*dt).R.control,'sweep');
});
