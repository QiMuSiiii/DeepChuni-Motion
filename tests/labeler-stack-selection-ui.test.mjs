import assert from 'node:assert/strict';
import test from 'node:test';
import {prefill} from '../labeler/core/prefill.mjs';
import {inspector} from '../labeler/ui/inspector.mjs';

test('stack selection works from any head or a mixed chord without editing the labels',async t=>{
  const s=await prefill({chartText:[
    'bpm 0 150','beat 0 4/4','tap 96 12-15','tap 96 0-7',
    'hold 96..384 0-7','slide 96 0-7 -> 384 8-15','slide 96 0-7 -> 288 2-9',
    'hold 480..624 0-7','tap 768 0-3','  airhold -> 960','tap 864 0-3'
  ].join('\n')});
  const original=structuredClone(s.doc);
  const previous={document:globalThis.document,Option:globalThis.Option};
  t.after(()=>Object.assign(globalThis,previous));
  const elements=[],calls=[];
  globalThis.document={createElement(tag){
    const el={tag,append(){},add(){},classList:{add(){},toggle(){}},setAttribute(){}};
    elements.push(el);return el;
  }};
  globalThis.Option=class {};
  const render=inspector({append(){},replaceChildren(){elements.length=0}},s,{
    select(ids,range,layers){
      assert.equal(layers,s.hitLayers);
      calls.push({ids,range});s.selected=new Set(ids);render();
    },
    edit(){assert.fail('Selecting a stack must not change a label')}
  });
  const ids=s.doc.notes.filter(n=>n.tick===96&&['hold','slide'].includes(n.kind)).map(n=>n.eventIndex);
  const parent=s.doc.notes.find(n=>n.kind==='tap'&&n.l===0).eventIndex;
  const other=s.doc.notes.find(n=>n.kind==='tap'&&n.l===12).eventIndex;
  const show=(...selected)=>{
    s.selected=new Set(selected);s.now=s.doc.notes[selected[0]].ms;render();
    return elements.find(el=>el.tag==='button'&&el.textContent.startsWith('选中叠条'));
  };
  assert.equal(ids.length,3);
  for(const selected of [[parent],...ids.map(i=>[i]),[other,ids[1]],[parent,...ids]]){
    const button=show(...selected);
    assert.equal(button?.textContent,'选中叠条（3）');
    button.onclick();
    assert.deepEqual(calls.at(-1),{ids,range:true});
    assert.deepEqual(s.doc,original);
  }
  assert.equal(show(other),undefined);
  const lone=s.doc.notes.find(n=>n.kind==='hold'&&n.tick===480).eventIndex;
  assert.equal(show(lone),undefined);
  const current=()=>elements.filter(e=>e.className?.includes('layer-main'));
  assert.equal(current().length,0);
  // A regular head may be the only handle on an AIR HOLD.
  const air=s.doc.notes.find(n=>n.kind==='airhold').eventIndex;
  show(s.doc.notes.find(n=>n.kind==='tap'&&n.tick===768).eventIndex);
  assert.equal(current().length,1);
  assert.match(current()[0].textContent,/AIR HOLD/);
  // An actual click can hit bodies whose head times differ. Deduplicate
  // repeated candidates and preserve them while switching and combining.
  s.hitLayers=[air,ids[0],ids[1],air,parent];
  const all=show(parent);
  assert.equal(current().length,4);
  assert.equal(all.textContent,'选中叠条（3）');
  all.onclick();
  assert.deepEqual(calls.at(-1),{ids,range:true});
  current().find(e=>e.textContent.includes('AIR HOLD')).onclick();
  assert.deepEqual(calls.at(-1),{ids:[air],range:false});
  elements.find(e=>e.title?.startsWith('加入选区 #'+ids[0]+' ')).onclick();
  assert.deepEqual(calls.at(-1),{ids:[air,ids[0]],range:true});
  elements.find(e=>e.title?.startsWith('移出选区 #'+air+' ')).onclick();
  assert.deepEqual(calls.at(-1),{ids:[ids[0]],range:false});
  assert.deepEqual(s.doc,original);
});
