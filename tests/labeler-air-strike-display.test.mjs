import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createLxnsStageGeometry} from '../labeler/core/perspective-3d.mjs';
import {hands} from '../labeler/ui/local-stage.mjs';

function summaries(pose,width){
  const labels=[],height=width/4;
  const ctx=new Proxy({
    createLinearGradient:()=>({addColorStop(){}}),
    measureText:text=>({width:String(text).length*(width>370?12:10)}),
    fillText(text,x,y,space){
      if(y!==height*.49)return;
      assert.ok(ctx.measureText(text).width<=space,'action fits without shrinking');
      assert.ok(x>=space/2&&x+space/2<=width);
      labels[x<width/2?0:1]=text;
    }
  },{get:(o,k)=>o[k]??(()=>{})});
  const deck={width:1920,height:480,clientWidth:width,clientHeight:height,getContext:()=>ctx};
  hands(deck,createLxnsStageGeometry(width,width*9/16),{now:0,synth:{evalPoseAt:()=>pose}});
  return labels;
}

test('AIR HOLD strike is per hand, fits compact decks and clears when the pose changes',async()=>{
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 96 0-3'});
  const pose=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc).evalPoseAt(0);
  pose.L.activeSummaryCn='左手并指';
  pose.R.activeSummaryCn='右手保持';
  for(const [width,strike] of [[224,'挥击'],[320,'滞空挥击'],[640,'滞空挥击']]){
    pose.L.airStrike=true;pose.R.airStrike=false;
    assert.deepEqual(summaries(pose,width),[strike,'保持']);
    pose.R.airStrike=true;
    assert.deepEqual(summaries(pose,width),[strike,strike]);
    pose.L.airStrike=false;
    assert.deepEqual(summaries(pose,width),['并指',strike]);
    delete pose.R.airStrike;
    assert.deepEqual(summaries(pose,width),['并指','保持']);
  }
});
