import test from 'node:test';
import assert from 'node:assert/strict';
import {hitTest3D,cutAt3D} from '../labeler/core/perspective-3d.mjs';
import {drawRelayTags} from '../labeler/ui/stage3d-canvas.mjs';

function fixture(cuts){
  const scene={g:{width:640,height:360},cuts,heads:[],tails:[],bodies:[]};
  const labels=[];
  const ctx=new Proxy({fillText:(text,x,y)=>labels.push({text,x,y})},{get:(o,k)=>o[k]??(()=>{})});
  return {ctx,scene,labels};
}

test('adjacent relay ribbons keep both labels and the full painted lines independently draggable',()=>{
  const left={i:405,j:1,xL:295,xR:320,y:158.51,scale:.52,text:'L→R'};
  const right={i:406,j:2,xL:320,xR:345,y:158.95,scale:.52,text:'R→L'};
  for(const order of [[left,right],[right,left]]){
    const {ctx,scene,labels}=fixture(order);
    drawRelayTags(ctx,scene,[],new Set());
    assert.equal(labels.length,2);
    for(const q of order){
      const {x,y}=labels.find(b=>b.text===q.text);
      assert.equal(y,q.y);
      assert(q===left?x+17<left.xL:x-17>right.xR);
      for(const [dx,dy] of [[0,0],[-14,4],[14,-4]]){
        assert.equal(cutAt3D(scene,x+dx,y+dy),q);
        assert.equal(hitTest3D(scene,x+dx,y+dy),q);
      }
      for(const lineX of [q.xL+1,q.xR-1])assert.equal(cutAt3D(scene,lineX,y),q);
    }
  }
});

test('a blocked or hidden relay badge leaves no invisible target',()=>{
  const cut={i:2,j:1,xL:15,xR:40,y:104,scale:.35,text:'L→R'};
  const {ctx,scene,labels}=fixture([cut]);
  drawRelayTags(ctx,scene,[],new Set([cut.i]));
  assert.equal(labels.length,1);
  const {x,y}=labels[0];
  assert(x>cut.xR);
  drawRelayTags(ctx,scene,[],new Set());
  assert.equal(cutAt3D(scene,x,y),undefined);
  drawRelayTags(ctx,scene,[{x,y,w:36,h:16}],new Set([cut.i]));
  assert.equal(labels.length,1);
  assert.equal(cutAt3D(scene,x,y),undefined);
  assert.equal(cutAt3D(scene,20,y),cut);
});
