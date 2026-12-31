import assert from 'node:assert/strict';
import test from 'node:test';
import {collectMedia,prepareMedia} from '../labeler/ui/site-media.mjs';
const origin='https://example.invalid';
function file(path,data='test'){
  const f=new File([data],path.split('/').pop());
  Object.defineProperty(f,'webkitRelativePath',{value:path});
  return f;
}
test('directory imports select player media only and allow a second music directory',async()=>{
  const files=collectMedia(['assets/stages/stages.json','cdn/music/710.mp3','cdn/jacket/710.png','modules/unknown.mjs',
    'credentials.txt','cdn/music/secret.mp3','notes/710-3.label.json'].map(p=>file('lxns-cache/'+p)));
  assert.equal(files.size,3);
  const more=collectMedia([file('music/1014.ogg'),file('lxns-assets/effects/resources.json'),file('jacket/1014.png')]);
  const m=await prepareMedia(new Map([...files,...more]),origin);
  assert.equal(m.tracks.size,2);
  assert.equal(m.core,false);
  assert.equal(m.tracks.get(1014).name,'1014.ogg');
  assert.equal((await m.localFetch(m.jacket(710))).status,200);
  assert.equal((await m.localFetch(new Request(m.jacket(1014)))).status,200);
  assert.equal((await m.localFetch(new URL('effects/resources.json',m.base))).status,200);
  assert.equal((await m.localFetch('https://else.invalid/motion/local-media/cdn/jacket/710.png')).status,404);
  assert.equal((await m.localFetch(m.base+'../cdn/music/710.mp3')).status,404);
  assert.throws(()=>collectMedia([file('unrelated/other.mp3')]));
  assert.throws(()=>collectMedia([file('folder/3.mp3'),file('folder/3.mp3')]));
});
test('a folder cannot inject arbitrary code into the labeler',async()=>{
  const names=['lxnsEngine','lxnsPreview','lxnsStage','handRenderer'];
  const files=collectMedia([...names.map(n=>file('lxns-cache/modules/'+n+'.mjs','throw Error("executed")')),
    file('lxns-cache/assets/chunithm.bin'),file('lxns-cache/assets/chunithm-hud.bin')]);
  await assert.rejects(()=>prepareMedia(files,origin),/版本不匹配/);
});
