import test from 'node:test';
import assert from 'node:assert/strict';
import {inspector} from '../labeler/ui/inspector.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {mark,noteTransaction,restoreNotes} from '../labeler/core/note-edits.mjs';
import {splitRelay,validateLabelDocument} from '../labeler/core/schema.mjs';

async function panel(t){
  const s=await prefill({chartText:'bpm 0 150\nbeat 0 4/4\nslide 96 0-15 -> 768 6-7\nslide 96 0-15 -> 768 8-9\ntap 384 4-7'});
  const [first,second,tap]=s.doc.notes;
  first.slideRelays=[];
  assert(splitRelay(first,first.ms+(first.endMs-first.ms)/2));
  first.contactX=5;
  second.contactX=null;
  second.slidePosition=.75;
  const history=[],nodes=[];
  const old={document:globalThis.document,Option:globalThis.Option};
  t.after(()=>Object.assign(globalThis,old));
  globalThis.Option=class {};
  globalThis.document={createElement(tag){
    const attrs=new Map();
    const item={tag,append(c){c.parent=this},add(){},setAttribute:(k,v)=>attrs.set(k,v),attrs,
      classList:{add(){},toggle(){}}};
    nodes.push(item);return item;
  }};
  const api={mark,snapshot:ids=>({ids,notes:ids.map(i=>structuredClone(s.doc.notes[i]))}),
    edit(...args){const tx=noteTransaction(s,api);tx.apply(...args);tx.finish()},
    commit(snap){history.push(snap);render()}};
  const render=inspector({replaceChildren(){nodes.length=0},append(){}},s,api);
  const select=(...notes)=>{s.selected=new Set(notes.map(n=>n.eventIndex));render()};
  return {s,first,second,tap,history,select,
    preset:name=>nodes.find(n=>n.parent?.className==='slide-presets'&&n.textContent===name),
    slider:()=>nodes.find(n=>n.type==='range'),absolute:()=>nodes.find(n=>n.title==='横向 X'),
    undo(){const prev=history.pop();restoreNotes(s,prev,api.snapshot([...prev.ids]));render()}};
}

test('dragging previews the relative grip and commits one undo without changing a relay or stacked sibling',async t=>{
  const {s,first,slider,select,history,undo}=await panel(t);
  const before=structuredClone(s.doc.notes);
  select(first);
  const range=slider();
  assert.equal(range.attrs.get('aria-valuetext'),'起点 X 5');
  for(const v of ['0','0.33','0.91']){
    range.value=v;range.oninput();
    assert.equal(range.attrs.get('aria-valuetext'),'左起 '+Math.round(+v*100)+'%');
  }
  assert.equal(history.length,0);
  assert.deepEqual(s.doc.notes,before);
  range.onchange();
  assert.equal(history.length,1);
  assert.equal(first.contactX,null);
  assert.equal(first.slidePosition,.91);
  assert(first.verified);
  assert.deepEqual(first.slideRelays,before[0].slideRelays);
  assert.deepEqual(s.doc.notes.slice(1),before.slice(1));
  validateLabelDocument(s.doc,s.parsed);
  undo();
  assert.deepEqual(s.doc.notes,before);
});

test('presets apply only to slides, accept both edges, and switch cleanly between automatic, relative and absolute',async t=>{
  const {s,first,second,tap,select,slider,preset,absolute,history}=await panel(t);
  const before=structuredClone(s.doc.notes);
  select(tap);
  assert(!slider());
  select(tap,first,second);
  assert.equal(slider().attrs.get('aria-valuetext'),'多种位置');
  for(const [name,value] of [['偏左',.25],['居中',.5],['偏右',.75],['自动',undefined]]){
    preset(name).onclick();
    assert.equal(preset(name).attrs.get('aria-pressed'),'true');
    assert.deepEqual(history.at(-1).ids,[0,1]);
    for(const [i,n] of [first,second].entries()){
      assert.equal(n.slidePosition,value);
      assert.equal(n.contactX,null);
      assert.equal(n.hand,before[i].hand);
      assert.deepEqual(n.fingers,before[i].fingers);
    }
    assert.deepEqual(tap,before[2]);
  }
  select(first);
  for(const edge of [0,1]){
    const range=slider();
    range.value=String(edge);range.onchange();
    assert.equal(first.slidePosition,edge);
    const x=absolute();
    x.value='4.5';x.onchange();
    assert.equal(first.contactX,4.5);
    assert(!Object.hasOwn(first,'slidePosition'));
    validateLabelDocument(s.doc,s.parsed);
  }
  preset('自动').onclick();
  assert.equal(first.contactX,null);
  assert.equal(first.slidePosition,undefined);
});
