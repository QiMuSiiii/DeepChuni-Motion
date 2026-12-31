import test from 'node:test';
import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {localPreview,previewResource,release} from '../tools/labeler-preview.mjs';

const kit='/chart-kit/'+release+'/',statusPath='/api/motion-labels/preview';
const nativeSdk=kit+'sdk/preview-01e1c70ec2c2c673/',arcade=kit+'assets/arcade-5a5d60d68c8fd54b/';

test('only the pinned preview SDK and published resource paths can be requested',()=>{
  const origin='https://deepchuni.xyz';
  for(const file of ['sdk/chart.js','sdk/player.js']){
    const spec=previewResource(kit+file);
    assert.equal(spec.url,origin+kit+file);
    assert.match(spec.digest,/^[a-f0-9]{64}$/);
  }
  for(const file of ['songs/0003.json','charts/'+'a'.repeat(64)+'.mck','assets/fields/main.webp.bin']){
    assert.equal(previewResource(kit+file).url,origin+kit+file);
  }
  for(const path of ['/chart-kit/other/sdk/player.js',kit+'sdk/other.js',kit+'songs/3.json',
    kit+'assets/unlisted.js',kit+'music/0003.mp3','/chart-kit/music/0003.mp3','/api/studio/music/3']){
    assert.throws(()=>previewResource(path),{status:404});
  }
  const query=new URLSearchParams({id:'0003_02',revision:'4',other:'not-forwarded'});
  assert.deepEqual(previewResource('/api/chart-key',query),{
    noStore:true,url:origin+'/api/chart-key?id=0003_02&revision=4'
  });
  query.set('revision','-1');
  assert.throws(()=>previewResource('/api/chart-key',query),{status:400});
});

test('the native stage player pins its dependencies without enabling unrelated kit files',()=>{
  for(const name of ['chart.js','player.js','chunks/arbiter-Dab_KZYv.js','chunks/engine-hLlUEXjW.js',
    'chunks/chart-diff-l4sWlA5l.js','chunks/note-model-batcher-DakegzcB.js']){
    const path=nativeSdk+name,spec=previewResource(path);
    assert.equal(spec.url,'https://deepchuni.xyz'+path);
    assert.match(spec.digest,/^[a-f0-9]{64}$/);
  }
  assert.equal(previewResource(nativeSdk+'chunks/engine-hLlUEXjW.js').digest,
    previewResource(kit+'sdk/chunks/engine-hLlUEXjW.js').digest);
  for(const path of [kit+'sdk/preview-other/player.js',nativeSdk+'viewer.js',nativeSdk+'chunks/unknown.js',
    kit+'assets/arcade-other/manifest.json',arcade+'catalog/chara.png',arcade+'hud/other.js',
    arcade+'stages/000013/scene.json',arcade+'stages/000013/scene.mesh.json',arcade+'stages/000100/backdrop.png',
    arcade+'stages/000010/music.audio.json',arcade+'hud/tracks.bin',arcade+'hud/../manifest.json']){
    assert.throws(()=>previewResource(path),{status:404},path);
  }
});

test('disabled or mismatched previews never serve modules, and failed digests never reach the browser',async()=>{
  const calls=[];
  let version='another-release';
  const request=async(url,init)=>{
    calls.push(new URL(url).pathname);
    assert.equal(init.redirect,'error');
    assert(init.signal instanceof AbortSignal);
    return url.endsWith(statusPath)?Response.json({ok:true,version}):new Response('synthetic invalid module');
  };
  const sdk=kit+'sdk/player.js',query=new URLSearchParams();
  const noBytes={writeHead:()=>assert.fail('Published unverified headers'),end:()=>assert.fail('Published unverified code')};
  for(const enabled of [false,true]){
    const preview=localPreview({enabled,request});
    assert.equal(await preview.version(),null);
    await assert.rejects(preview.serve(sdk,query,noBytes),{status:503});
    assert.deepEqual(calls,enabled?[statusPath]:[]);
  }
  version=release;
  calls.length=0;
  const preview=localPreview({enabled:true,request});
  await assert.rejects(preview.serve(kit+'sdk/not-listed.js',query,noBytes),{status:404});
  assert.deepEqual(calls,[]);
  assert.deepEqual(await Promise.all([preview.version(),preview.version()]),[release,release]);
  await assert.rejects(preview.serve(sdk,query,noBytes),{status:502});
  await assert.rejects(preview.serve(nativeSdk+'player.js',query,noBytes),{status:502});
  assert.deepEqual(calls,[statusPath,sdk,nativeSdk+'player.js']);
});

