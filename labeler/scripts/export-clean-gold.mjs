// node labeler/scripts/export-clean-gold.mjs --out DIR [--charts 3-2,710-3] [--fallback-heuristic]
// Each .gold.json retains all label context. Use notes[].weight for the loss.
// report.json records the original counts, repairs, diagnostics and every non-JC.
import {mkdirSync,readFileSync,readdirSync,realpathSync,renameSync,writeFileSync,existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {randomUUID} from 'node:crypto';
import {verify} from '../../tools/labeler-server.mjs';
import {solve} from '../core/prefill.mjs';
import {airHandLinks,normalizeAirHands} from '../core/note-edits.mjs';
import {gestures,primitives,statistics,validateLabelDocument,verified,airborne} from '../core/schema.mjs';
import {createPoseSynth} from '../core/pose-synth.mjs';
import {diagnose} from '../core/diagnostics.mjs';
import {createJudgment} from '../core/judgment.mjs';
import {createSensorStream} from '../core/arcade-sensors.mjs';
import {dt,HZ} from '../../air-physics/air-sensor-refined.mjs';
import {FREE_LEN} from '../../runtime/v2/digit-ik.mjs';

const labels=fileURLToPath(new URL('../../output/labels',import.meta.url));
const mode='annotations_only';

// A strike on a sustain and a brace spanning an entire phrase are distinct.
const allowed={
  tap:['join','palm','beat','sweep','press','counter','rub_protect','rub_ex','cloth','air_dip','flick','palm_flick'],
  flick:['flick','palm_flick','palm','sweep','rub_protect'],
  hold:['join','palm','beat','press','counter','glide','brush','rub_sustain','fixed_brace']
};
allowed.slide=allowed.hold;
const identity=n=>({eventIndex:n.eventIndex,noteId:n.noteId,timeSec:n.ms/1000,kind:n.kind});
function repairGesture(n,label,repairs,segmentIndex=null){
  const before=label.subPrimitive;
  let sub=before;
  if(airborne(n)){
    if(!['air_dip','cloth'].includes(before))
      sub=n.kind==='air'||n.kind==='airaction'?'air_wave':'air_hold';
  }else{
    const choices=allowed[n.kind];
    if(!choices)throw Error('Unsupported kind '+n.kind);
    if(!choices.includes(sub)){
      if(verified(n))throw Error('Review unsupported ground label #'+n.noteId+' '+n.kind+'/'+sub);
      if(n.kind==='tap'&&sub==='glide')sub='sweep';
      else sub=choices[0];
    }
  }
  const primitive=primitives.find(p=>Object.hasOwn(gestures[p],sub));
  if(before===sub&&label.primitive===primitive)return;
  repairs.push({...identity(n),type:'primitive',segmentIndex,from:label.primitive+'/'+before,to:primitive+'/'+sub});
  Object.assign(label,{primitive,subPrimitive:sub});
}

export function normalizeGold(notes){
  const repairs=[],links=airHandLinks(notes,{includeSameTimeHolds:false});
  // Only fill unreviewed instantaneous heads. Never replace a reviewed
  // child's hand, or infer a long tail from its entry hand.
  for(const [i,group] of links){
    if(i===group[0])continue;
    const n=notes[i],parent=notes[group[0]];
    if(verified(n)||parent.tick!==n.tick)links.delete(i);
  }
  normalizeAirHands(notes,links,i=>{
    const n=notes[i];
    repairs.push({...identity(n),type:'hand',parentId:n.parentId,from:n.hand,to:notes[links.get(i)[0]].hand,
      previousFingers:n.fingers,removedPrimaryFinger:n.primaryFinger,firstRelayUpdated:!!n.slideRelays.length});
  });
  for(const n of notes){
    repairGesture(n,n,repairs);
    n.slideRelays.forEach((seg,i)=>repairGesture(n,seg,repairs,i));
  }
  return repairs;
}

export function weightNotes(notes,fallback=false){
  for(const n of notes)n.weight=+verified(n);
  // Chart order breaks ties for simultaneous attachments. Require an edited
  // neighbor on BOTH sides of a short run, each within 500 ms of the target.
  const pending=n=>n?.source==='solver_prefill'&&!verified(n);
  if(fallback)for(let i=0;i<notes.length;){
    if(!pending(notes[i])){i++;continue}
    const start=i;
    while(pending(notes[i]))i++;
    const left=notes[start-1],right=notes[i];
    if(i-start>=4||left?.source!=='human_edited'||right?.source!=='human_edited'||!verified(left)||!verified(right))continue;
    for(let j=start;j<i;j++){
      const n=notes[j];
      if(!n.ambiguous&&n.ms-left.ms<=500&&right.ms-n.ms<=500)n.weight=.7;
    }
  }
  const weights={0:0,0.7:0,1:0};
  for(const n of notes)weights[n.weight]++;
  return weights;
}

// Same 120 Hz rigid-chain invariant as tests/labeler.test.mjs.
function validRig(hand){
  return hand.fingers.length===5&&hand.fingers.every(({mcp,pip,dip,tip},i)=>{
    let length=0,prev;
    for(const j of [mcp,pip,dip,tip]){
      if(!Object.values(j).every(Number.isFinite))return false;
      if(prev)length+=Math.hypot(j.x-prev.x,3*(j.deckV-prev.deckV),j.z-prev.z);
      prev=j;
    }
    return Math.abs(length-FREE_LEN[i])<1e-5;
  });
}

export function ceiling(parsed,timeline,doc){
  const {pc,activeNotes}=parsed;
  const synth=createPoseSynth(pc,activeNotes,timeline,doc,mode,{ignoreProvenance:true});
  return assessReplay(parsed,doc,synth);
}

export function assessReplay({pc,activeNotes},doc,synth){
  const issues=diagnose(pc,activeNotes,doc,synth);
  doc.stats=statistics(doc,issues);
  // Count hard speed episodes (diagnostics merges adjacent samples), IR frames and invalid hand-frames.
  const overSpeed=issues.filter(i=>i.severity==='error'&&i.code.startsWith('OVERSPEED_')).length;
  const {frame}=createSensorStream(synth);
  let irWarp=0,rigErrs=0;
  for(let k=0;k<synth.count;k++){
    if(frame(k).irWarp)irWarp++;
    const pose=synth.evalPoseAt(k*dt);
    for(const side of ['L','R'])if(!validRig(pose[side]))rigErrs++;
  }
  const {events,final}=createJudgment(pc,synth,doc);
  const [JC,JUSTICE,ATTACK,MISS]=final.counts,total=events.length;
  const byId=new Map(doc.notes.map(n=>[n.noteId,n]));
  const drops=events.filter(e=>e.tier!==0).map(e=>{
    const n=byId.get(e.noteId);
    return {eventIndex:n?.eventIndex??null,noteId:e.noteId,timeSec:e.ms/1000,kind:e.kind,role:e.role,
      judgment:e.judgment,reason:e.reason??null,offsetMs:e.offsetMs,verified:n?verified(n):null};
  });
  const reviewedCounts=[0,0,0,0];
  for(const e of events)if(byId.has(e.noteId)&&verified(byId.get(e.noteId)))reviewedCounts[e.tier]++;
  return {mode:synth.mode,ignoreProvenance:synth.ignoreProvenance,reviewedCounts,hz:HZ,frames:synth.count,overSpeed,irWarp,rigErrs,score:final.score,total,JC,JUSTICE,ATTACK,MISS,
    attackMissRate:(ATTACK+MISS)/(total||1),drops,issues};
}

function safeOutput(out,input){
  if(!out)throw Error('Required: --out <directory>');
  const dir=path.resolve(out);
  let parent=dir;
  while(!existsSync(parent)){
    const next=path.dirname(parent);
    if(next===parent)throw Error('Invalid output directory');
    parent=next;
  }
  const target=path.resolve(realpathSync(parent),path.relative(parent,dir));
  for(const src of [input,labels]){
    if(!existsSync(src))continue;
    const rel=path.relative(realpathSync(src),target);
    if(!path.isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+path.sep))throw Error('Label directory is read-only');
  }
  mkdirSync(dir,{recursive:true});
  return dir;
}

