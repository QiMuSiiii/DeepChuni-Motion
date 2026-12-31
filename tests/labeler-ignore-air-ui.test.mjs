import assert from 'node:assert/strict';
import test from 'node:test';
import {airGroupIndices,inspector,command} from '../labeler/ui/inspector.mjs';
import {mark,noteTransaction,restoreNotes} from '../labeler/core/note-edits.mjs';
import {splitRelay,validateLabelDocument} from '../labeler/core/schema.mjs';
import {prefill} from '../labeler/core/prefill.mjs';

test('AIR HOLD groups use a shared tail and at most 25 ms from first to last head',()=>{
  const endMs=89142.85714285714;
  const notes=Array.from({length:7},(_,i)=>({kind:'airhold',ms:88778.57142857143+i*25/7,endMs}));
  notes.push({kind:'airhold',ms:88800,endMs:endMs+1},
    {kind:'airhold',ms:88804,endMs},{kind:'air',ms:endMs,airDir:'down'},
    {kind:'air',ms:endMs,airDir:'up'},{kind:'air',ms:endMs+.01,airDir:'up'});
  notes.forEach((n,i)=>n.eventIndex=i);
  for(const head of notes.slice(0,7))
    assert.deepEqual(airGroupIndices(notes,[head]),[0,1,2,3,4,5,6]);
  assert.deepEqual(airGroupIndices(notes,[notes[9]]),[9,10]);
  assert.deepEqual(airGroupIndices(notes,[notes[0],notes[8]]),[]);
  notes[8].ms=notes[0].ms+25;
  assert.deepEqual(airGroupIndices(notes,[notes[0]]),[0,1,2,3,4,5,6,8]);
});

async function setup(t){
  const chartText=['bpm 0 175','beat 0 4/4',...Array.from({length:7},(_,i)=>
    'tap '+(960+i)+' '+2*i+'-'+(2*i+1)+'\n  airhold -> 1104'),
    'tap 1104 4-6\n  air down','tap 1104 9-11\n  air up','tap 1105 13-14\n  air up'].join('\n');
  const s=await prefill({chartText});
  s.view={tapAirSameHand:true};
  const hold=s.doc.notes[1];
  hold.airAction.tailMotion='lower';
  splitRelay(hold,(hold.ms+hold.endMs)/2);
  const original={document:globalThis.document,Option:globalThis.Option};
  t.after(()=>Object.assign(globalThis,original));
  const elements=[],history=[];
  globalThis.document={createElement(tag){
    const e={tag,append(){},add(){},classList:{add(){},toggle(){}},setAttribute(k,v){this[k]=v}};
    elements.push(e);return e;
  }};
  globalThis.Option=class {};
  const api={mark,pause(){},
    select(ids,range,layers){s.selected=new Set(ids);s.rangeSelected=range;s.hitLayers=layers;render()},
    snapshot:ids=>({ids,notes:ids.map(i=>structuredClone(s.doc.notes[i]))}),
    commit:before=>{history.push(before);render()},
    edit(...args){const tx=noteTransaction(s,api);tx.apply(...args);tx.finish()}};
  const render=inspector({append(){},replaceChildren(){elements.length=0}},s,api);
  const button=text=>elements.find(e=>e.tag==='button'&&e.textContent===text);
  const toggle=()=>button('忽略 AIR 动作');
  return {s,api,elements,history,button,toggle};
}

test('select a staggered seven-hold fan, exclude one layer and ignore six with one undo',async t=>{
  const {s,api,elements,history,button,toggle}=await setup(t);
  const original=structuredClone(s.doc);
  s.now=s.doc.notes[5].ms;
  api.select([5],false,[5,4,7]);
  button('选中同组 AIR（7）').onclick();
  assert.equal(s.rangeSelected,true);
  assert.deepEqual([...s.selected],[1,3,5,7,9,11,13]);
  elements.find(e=>e.title?.startsWith('移出选区 #11 ')).onclick();
  assert.equal(history.length,0);
  assert.deepEqual(s.doc,original);
  toggle().onclick();
  assert.equal(history.length,1);
  assert.deepEqual(history[0].ids,[1,3,5,7,9,13]);
  assert.equal(toggle()['aria-pressed'],'true');
  const expected=structuredClone(original);
  for(const i of s.selected){
    mark(expected.notes[i]);expected.notes[i].ignoreAirMotion=true;
  }
  assert.deepEqual(s.doc,expected);
  validateLabelDocument(s.doc,s.parsed);
  restoreNotes(s,history[0],api.snapshot(history[0].ids));
  assert.deepEqual(s.doc,original);
});

test('air-only selection and mixed toggles never touch adjacent ground heads or other beats',async t=>{
  const {s,api,history,button,toggle}=await setup(t);
  const ids=s.doc.notes.filter(n=>n.kind==='air').map(n=>n.eventIndex);
  const before=structuredClone(s.doc.notes);
  api.select([0]);
  assert.equal(toggle(),undefined);
  command(s,api,'ignoreAirMotion');
  assert.equal(history.length,0);
  api.select([ids[0]]);
  button('选中同组 AIR（2）').onclick();
  assert.deepEqual([...s.selected],ids.slice(0,2));
  s.doc.notes[ids[0]].ignoreAirMotion=true;
  api.select([0,1,...ids.slice(0,2)]);
  assert.equal(toggle()['aria-pressed'],'mixed');
  toggle().onclick();
  assert.deepEqual(history[0].ids,[1,ids[1]]);
  toggle().onclick();
  for(const i of [1,...ids.slice(0,2)]){
    assert(!Object.hasOwn(s.doc.notes[i],'ignoreAirMotion'));
    mark(before[i]);
  }
  assert.deepEqual(s.doc.notes,before);
  toggle().onclick();command(s,api,'reset');
  assert(s.doc.notes.every(n=>!Object.hasOwn(n,'ignoreAirMotion')));
  validateLabelDocument(s.doc,s.parsed);
});
