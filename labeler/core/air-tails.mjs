import {dt} from '../../air-physics/air-sensor-refined.mjs';
import {arcadeJudgments,attachedToGroundTail,windows} from './arcade-spec.mjs';
import {airborne,sides} from './schema.mjs';

// Older labels used the AIR action itself for a downward swing.
export function tailMotion(n){
  const a=n.airAction;
  if(a?.tailMotion==='hold')return 'hold';
  return a?.motion==='lower'||a?.tailMotion==='lower'?'lower':'auto';
}
export const headDown=n=>n?.kind!=='airhold'&&n?.airAction?.motion==='lower';

// A DOWN on a ground tail normally starts its round trip before the arrow.
// Reserve the head strike and one JC contact for the last surviving tick
// on the releasing hand. The other hand can already be in flight.
export function groundTailFlights(pc,labels){
  const notes=new Map(pc.notes.map(p=>[p.id,p])),release=new Map();
  let throughMs=0;
  for(const a of pc.notes){
    const p=notes.get(a.parentId);
    if(!attachedToGroundTail(a,p))continue;
    if(a.kind==='air')release.set(p.id,Math.round(p.ms/dt));
    // Keep the sensor stream open for a final wave or ACTION, without
    // moving the chart's end or any judgment.
    const window=a.airDir?.startsWith('down')?windows.airDown:windows.airUp;
    throughMs=Math.max(throughMs,a.ms+window.at(-1)[1]);
    if(a.kind!=='air')throughMs=Math.max(throughMs,a.endMs+windows.action.at(-1)[1]);
  }
  const earliest={L:new Map(),R:new Map()};
  if(release.size){
    for(const j of arcadeJudgments(pc,notes)){
      if(j.role!=='tick'||!release.has(j.noteId))continue;
      const first=Math.ceil((j.ms+windows.groundBody[0][0])/dt-1e-9);
      release.set(j.noteId,Math.max(release.get(j.noteId),first));
    }
    for(const p of labels)if(release.has(p.noteId)){
      for(const h of sides(p.slideRelays.at(-1)?.hand??p.hand))earliest[h].set(p.noteId,release.get(p.noteId));
    }
  }
  return {earliest,throughMs};
}

// Chart order lets the overlay, pose planner and replay resolve the same
// landing without rescanning the chart for every visible tail.
export function airTailPlan(n,notes){
  const motion=tailMotion(n),hands=[],ground=[];
  if(n.kind!=='airhold'||motion==='hold')return {hands,ground};
  const owners=sides(n.slideRelays?.at(-1)?.hand??n.hand);
  if(motion==='lower')hands.push(...owners);
  let lo=0,hi=notes.length;
  while(lo<hi){
    const i=(lo+hi)>>>1;
    if(notes[i].ms<n.endMs-20)lo=i+1;else hi=i;
  }
  for(let i=lo;i<notes.length&&notes[i].ms<=n.endMs+20;i++){
    const o=notes[i],pad=['tap','hold','slide','flick'].includes(o.kind);
    if(!pad&&!(airborne(o)&&headDown(o)&&Math.round(o.ms/dt)===Math.round(n.endMs/dt)))continue;
    const shared=owners.filter(h=>sides(o.hand).includes(h));
    if(pad&&shared.length)ground.push(o);
    for(const h of shared)if(!hands.includes(h))hands.push(h);
  }
  return {hands,ground};
}
