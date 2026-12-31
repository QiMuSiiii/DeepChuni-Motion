import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {assessReplay} from '../labeler/scripts/export-clean-gold.mjs';
export {propose} from '../labeler/core/hybrid.mjs';

export function replay(ctx,doc,previewProposals=false){
  const synth=createPoseSynth(ctx.pc,ctx.activeNotes,ctx.timeline,doc,'hybrid',{previewProposals});
  const {issues,drops,...metrics}=assessReplay(ctx.parsed,doc,synth);
  const hard=issues.filter(i=>i.severity==='error');
  const types={};
  for(const e of hard)types[e.code]=(types[e.code]??0)+1;
  const errors=hard.length;
  return {...metrics,errors,types,hard,warnings:issues.filter(i=>i.severity==='warn').length,
    drops,physical:!(errors+metrics.overSpeed+metrics.irWarp+metrics.rigErrs)};
}
