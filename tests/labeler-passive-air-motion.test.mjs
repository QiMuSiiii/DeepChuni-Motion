import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {airTailPlan} from '../labeler/core/air-tails.mjs';
import {airHandLinks,mark,normalizeAirHands,noteTransaction,setHand} from '../labeler/core/note-edits.mjs';
import {describeNote} from '../labeler/ui/note-list.mjs';

const load=lines=>prefill({chartText:['bpm 0 150','beat 0 4/4',...lines].join('\n')});
const synth=(m,mode)=>createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
const events=(m,s)=>createJudgment(m.pc,s,m.doc).events;
const children=['air up','air down','airhold -> 480','airslide h4 -> 480 2-4 h5'];

for(const mode of ['hybrid','annotations_only']){
  test(mode+': passive AIR leaves the parent contact and all uncovered sensor checks in place',async()=>{
    for(const child of children){
      const m=await load(['tap 96 0-3','  '+child]);
      const [ground,a]=m.doc.notes;
      const solver=events(m,synth(m,'solver_only'));
      const before=structuredClone(a);
      a.ignoreAirMotion=true;
      const s=synth(m,mode),j=events(m,s);
      assert.equal(j.length,solver.length);
      assert.equal(j.find(e=>e.noteId===ground.noteId).tier,0);
      const air=j.filter(e=>e.noteId===a.noteId);
      assert.ok(air.length>0&&air.every(e=>e.tier===3),child);
      for(const h of ['L','R']){
        assert.ok(Math.max(...s.tracks[h].z)<4);
        assert.ok(!s.tracks[h].airStrike?.some(Boolean));
      }
      assert.deepEqual(events(m,synth(m,'solver_only')).map(e=>e.tier),solver.map(e=>e.tier));
      delete a.ignoreAirMotion;
      assert.deepEqual(a,before);
      assert.ok(events(m,synth(m,mode)).some(e=>e.noteId===a.noteId&&e.tier===0),child);
    }
  });
  test(mode+': a simultaneous swing from the other hand covers the borrowed waves and body',async()=>{
    for(const child of children){
      const m=await load(['tap 96 0-3','  '+child,'tap 96 12-15','  '+child.replace('2-4','12-14')]);
      const [,a,,b]=m.doc.notes;
      setHand(a,'L');mark(a);setHand(b,'R');mark(b);
      a.ignoreAirMotion=true;
      const s=synth(m,mode),j=events(m,s);
      assert.ok(Math.max(...s.tracks.L.z)<4);
      assert.ok(Math.max(...s.tracks.R.z)>10);
      assert.ok(j.some(e=>e.noteId===a.noteId));
      assert.ok(j.every(e=>e.tier===0),child);
    }
  });
}

test('hybrid suppresses the original solver swing after a hand change and preserves the unedited ground note',async()=>{
  const m=await load(['tap 96 0-3','  air up']);
  const [ground,a]=m.doc.notes;
  const orig=structuredClone(ground);
  setHand(a,'R');mark(a);a.ignoreAirMotion=true;
  const s=synth(m,'hybrid');
  assert.deepEqual(events(m,s).map(e=>e.tier),[0,3]);
  assert.deepEqual(ground,orig);
  assert.equal(describeNote(a).action,'借挥');
  assert.equal(describeNote(a).digits,'');
});

test('linking the ground hand cannot rewrite a borrowed hand, or vice versa',async()=>{
  const m=await load(['tap 96 0-3','  air up']);
  const [ground,a]=m.doc.notes;
  const links=airHandLinks(m.doc.notes);
  a.ignoreAirMotion=true;
  const tx=noteTransaction({...m,airLinks:links},{snapshot:ids=>({ids,notes:[]}),mark,commit(){}});
  tx.apply(n=>setHand(n,'R'),true,[1],{assignHand:true});
  assert.equal(ground.hand,'L');
  assert.equal(normalizeAirHands(m.doc.notes,links),0);
  tx.apply(n=>setHand(n,'L'),true,[0],{assignHand:true});
  tx.finish();
  assert.equal(a.hand,'R');
  delete a.ignoreAirMotion;
  assert.equal(normalizeAirHands(m.doc.notes,links),1);
  assert.equal(a.hand,'L');
});

test('a borrowed endpoint never forces a landing, including an explicit lower setting',async()=>{
  const m=await load(['tap 96 0-3','  airhold -> 480']);
  const [,a]=m.doc.notes;
  a.airAction.tailMotion='lower';
  assert.deepEqual(airTailPlan(a,m.doc.notes).hands,[a.hand]);
  a.ignoreAirMotion=true;
  assert.deepEqual(airTailPlan(a,m.doc.notes).hands,[]);
  assert.equal(a.airAction.tailMotion,'lower');
});
