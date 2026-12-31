import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as flush,setTimeout as wait} from 'node:timers/promises';

const elements={};
class Element extends EventTarget {
  children=[];dataset={};style={};scrollTop=0;value='';
  get childElementCount(){return this.children.length}
  get firstChild(){return this.children[0]}
  get lastChild(){return this.children.at(-1)}
  get lastElementChild(){return this.lastChild}
  remove(){if(this.parent)this.parent.children.splice(this.parent.children.indexOf(this),1)}
  append(c){c.remove();c.parent=this;this.children.push(c)}
  prepend(c){c.remove();c.parent=this;this.children.unshift(c)}
  replaceChildren(...children){this.children=[];for(const c of children)this.append(c)}
  before(c){elements[c.id]=c}
  setAttribute(){} add(){}
}
const tracks=Array.from({length:60},(_,i)=>({chartKey:i+'-3',id:i,d:3,title:'Song '+i,lv:'13',
  geometrySha256:'a'.repeat(64),labelTotal:10}));
const tick=ms=>wait(ms).then(flush);

test('online picker keeps search interactive through late progress, filtering and virtual scroll',async t=>{
  const calls=[],snapshots=[],late=Promise.withResolvers(),$=id=>elements[id]??=new Element();
  const env={location:{pathname:'/motion/index.html'},window:{},Option:Element,
    document:{createElement:()=>new Element(),getElementById:$},
    ResizeObserver:class{constructor(cb){this.observe=()=>cb([{contentRect:{height:200}}])}},
    parent:{deepChuniMotionSearch(q){
      calls.push(q);
      return q==='old'?late.promise:['7-3','2-3'];
    }},
    fetch:async(path,{signal})=>{
      if(path.endsWith('/progress')){
        const task=Promise.withResolvers();snapshots.push({...task,signal});
        return Response.json(await task.promise);
      }
      return Response.json({ok:true,signedIn:true,items:[{...tracks[7],mine:0,others:9}]});
    }};
  for(const [k,v] of Object.entries(env)){
    const old=Object.getOwnPropertyDescriptor(globalThis,k);
    Object.defineProperty(globalThis,k,{value:v,configurable:true});
    t.after(()=>{if(old)Object.defineProperty(globalThis,k,old);else delete globalThis[k]});
  }
  const {catalogModal}=await import('../labeler/ui/catalog-modal.mjs');
  const picker=catalogModal(async path=>path==='/api/catalog'?{tracks,studioCatalog:{available:true}}:{items:[]},()=>{});
  const dialog=$('library'),box=$('query'),results=$('results'),rows=results.firstChild.firstChild;
  const keys=()=>rows.children.map(el=>el.dataset.key);
  const close=()=>{dialog.open=false;dialog.dispatchEvent(new Event('close'))};
  t.after(close);
  await picker.refresh();
  dialog.open=true;
  await picker.refresh();
  box.value='han';box.oninput({isComposing:true});
  await tick(55);assert.deepEqual(calls,[]);
  box.value='汉';box.dispatchEvent(new Event('compositionend'));
  for(const value of ['汉堡','汉堡王']){box.value=value;box.oninput({})}
  await tick(55);
  assert.deepEqual(calls,['汉堡王']);
  assert.deepEqual(keys(),['7-3','2-3'],'host ranking works before global progress arrives');
  snapshots[0].resolve({ok:true,items:[{...tracks[7],reviewed:10,total:10}]});
  await tick(90);
  assert.equal(rows.firstChild.dataset.completion,'complete');
  assert.equal(rows.firstChild.lastChild.lastChild.textContent,'他人已标记 9 节');
  $('completionFilter').value='unfinished';await $('completionFilter').onchange();
  assert.deepEqual(keys(),['2-3']);
  assert.deepEqual(calls,['汉堡王'],'the same query is reused across filters and progress updates');

  $('completionFilter').value='';box.value='old';const pending=$('sort').onchange();
  box.value='710';await $('sort').onchange();
  late.resolve(['1-3']);await pending;
  assert.deepEqual(keys(),['7-3','2-3'],'late results cannot replace a newer search');
  box.value='';box.oninput({});
  results.scrollTop=1000;results.onscroll();
  const before=rows.children.slice();
  results.scrollTop+=50;results.onscroll();
  assert.equal(rows.firstChild,before[1]);
  results.scrollTop-=50;results.onscroll();
  assert.equal(rows.firstChild,before[0]);

  close();dialog.open=true;await picker.refresh();
  close();dialog.open=true;await picker.refresh();
  assert(snapshots[1].signal.aborted);
  snapshots[2].resolve({ok:true,items:[]});await flush();
  snapshots[1].resolve({ok:true,items:[{...tracks[0],reviewed:10,total:10}]});await flush();
  assert.equal(rows.firstChild.dataset.key,'0-3','a superseded opening cannot change priority');
});
