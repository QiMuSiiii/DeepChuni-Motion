import test from 'node:test';
import assert from 'node:assert/strict';
import {loopFor,noteSelection,describeNote} from '../labeler/ui/note-list.mjs';

test('range labels preserve a fixed origin, skip filtered rows and support reverse selection',()=>{
  const rows=[1,2,5,8,10];
  assert.deepEqual(noteSelection(rows,new Set([8]),8,2,true,false),{anchor:8,ids:[2,5,8]});
  assert.deepEqual(noteSelection(rows,new Set([1,5,8]),8,2,true,true),{anchor:8,ids:[1,5,8,2]});
  assert.deepEqual(noteSelection(rows,new Set([2]),2,2,false,true),{anchor:2,ids:[]});
  assert.deepEqual(noteSelection(rows,new Set([4]),4,2,true,false),{anchor:2,ids:[2]});
});
test('a loop covers the current measure or complete selected holds and stays inside the song',()=>{
  const s={doc:{chart:{durationMs:4000},notes:[{ms:100,endMs:120},{ms:1230,endMs:3800}]},
    selected:new Set([1]),pc:{measures:[{startMs:1000,endMs:2000}]}};
  assert.deepEqual(loopFor(s,0),{start:1000,end:2000});
  s.selected.add(0);
  assert.deepEqual(loopFor(s,0),{start:0,end:4000});
});
test('note list keeps both hands and the per-hand finger order',()=>{
  const row=describeNote({kind:'tap',isEx:true,hand:'BOTH',fingers:['L2','L3','R2','R3'],primitive:'PALM_JOIN',subPrimitive:'join',ms:1230});
  assert.deepEqual(row,{kind:'EX',action:'并指拍',hand:'双',digits:'23/23',time:'00:01.230'});
});
