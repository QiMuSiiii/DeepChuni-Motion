import test from 'node:test';
import assert from 'node:assert/strict';
import {catalogProgress,filterAndSortCatalog} from '../labeler/core/catalog-filter.mjs';

const geometrySha256='a'.repeat(64);
const track=(id,lv,d=3)=>({id,d,chartKey:id+'-'+d,title:'Test '+id,geometrySha256,lv,labelTotal:500,total:990});
const row=(t,reviewed)=>({chartKey:t.chartKey,geometrySha256,reviewed,total:t.labelTotal});
const snapshot=(...items)=>({ok:true,items});

test('completion requires exact verified counts on the same geometry, not combo, saves or rounded percentages',()=>{
  const t=track(1,'12');
  assert.deepEqual(catalogProgress(snapshot(row(t,500)))(t),{state:'complete',reviewed:500,total:500});
  assert.deepEqual(catalogProgress(snapshot(row(t,499)))(t),{state:'unfinished',reviewed:499,total:500});
  assert.deepEqual(catalogProgress(snapshot())(t),{state:'unfinished',reviewed:0,total:500});
  for(const bad of [{total:0,reviewed:0},{total:990,reviewed:990},{reviewed:501},{reviewed:4.1},
    {reviewed:-1},{geometrySha256:'b'.repeat(64)}]){
    assert.equal(catalogProgress(snapshot({...row(t,500),...bad}))(t).state,'unknown');
  }
  for(const data of [null,{ok:false,items:[]},{ok:true},{}]){
    assert.equal(catalogProgress(data)(t).state,'unknown');
  }
  assert.equal(catalogProgress(snapshot())({...t,geometrySha256:null}).state,'unknown');
  assert.equal(catalogProgress(null)({...t,saved:{verifiedRatio:1}}).state,'unknown');
});

test('local legacy saves can prove completion, unrelated historical projects cannot',()=>{
  const t=track(1,'12'),saved={verifiedCount:500,totalNotes:500};
  const lookup=catalogProgress(null,{local:true});
  assert.equal(lookup({...t,saved}).state,'complete');
  assert.equal(lookup({...t,saved,savedChartKey:'other'}).state,'unknown');
  assert.equal(lookup({...t,saved:{...saved,verifiedCount:499,verifiedRatio:1}}).state,'unfinished');
  assert.equal(lookup(t).state,'unknown');
  assert.equal(catalogProgress(snapshot(),{local:true})({...t,geometrySha256:null}).state,'unfinished');
});

test('priority puts unfinished 10 and up first without disturbing other sort, source or search modes',()=>{
  const raw=[track(1,'13'),track(2,'9+'),track(3,'10'),track(4,'10+',2),track(5,'15'),track(6,'14+')];
  raw[1].aliases=['汉堡王'];raw[3].catalogSource='builtin';
  const lookup=catalogProgress(snapshot(row(raw[0],500),row(raw[2],30),row(raw[3],499),{...row(raw[5],500),total:600}));
  const tracks=raw.map(t=>({...t,progress:lookup(t)}));
  const ids=opts=>filterAndSortCatalog(tracks,{sort:'priority',...opts}).map(t=>t.id);
  assert.deepEqual(ids(),[3,4,5,2,6,1]);
  assert.deepEqual(ids({completion:'unfinished'}),[3,4,5,2]);
  assert.deepEqual(ids({completion:'complete'}),[1]);
  assert.deepEqual(ids({completion:'unknown'}),[6]);
  assert.deepEqual(ids({completion:'unfinished',level:'<=9+'}),[2]);
  assert.deepEqual(ids({completion:'unfinished',source:'builtin',diff:2}),[4]);
  assert.deepEqual(ids({sort:'lv_desc'}),[5,6,1,4,3,2]);
  assert.deepEqual(ids({sort:'id_asc'}),[1,2,3,4,5,6]);
  assert.deepEqual(ids({query:'汉堡王'}),[2]);
  assert.deepEqual(ids({query:'test'}),[1,2,3,4,5,6]);
  const ranking=new Map([['1-3',0],['5-3',1],['2-3',2]]);
  assert.deepEqual(ids({query:'曲师:Test',ranking}),[1,5,2]);
  assert.deepEqual(ids({ranking,completion:'unfinished'}),[5,2]);
  assert.deepEqual(tracks.map(t=>t.id),[1,2,3,4,5,6]);
});
