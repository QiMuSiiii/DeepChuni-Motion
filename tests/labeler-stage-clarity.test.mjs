import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {readSensors} from '../labeler/core/arcade-sensors.mjs';
import {createLxnsStageGeometry,stageScene,hitTest3D,hiSpeedToApproachMs} from '../labeler/core/perspective-3d.mjs';
import {DEFAULT_VIEW_STATE} from '../labeler/ui/view-state.mjs';
import {chartCanvas,actionLabel} from '../labeler/ui/chart-canvas.mjs';
import {drawActionTags,noteReadout} from '../labeler/ui/stage3d-canvas.mjs';
import {drawLocalStage} from '../labeler/ui/local-stage.mjs';
import {drawDeck} from '../labeler/ui/hand-preview.mjs';

const noop=()=>{};
function canvas(w,h){
  const labels=[];
  const c=new Proxy({
    fillText:(text,x,y)=>labels.push({text,x,y,font:c.font}),
    createLinearGradient:()=>({addColorStop:noop}),
    measureText:text=>({width:text.length*9})
  },{get:(o,k)=>o[k]??noop});
  return {width:w,height:h,clientWidth:w,clientHeight:h,labels,style:{},getContext:()=>c,
    addEventListener:noop,setPointerCapture:noop};
}
async function fixture(){
  const m=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 96 1-4\ntap 96 13-16\nslide 480 2-5 -> 720 9-12'});
  const synth=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc);
  return {...m,synth,view:{...DEFAULT_VIEW_STATE,viewMode:'stage3d'},now:m.doc.notes[0].ms-50,
    selected:new Set(),issues:[],mines:[]};
}

test('raised labels stay readable on a 640px screen and resolve the actual note',async()=>{
  const s=await fixture();
  const g=createLxnsStageGeometry(640,360),el=canvas(640,360);
  const scene=stageScene(g,s.now,hiSpeedToApproachMs(8),s.activeNotes,s.doc.notes);
  drawActionTags(el.getContext(),scene,[]);
  for(const i of [0,1]){
    const q=scene.heads.find(e=>e.i===i),b=q.badgeBox;
    assert(b&&b.bottom<=q.top&&b.bottom-b.top>=18);
    assert.equal(hitTest3D(scene,(b.left+b.right)/2,(b.top+b.bottom)/2).i,i);
    assert.equal(hitTest3D(scene,(q.xL+q.xR)/2,q.y).i,i);
  }
  assert(el.labels.every(l=>/1[2-9]px/.test(l.font)));
  const note={...s.doc.notes[2],hand:'L',subPrimitive:'join',fingers:['L2','L3'],
    slideRelays:[{startMs:100,endMs:200,hand:'R',fingers:['R4'],primitive:'INDEP_PRESS',subPrimitive:'press'}]};
  assert.equal(actionLabel(note,68),'L并 23');
  assert.deepEqual(noteReadout(note,101),{side:'右手',hand:'R',action:'独立指压',type:'SLIDE',fingers:'4无'});
});

test('a single click seeks to label onset despite synchronous selection redraw; the body only selects',async t=>{
  const s=await fixture(),el=canvas(640,360),controls={},seek=[];
  globalThis.document={querySelector:k=>controls[k]??={},addEventListener:noop};
  globalThis.window={devicePixelRatio:1};
  t.after(()=>{delete globalThis.document;delete globalThis.window});
  const v=chartCanvas(el,s,{pause:noop,seek:ms=>seek.push(ms),
    select:ids=>{s.selected=new Set(ids);v.draw()}});
  v.draw();
  const label=el.labels.find(e=>e.text.startsWith('L'));
  assert(label);
  const click=(x,y)=>{el.onpointerdown({button:0,offsetX:x,offsetY:y});el.onpointerup()};
  click(label.x,label.y);
  assert.deepEqual(seek,[s.doc.notes[0].ms]);
  const scene=stageScene(createLxnsStageGeometry(640,360),s.now,hiSpeedToApproachMs(8),s.activeNotes,s.doc.notes);
  const q=scene.heads.find(n=>n.i===1);
  click((q.xL+q.xR)/2,q.y);
  assert.deepEqual([...s.selected],[1]);
  assert.equal(seek.length,1);
});

test('asset-free stage and deck render the current contact sample, without retiming or altering pose',async()=>{
  const s=await fixture(),deck=canvas(640,160),el=canvas(640,360),ctx=el.getContext();
  const g=createLxnsStageGeometry(640,360);
  for(const now of [s.now+50,s.now+50+1000/120,s.now+50]){
    s.now=now;
    const scene=stageScene(g,now,hiSpeedToApproachMs(8),s.activeNotes,s.doc.notes);
    const pose=s.synth.evalPoseAt(now),copy=structuredClone(pose);
    const sensors=drawDeck(deck.getContext(),640,160,pose,[],now,false);
    assert.deepEqual(sensors,readSensors(copy));assert.deepEqual(pose,copy);
    drawLocalStage(ctx,scene,s,deck,false);
  }
  assert.equal(el.labels.filter(l=>l.text==='本地 3D').length,3);
  assert(deck.labels.some(l=>l.text==='左手'));
  assert(deck.labels.some(l=>l.text==='右手'));
});
