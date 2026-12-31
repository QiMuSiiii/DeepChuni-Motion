import test from 'node:test';
import assert from 'node:assert/strict';
import {noteList} from '../labeler/ui/note-list.mjs';

class Element {
  children=[];attrs={};style={};dataset={};
  classes=new Set();
  classList={toggle:(name,value)=>value?this.classes.add(name):this.classes.delete(name)};
  get firstChild(){return this.children[0]}
  get lastChild(){return this.children.at(-1)}
  get childElementCount(){return this.children.length}
  setAttribute(k,v){this.attrs[k]=v}
  remove(){if(this.parent)this.parent.children.splice(this.parent.children.indexOf(this),1)}
  append(...nodes){for(const n of nodes){n.remove();n.parent=this;this.children.push(n)}}
  prepend(n){n.remove();n.parent=this;this.children.unshift(n)}
  replaceChildren(...nodes){this.children=[];this.append(...nodes)}
}
const note=i=>({eventIndex:i,noteId:i,ms:i*80,l:1,r:3,kind:'tap',hand:'L',fingers:['L2'],
  primitive:'INDEP_PRESS',subPrimitive:'press',source:'solver_prefill'});

test('playback reuses note buttons without measuring on every frame and editing never leaves stale rows',t=>{
  const pending=new Element(),layer=new Element();
  let reads=0,y=0,resize;
  const el={firstElementChild:layer,focus(){},get clientHeight(){reads++;return 160},
    get scrollTop(){reads++;return y},set scrollTop(value){y=value}};
  const old={document:globalThis.document,ResizeObserver:globalThis.ResizeObserver};
  t.after(()=>Object.assign(globalThis,old));
  globalThis.document={getElementById:id=>id==='eventRows'?el:pending,createElement:()=>new Element()};
  globalThis.ResizeObserver=class{constructor(cb){resize=height=>cb([{contentRect:{height}}])}observe(){}};
  const s={doc:{notes:Array.from({length:200},(_,i)=>note(i))},now:0,selected:new Set([0])};
  const {refresh}=noteList(s,{seek(ms){s.now=ms},select(ids){s.selected=new Set(ids)}});
  refresh(1);resize(160);
  const initial=new Set(layer.children);
  reads=0;
  for(let i=0;i<120;i++){s.now=i*16;refresh(1)}
  assert.equal(reads,0);
  assert.deepEqual(new Set(layer.children),initial);
  assert.equal(layer.children.find(b=>b.classes.has('playing')).dataset.id,24);
  const click=(b,shiftKey=false)=>el.onclick({target:{closest:()=>b},shiftKey});
  y=2400;el.onscroll();
  const row=layer.children[4];
  assert.equal(row.dataset.id,60);
  y+=40;el.onscroll();
  assert.equal(layer.children[3],row);
  click(row);refresh(1);
  assert.deepEqual([...s.selected],[60]);
  const find=id=>layer.children.find(b=>b.dataset.id===id);
  click(find(62),true);refresh(1);
  assert.deepEqual([...s.selected],[60,61,62]);
  assert.equal(find(61).attrs['aria-pressed'],true);
  Object.assign(s.doc.notes[61],{verified:true,hand:'R',fingers:['R4']});refresh(2);
  assert.match(find(61).title,/右手独立指压 4/);
  assert.equal(find(61).lastChild.textContent,'✓');
  pending.onclick();assert.equal(find(61),undefined);
  for(const n of s.doc.notes)n.verified=true;
  refresh(3);assert.equal(layer.firstChild.className,'complete');
  s.doc.notes[40].verified=false;refresh(4);
  assert.equal(layer.firstChild.dataset.id,40);
  pending.onclick();
  resize(0);
  s.doc={notes:[{...note(0),kind:'flick'},note(1)]};s.selected=new Set([0]);s.now=0;
  refresh(4);resize(160);
  assert.equal(layer.children.length,2);
  assert.equal(layer.firstChild.children[1].textContent,'FLICK');
  assert.equal(layer.firstChild.attrs['aria-pressed'],true);
});
