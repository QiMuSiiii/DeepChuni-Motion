import test from 'node:test';
import assert from 'node:assert/strict';
import {chartCanvas} from '../labeler/ui/chart-canvas.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {createLxnsStageGeometry,DEPTH_ORIGIN} from '../labeler/core/perspective-3d.mjs';
import {DEFAULT_VIEW_STATE} from '../labeler/ui/view-state.mjs';
import {goSection,sectionAt,selectSection} from '../labeler/ui/mobile.mjs';
import {applyQuick} from '../labeler/ui/quick-actions.mjs';
import {mark} from '../labeler/core/note-edits.mjs';

const noop=()=>{};
async function fixture(){
  const data=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\ntap 96 1-4\ntap 96 13-16\ntap 288 5-8\ntap 2208 4-7'});
  return {...data,touch:{multi:false},now:data.doc.notes[0].ms,selected:new Set([0]),
    view:{...DEFAULT_VIEW_STATE,viewMode:'stage3d'}};
}
test('mobile sections use chart measure indices, include chords and never mark during navigation',async()=>{
  const s=await fixture(),before=structuredClone(s.doc);
  const api={pause:noop,seek:ms=>{s.now=ms},select:ids=>{s.selected=new Set(ids)}};
  const i=s.doc.notes[0].measureIndex;
  assert.deepEqual(sectionAt(s,i).notes.map(n=>n.noteId),[0,1,2]);
  assert(selectSection(s,api,i));assert.deepEqual([...s.selected],[0,1,2]);
  assert(goSection(s,api,i+1));assert.equal(s.selected.size,0);
  assert.equal(s.now,s.pc.measures[i+1].startMs);
  assert(!goSection(s,api,-1));assert(!selectSection(s,api,i+1));
  assert(goSection(s,api,s.doc.notes[3].measureIndex));
  assert.deepEqual([...s.selected],[3]);
  assert.deepEqual(s.doc,before);
});

test('single taps seek, multiple taps accumulate and a drag moves the time without editing',async t=>{
  const s=await fixture(),seeks=[],controls={},commits=[];
  globalThis.document={querySelector:key=>controls[key]??={},addEventListener:noop};
  globalThis.window={devicePixelRatio:1};
  t.after(()=>{delete globalThis.document;delete globalThis.window});
  const c=new Proxy({createLinearGradient:()=>({addColorStop:noop})},{get:(o,k)=>o[k]??noop});
  const el={clientWidth:390,clientHeight:225,style:{},getContext:()=>c,setPointerCapture:noop,addEventListener:noop};
  const api={pause:noop,select:ids=>{s.selected=new Set(ids)},seek:ms=>seeks.push(ms),
    snapshot:ids=>({ids:[...ids],notes:ids.map(i=>structuredClone(s.doc.notes[i]))}),mark,commit:v=>commits.push(v)};
  const chart=chartCanvas(el,s,api);
  chart.draw();
  const g=createLxnsStageGeometry(el.clientWidth,el.clientHeight);
  const ev=(lane,dy=0)=>{
    const p=g.projectLane(lane,DEPTH_ORIGIN);
    return {button:0,pointerId:1,pointerType:'touch',offsetX:p.x,offsetY:p.y+dy};
  };
  const tap=lane=>{el.onpointerdown(ev(lane));el.onpointerup({...ev(lane),type:'pointerup'})};
  tap(14);
  assert.deepEqual(seeks,[s.now]);assert.deepEqual([...s.selected],[1]);
  s.touch.multi=true;
  tap(2);assert.deepEqual([...s.selected],[1,0]);
  tap(14);assert.deepEqual([...s.selected],[0]);assert.equal(seeks.length,1);
  el.onpointerdown(ev(.1,-15));el.onpointermove(ev(15.9,6));el.onpointerup({...ev(15.9,6),type:'pointerup'});
  assert.deepEqual(new Set(s.selected),new Set([0,1]));
  assert.equal(applyQuick(s,api,'R','join'),2);assert.equal(commits.length,1);
  assert.deepEqual(s.doc.notes.slice(0,2).map(n=>[n.hand,n.verified]),[['R',true],['R',true]]);
  s.touch.multi=false;
  el.onpointerdown(ev(2));el.onpointermove(ev(2,-38));el.onpointerup({...ev(2,-38),type:'pointerup'});
  assert(seeks.at(-1)<s.now);assert.equal(commits.length,1);
  el.onpointerdown(ev(14));el.onpointercancel({type:'pointercancel',pointerType:'touch'});
  assert.equal(seeks.length,2);assert.equal(s.selected.size,2);
});
