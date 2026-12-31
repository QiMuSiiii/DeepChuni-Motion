import test from 'node:test';
import assert from 'node:assert/strict';
import {prefill} from '../labeler/core/prefill.mjs';
import {buildColumns,computeLayout,computeLod,headBounds,hitTestMulti,hitLayersMulti} from '../labeler/core/multicolumn-layout.mjs';

async function scene(lines,zoom=2){
  const {pc,doc,activeNotes}=await prefill({chartText:['bpm 0 150','beat 0 4/4',...lines].join('\n')});
  const L=computeLayout(buildColumns(pc,2),{width:840,height:650},{zoom});
  const shapes=[],bodies=[];
  for(const [i,p] of activeNotes.entries()){
    const q={n:doc.notes[i],p,active:false,color:'#ddeeff'};
    shapes.push({...q,...headBounds(L,L.tickToCol(L.toTick(p.ms)),p,computeLod(L))});
    if(p.endMs>p.ms)bodies.push(q);
  }
  function hit({x,y}){
    const top=hitTestMulti(shapes,bodies,L,x,y),ids=hitLayersMulti(shapes,bodies,L,x,y);
    if(top)assert.equal(ids[0],top.n.eventIndex,'first layer agrees with the ordinary pick');
    assert.equal(new Set(ids).size,ids.length);
    return ids;
  }
  return {L,shapes,bodies,hit,at:(tick,lane)=>L.msToPoint(L.toMs(tick),lane)};
}

test('multi: two crossing SLIDEs and AIR-HOLD remain reachable below a TAP head',async()=>{
  const {hit,at,bodies}=await scene([
    'mine 48 0-2','slide 96 0-3 -> 384 12-15','slide 96 12-15 -> 384 0-3',
    'tap 96 6-9','  airhold -> 384','tap 240 6-9'
  ]);
  assert.deepEqual(bodies.map(q=>q.n.eventIndex),[0,2,3]);
  assert.deepEqual(hit(at(240,8)),[4,3,2,0]);
  assert.deepEqual(hit(at(210,8)),[3,2,0]);
  assert.deepEqual(hit(at(210,6)),[2,0]);
  assert.deepEqual(hit(at(240,1)),[]);
  assert.deepEqual(hit(at(168,5)),[0]);
});

test('multi: stacked heads, offset AIR and coincident bodies are deduplicated at overview zoom',async()=>{
  const {shapes,hit,at}=await scene(['tap 96 6-9','  airhold -> 384','slide 96 6-9 -> 384 6-9'],.5);
  const air=shapes.find(q=>q.p.kind==='airhold');
  const {x}=at(96,8);
  assert.deepEqual(hit(at(96,8)),[2,0,1]);
  assert.deepEqual(hit({x,y:(air.top+air.bottom)/2}),[1,2]);
  assert.deepEqual(hit(at(240,8)),[2,1]);
});

test('multi: continued strips, end lines and blank column margins never leak into adjacent columns',async()=>{
  const {L,hit,at}=await scene(['hold 576..768 0-3','slide 576 6-9 -> 960 6-9','hold 768..960 12-15']);
  const edge=lane=>({x:L.laneToX(0,lane),y:L.colTop(0)});
  assert.deepEqual(hit(edge(2)),[0]);
  assert.deepEqual(hit(edge(8)),[1]);
  assert.deepEqual(hit(edge(14)),[]);
  assert.deepEqual(hit(at(768,2)),[]);
  assert.deepEqual(hit(at(768,8)),[1]);
  assert.deepEqual(hit(at(768,14)),[2]);
  assert.deepEqual(hit(at(864,8)),[1]);
  assert.deepEqual(hit({x:L.trackLeft(1)-8,y:L.baselineY}),[]);
  assert.deepEqual(hit({x:L.laneToX(1,8),y:L.baselineY+5}),[]);
});
