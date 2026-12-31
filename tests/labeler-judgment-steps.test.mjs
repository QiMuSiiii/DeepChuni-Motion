import test from 'node:test';
import assert from 'node:assert/strict';
import {judgmentSteps,neighbors} from '../labeler/core/judgment-steps.mjs';
test('step by actual replay frames and select co-judged notes once',()=>{
  const a=judgmentSteps([{ms:100,resolvedMs:125,noteId:0},{ms:120,resolvedMs:110,noteId:1},
    {ms:125,noteId:2},{ms:125,noteId:2},{ms:200,noteId:2}]);
  assert.deepEqual(a,[{ms:110,noteIds:[1]},{ms:125,noteIds:[0,2]},{ms:200,noteIds:[2]}]);
  assert.deepEqual(neighbors(a,125),{prev:a[0],next:a[2],index:2});
  assert.deepEqual(neighbors(a,130),{prev:a[1],next:a[2],index:2});
  assert.equal(neighbors(a,110).prev,undefined);
  assert.equal(neighbors(a,200).next,undefined);
  assert.deepEqual(neighbors([],0),{prev:undefined,next:undefined,index:0});
});
