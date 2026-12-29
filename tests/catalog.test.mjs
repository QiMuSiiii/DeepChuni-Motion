import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {compileChart} from '../web/lexer.mjs';
import {extractNoteFeatures} from '../runtime/feature-extractor.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const root=new URL('../',import.meta.url);
const file=rel=>readFileSync(new URL(rel,root),'utf8');
const data=file('data/catalog.js').trim();
assert.match(data,/^window\.DeepChuniData=\{.*\};$/s);
const meta=JSON.parse(data.slice(data.indexOf('=')+1,-1));
test('package version, model pair and catalogue agree',()=>{
  const pkg=JSON.parse(file('package.json'));
  assert.equal(meta.version,'v3_h'+pkg.version.split('.')[1]);
  assert.ok(file('web/entry.mjs').includes('"'+meta.version+'"'));
  assert.ok(file('motion.js').includes('"'+meta.version+'"'));
  assert.notEqual(meta.full,meta.lookahead);
  for(const k of ['full','lookahead'])assert.match(meta[k],/^[0-9a-f]{64}$/);
  assert.ok([17,3641].includes(meta.tracks.length));
  assert.ok(meta.tracks.some(t=>t.id===2241&&t.d===3));
  assert.ok(meta.tracks.some(t=>t.id===2999&&t.d===4));
  assert.equal(new Set(meta.tracks.map(t=>t.id+':'+t.d)).size,meta.tracks.length);
  assert.equal(readdirSync(new URL('data/',root)).length,meta.tracks.length+1);
});
test('data wrappers, exact geometry, payload size and authorized difficulties',()=>{
  for(const item of meta.tracks){
    const {id,d,n}=item;
    assert.ok([2,3,4].includes(d)&&Number.isSafeInteger(id));
    const line=file('data/'+id+'-'+d+'.js').replace(/\r\n/g,'\n');
    assert.equal(sha(line),item.file);
    const r=/^window\.acceptMotionData\("([0-9]+:[234])","([A-Za-z0-9+/]+=*)"\);\n$/.exec(line);
    assert.ok(r);assert.equal(r[1],id+':'+d);
    const raw=gunzipSync(Buffer.from(r[2],'base64'),{maxOutputLength:8388608});
    assert.equal(sha(raw),item.sha);
    assert.equal(raw.toString('ascii',0,4),'DCM1');
    assert.equal(raw.readUInt32LE(4),id);assert.equal(raw.readUInt32LE(8),d);
    assert.equal(raw.readUInt32LE(12),n);
    const end=20+raw.readUInt32LE(16);
    assert.equal(raw.length,end+60*n);
    const text=raw.toString('utf8',20,end);
    assert.doesNotMatch(text,/^(?:&|#(?:MUSIC|WAV))|https?:\/\/|data:/im);
    const pc=compileChart(text,{blindId:'ANIM_LIVE'});
    const features=extractNoteFeatures(pc);
    assert.equal(features.count,n);
    assert.equal(sha(Buffer.concat([Buffer.from(features.eventMs.buffer),Buffer.from(features.feats.buffer)])),item.geometry);
    for (let start of [end,end+30*n])for(let i=0;i<n;i++){
      for(let z=0;z<7;z++)assert.ok(Number.isFinite(raw.readFloatLE(start+28*i+z*4)));
      const p=raw.readFloatLE(start+28*i);
      assert.ok(p>=0&&p<=1&&raw[start+28*n+2*i]<=5);
    }
  }
});
test('external navigation only, no remote media or game resources',()=>{
  assert.doesNotMatch(file('index.html'),/<(?:iframe|audio|video|object|embed)\b|src\s*=\s*["']https?:/i);
  assert.match(file('visual.js'),/https:\/\/maimai\.lxns\.net\/chart\?game=chunithm&chart_id=/);
  assert.doesNotMatch(file('web/entry.mjs'),/https?:\/\/|new Audio\b|XMLHttpRequest\b/);
});
