import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareMotion} from '../labeler/ui/motion-session.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {diagnose} from '../labeler/core/diagnostics.mjs';
import {setHand,mark} from '../labeler/core/note-edits.mjs';
import {dt} from '../air-physics/air-sensor-refined.mjs';

// Exercise the real worker handler and structured-clone boundary without
// requiring external SDK files. A silent UI-thread fallback must fail here.
test('worker samples, anchored motion, diagnostics and builtin scores match the synchronous editor',async t=>{
  const tasks=[],url=new URL('../labeler/motion-worker.mjs',import.meta.url);
  globalThis.self={};
  await import(url);
  globalThis.Worker=class{
    postMessage(message){
      tasks.push(message.task);
      self.postMessage=value=>this.onmessage({data:structuredClone(value)});
      void self.onmessage({data:structuredClone(message)});
    }
    terminate(){tasks.push('stop')}
  };
  t.after(()=>{delete globalThis.Worker;delete globalThis.self});
  const source={chartText:['bpm 0 175','beat 0 4/4','tap 96 12-15','  air up','tap 144 1-3',
    'flick 192 0-3','flick 208 4-7','flick 224 8-11','tap 240 12-15','hold 288..384 2-5','tap 360 12-13'].join('\n')};
  const direct=await prefill(source),s=await prepareMotion(url,source,'full',{});
  const note=s.doc.notes.find(n=>n.kind==='flick');
  setHand(note,'R');mark(note);
  for(const mode of ['hybrid','annotations_only','solver_only']){
    const expected=createPoseSynth(direct.pc,direct.activeNotes,direct.timeline,s.doc,mode);
    const actual=await s.motion.pose(s.doc,mode);
    for(let ms=0;ms<s.doc.chart.durationMs;ms+=dt*1.25)
      assert.deepEqual(actual.evalPoseAt(ms),expected.evalPoseAt(ms));
    const result=await s.motion.judge();
    const control=createJudgment(direct.pc,expected,s.doc);
    assert.deepEqual(result.events,control.events);
    assert.deepEqual(result.final,control.final);
    assert.deepEqual(await s.motion.inspect(),diagnose(direct.pc,direct.activeNotes,s.doc,expected));
    s.doc.wristAnchors.L=[{id:'x',x:4,zCm:3,deckV:.5,ms:note.ms,interp:'linear'}];
    actual.updateAnchors();expected.updateAnchors();
    assert.deepEqual(actual.evalPoseAt(note.ms),expected.evalPoseAt(note.ms));
  }
  s.motion.stop();
  assert.deepEqual(tasks,['prepare',...Array(3).fill(['pose','builtin','diagnose']).flat(),'stop']);
});
