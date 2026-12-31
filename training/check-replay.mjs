// Compare stored human decisions with and without editor metadata.
// The engine sees the same chart and sensor trajectory on both passes.
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createSensorStream} from '../labeler/core/arcade-sensors.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {verify} from '../tools/labeler-server.mjs';
import {solve} from '../labeler/core/prefill.mjs';
import {dt} from '../air-physics/air-sensor-refined.mjs';
import {trainKeys,dir} from './prepare.mjs';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const read=file=>JSON.parse(readFileSync(file,'utf8'));
const {sources}=read(dir+'sources.json'),report={};
for(const key of trainKeys){
  const source='output/labels/'+key+'.label.json';
  assert.equal(createHash('sha256').update(readFileSync(source)).digest('hex'),sources[key].raw);
  const doc=read(dir+'gold/'+key+'.gold.json'),{input,parsed}=await verify(doc,key);
  const {timeline}=solve(input,parsed);
  const synth=d=>createPoseSynth(parsed.pc,parsed.activeNotes,timeline,d,'annotations_only',{ignoreProvenance:true});
  const a=synth(doc),copy=structuredClone(doc);
  for(const n of copy.notes){n.source='solver_prefill';n.verified=!n.verified}
  const b=synth(copy),af=createSensorStream(a),bf=createSensorStream(b);
  assert.equal(a.count,b.count);
  for(let k=0;k<a.count;k++){
    const x=a.evalPoseAt(k*dt),y=b.evalPoseAt(k*dt);
    for(const h of ['L','R']){
      assert.deepEqual(x[h].wrist,y[h].wrist);
      for(let i=0;i<5;i++)assert.deepEqual(x[h].fingers[i].tip,y[h].fingers[i].tip);
    }
    assert.deepEqual(af.frame(k),bf.frame(k));
  }
  const hybrid=createPoseSynth(parsed.pc,parsed.activeNotes,timeline,read(source),'hybrid');
  const judgments=s=>createJudgment(parsed.pc,s,doc).events;
  const mixed=judgments(hybrid),pure=judgments(a);
  assert.equal(mixed.length,pure.length);
  report[key]={identicalFrames:a.count,rawSha256:sources[key].raw,
    drops:pure.flatMap((e,i)=>e.tier<2?[]:[{noteId:e.noteId,timeMs:e.ms,kind:e.kind,
      sensor:e.sensor,role:e.role,variant:e.variant,pure:e.judgment,reason:e.reason,mixed:mixed[i].judgment,
      mixedOffsetMs:mixed[i].offsetMs}])};
  console.log(key,a.count,'frames, metadata independent');
}
writeFileSync(dir+'frames.json',JSON.stringify(report,null,2));