function writeJSON(dest,value){
  // Replace a directory entry, never follow a pre-existing output file link.
  const tmp=dest+'.'+randomUUID()+'.tmp';
  writeFileSync(tmp,JSON.stringify(value,null,2)+'\n',{flag:'wx'});
  renameSync(tmp,dest);
}

export async function exportGold({out,charts,fallback=false,inputDir=labels}){
  const dir=safeOutput(out,inputDir);
  const suffix='.label.json';
  const available=readdirSync(inputDir).filter(f=>f.endsWith(suffix)).map(f=>f.slice(0,-suffix.length)).sort();
  const keys=charts??available;
  if(!keys.length)throw Error('No label files');
  for(const key of keys)if(!available.includes(key))throw Error('Missing chart: '+key);
  const reports=[];
  for(const key of keys){
    const doc=JSON.parse(readFileSync(path.join(inputDir,key+suffix),'utf8'));
    const savedStats=doc.stats;
    const defaults=doc.notes.filter(n=>n.verified===undefined);
    const {parsed,input}=await verify(doc,key);
    const repairs=defaults.map(n=>({...identity(n),type:'verified',from:null,to:n.verified}));
    repairs.push(...normalizeGold(doc.notes));
    doc.goldRepairs=repairs;
    validateLabelDocument(doc,parsed);
    const weights=weightNotes(doc.notes,fallback);
    const {timeline}=solve(input,parsed,doc.prefill.mode);
    const result=ceiling(parsed,timeline,doc);
    const report={key,savedStats,stats:doc.stats,weights,repairs,...result};
    reports.push(report);
    writeJSON(path.join(dir,key+'.gold.json'),doc);
    const {issues,drops,...summary}=result;
    console.log(JSON.stringify({key,...summary,stats:doc.stats,weights,repairs:repairs.length}));
    for(const drop of drops)console.log(JSON.stringify(drop));
  }
  writeJSON(path.join(dir,'report.json'),{fallbackHeuristic:fallback,charts:reports});
  return reports;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const {values}=parseArgs({options:{out:{type:'string'},charts:{type:'string'},'fallback-heuristic':{type:'boolean'}}});
  await exportGold({out:values.out,charts:values.charts?.split(',').map(s=>s.trim()),fallback:values['fallback-heuristic']});
}