// All server fetches, including version checks, are intercepted before the
// server module loads. The media fixtures contain literal text, no audio.
async function withServer(flag,run){
  const root=mkdtempSync(join(tmpdir(),'labeler-preview-'));
  const cache=join(root,'cache'),music=join(root,'music'),stub=join(root,'network-stub.mjs');
  const calls=[];
  let child;
  try{
    mkdirSync(join(cache,'cdn','music'),{recursive:true});
    mkdirSync(music);
    writeFileSync(join(cache,'cdn','music','3.mp3'),'0123456789');
    writeFileSync(join(music,'3.mp3'),'other');
    writeFileSync(join(music,'12.mp3'),'user-folder');
    writeFileSync(stub,`
      globalThis.fetch=async input=>{
        const url=new URL(input?.url??input);
        process.send({request:url.pathname+url.search});
        if(url.pathname==='${statusPath}')return Response.json({ok:true,version:'${release}'});
        return new Response('invalid fixture');
      };
    `);
    child=fork(new URL('../tools/labeler-server.mjs',import.meta.url),
      ['--port','0',flag,'--out-dir',join(root,'labels'),'--lxns-cache-dir',cache],{
        execArgv:['--import',pathToFileURL(stub).href],silent:true,windowsHide:true,
        env:{...process.env,DEEPCHUNI_MUSIC_DIR:music,LXNS_CDN_ORIGIN:'http://127.0.0.1:1'}
      });
    child.on('message',m=>{if(m.request)calls.push(m.request)});
    const ready=await Promise.race([
      once(child,'message').then(([m])=>m),
      once(child,'exit').then(([code])=>{throw Error('Labeler stopped before ready: '+code)})
    ]);
    assert(ready.port>0);
    const get=(path,init)=>fetch('http://127.0.0.1:'+ready.port+path,{redirect:'error',...init});
    await run(get);
  }finally{
    if(child?.connected){
      const done=once(child,'exit');
      child.send('close');
      await done;
    }
    rmSync(root,{recursive:true,force:true});
  }
  return calls;
}

test('--offline disables all upstream requests and still serves private local ranges',async()=>{
  const calls=await withServer('--offline',async get=>{
    assert.deepEqual(await (await get(statusPath)).json(),{ok:true,version:null});
    assert.equal((await get(kit+'sdk/chart.js')).status,503);
    assert.equal((await get(nativeSdk+'player.js')).status,503);
    assert.equal((await get(arcade+'hud/layout.json')).status,503);
    assert.equal((await get('/api/chart-key?id=0003_02&revision=1')).status,503);
    assert.equal((await get('/api/studio/music/3')).status,503);
    const url='/chart-kit/music/0003.mp3';
    const head=await get(url,{method:'HEAD'});
    assert.equal(head.status,200);
    assert.equal(head.headers.get('content-type'),'audio/mpeg');
    assert.equal(head.headers.get('content-length'),'10');
    assert.equal(head.headers.get('accept-ranges'),'bytes');
    assert.equal(head.headers.get('cache-control'),'private, no-store');
    assert.equal(head.headers.get('x-lxns-source'),'local');
    assert.equal(await head.text(),'');
    const partial=await get(url,{headers:{Range:'bytes=2-5'}});
    assert.equal(partial.status,206);
    assert.equal(partial.headers.get('content-range'),'bytes 2-5/10');
    assert.equal(await partial.text(),'2345');
    assert.equal(await (await get(url,{headers:{Range:'bytes=-2'}})).text(),'89');
    assert.equal((await get(url,{headers:{Range:'bytes=10-'}})).status,416);
    assert.equal((await get(url,{method:'POST'})).status,405);
    assert.equal((await get(url,{headers:{Origin:'https://other.invalid'}})).status,403);
    assert.equal(await (await get('/chart-kit/music/0012.mp3')).text(),'user-folder');
    assert.equal((await get('/chart-kit/music/0999.mp3')).status,404);
  });
  assert.deepEqual(calls,[]);
});

test('native HUD and stage data use the published media types and do not forward query strings',async()=>{
  const paths=[
    ['manifest.json','application/json'],['hud/layout.json','application/json'],['hud/playing_00.png','image/png'],
    ['stages/000000/scene.mesh.json','application/octet-stream'],['stages/000009/deck.png','image/png'],
    ['stages/000012/scene/small_0.png','image/png']
  ];
  const calls=await withServer('--no-studio-proxy',async get=>{
    assert.equal((await get(arcade+'stages/000013/scene.json')).status,404);
    assert.equal((await get(arcade+'music/0003.mp3')).status,404);
    assert.equal((await get(arcade+'hud/layout.json',{headers:{Origin:'https://other.invalid'}})).status,403);
    for(const [path,type] of paths){
      const response=await get(arcade+path+'?ignored=local');
      assert.equal(response.status,200,path);
      assert.equal(response.headers.get('content-type'),type,path);
      assert.equal(await response.text(),'invalid fixture');
    }
  });
  assert.deepEqual(calls,[statusPath,...paths.map(([file])=>arcade+file)]);
});

test('with preview enabled, missing tracks never fall through to a remote fetch',async()=>{
  const calls=await withServer('--no-studio-proxy',async get=>{
    assert.deepEqual(await (await get(statusPath)).json(),{ok:true,version:release});
    assert.equal((await get('/chart-kit/music/0999.mp3')).status,404);
    assert.equal((await get('/chart-kit/music/3.mp3')).status,404);
    assert.equal((await get('/chart-kit/unknown/sdk/player.js')).status,404);
    assert.equal((await get(kit+'sdk/unknown.js')).status,404);
    assert.equal((await get(kit+'sdk/chart.js')).status,502);
  });
  assert.deepEqual(calls,[statusPath,kit+'sdk/chart.js']);
});
