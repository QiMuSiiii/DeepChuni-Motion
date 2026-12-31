import test from 'node:test';
import assert from 'node:assert/strict';
import {AIR_HOLD_Y,createLxnsStageGeometry,stageScene,hitLayers3D,hitTest3D} from '../labeler/core/perspective-3d.mjs';

const note=(kind,ms,endMs,l=5,r=10)=>({kind,l,r,ms,endMs});
function make(events,width=960,height=540){
  const labels=events.map((n,i)=>({...n,eventIndex:100+i,noteId:700+i,slideRelays:n.relays??[]}));
  return stageScene(createLxnsStageGeometry(width,height),1000,600,events,labels);
}
const point=(s,lane,ms,y=0)=>s.g.projectLane(lane,s.zAt(ms),y);
const at=(s,p)=>hitLayers3D(s,p.x,p.y);
const pick=(s,p,after)=>hitTest3D(s,p.x,p.y,after);
const badge=p=>({left:p.x-10,right:p.x+10,top:p.y-6,bottom:p.y+6});

test('AIR HOLD cannot hide overlapping ground bodies even with all heads off screen',()=>{
  for(const [w,h] of [[960,540],[390,420]]){
    const s=make([note('hold',800,1600),note('slide',810,1600),
      note('airhold',800,1260),note('hold',800,1600,13,15)],w,h);
    const p=point(s,8,1150);
    assert.equal(s.heads.length,0);
    assert.notEqual(s.unproject(p.x,p.y,AIR_HOLD_Y).ms,s.unproject(p.x,p.y).ms);
    assert.deepEqual(at(s,p),[102,101,100]);
    assert.equal(pick(s,p).worldY,AIR_HOLD_Y);
    assert.equal(pick(s,p,102).worldY,0);
    assert.deepEqual([undefined,102,101,100,999].map(a=>pick(s,p,a).n.eventIndex),[102,101,100,102,102]);
    assert.deepEqual(at(s,point(s,8,1500)),[101,100]);
    assert.deepEqual(at(s,point(s,14,1150)),[103]);
    for(const [x,y] of [[0,-1],[w/2,h+1],[-1,h/2],[w+1,0]]){
      assert.deepEqual(hitLayers3D(s,x,y),[]);
      assert.equal(hitTest3D(s,x,y,102),undefined);
    }
  }
});

test('a head and body of the same note appear once, while direct badges and relay cuts always win',()=>{
  const ground=note('hold',800,1600);
  ground.relays=[{startMs:800},{startMs:1150}];
  const s=make([ground,note('slide',1100,1600),note('airhold',800,1260),note('tap',1320,1320,0,1)]);
  const head=point(s,8,1100);
  assert.deepEqual(at(s,head),[101,102,100]);
  assert.equal(pick(s,head,101).n.eventIndex,102);
  const cut=point(s,8,1150);
  assert.deepEqual(at(s,cut),[100,102,101]);
  assert.equal(pick(s,cut,100),s.cuts[0]);
  const tap=s.heads.find(q=>q.n.eventIndex===103);
  tap.badgeBox=badge(head);
  assert.deepEqual(at(s,head),[103,101,102,100]);
  assert.equal(pick(s,head,103),tap);
  s.cuts[0].badgeBox=badge(head);
  assert.equal(pick(s,head,100),s.cuts[0]);
  assert.deepEqual(at(s,head).slice(0,1),[100]);
});

test('AIR HOLD tail line cycles to a hidden ribbon, but the tail badge remains a direct target',()=>{
  const s=make([note('hold',800,1600),note('airhold',800,1260)]);
  const tip=point(s,8,1260,AIR_HOLD_Y);
  assert.deepEqual(at(s,tip),[101,100]);
  assert.equal(pick(s,tip).tail,true);
  assert.equal(pick(s,tip,101).n.eventIndex,100);
  s.tails[0].badgeBox=badge(tip);
  assert.equal(pick(s,tip,101),s.tails[0]);
  assert.deepEqual(at(s,tip),[101,100]);
});

test('slide overlap follows each projected branch and not the bounding box of the entire stroke',()=>{
  const a=note('slide',800,1500,0,3);
  a.nodes=[{ms:800,l:0,r:3},{ms:1150,l:12,r:15},{ms:1500,l:0,r:3}];
  const s=make([a,note('slide',800,1500,6,9),note('hold',850,1500,6,9)]);
  assert.deepEqual(at(s,point(s,8,1150)),[102,101]);
  assert.deepEqual(at(s,point(s,14,1150)),[100]);
  assert.deepEqual(at(s,point(s,8,1325)),[102,101,100]);
  assert.deepEqual(at(s,point(s,1,1150)),[]);
});
