import {dt} from '../../air-physics/air-sensor-refined.mjs';
import {airborne,sides} from './schema.mjs';

// Older labels used the AIR action itself for a downward swing.
export function tailMotion(n){
  const a=n.airAction;
  if(a?.tailMotion==='hold')return 'hold';
  return a?.motion==='lower'||a?.tailMotion==='lower'?'lower':'auto';
}
export const headDown=n=>n?.kind!=='airhold'&&n?.airAction?.motion==='lower';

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
