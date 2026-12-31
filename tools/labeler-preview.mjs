// Read-only entry point for the same published MuniPlay release as DeepChuni.
// Local files, cookies and annotations never go upstream. Audio tracks are
// served separately, exclusively from the user's own files.
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';

const origin='https://deepchuni.xyz';
export const release='d5fabac-20261231-dev-0eb2eb46';
const modules={
  "sdk/chunks/chart-diff-l4sWlA5l.js": "2ee178a70364029aab3ecffadf30c6a46e3eeb0b9909337afacafb7574c07fda",
  "sdk/chart.js": "5909f4d1bb459a673f1536f774812fccc62c97c34bc2a3d82f95c77d2a16f67f",
  "sdk/chunks/arbiter-Dab_KZYv.js": "9b3b09ab76c1f11dd1051480dfe45061d1609c075d91866ffd6d59c1564d6416",
  "sdk/chunks/engine-hLlUEXjW.js": "18498aa6c42dbf68ddd4f7a72249c1bea0ce92694896a8faf8ceacd507e858d8",
  "sdk/chunks/note-model-batcher-DGxHMeP2.js": "d67ba0c720d30dc57e1b53e0db3a83c3078007141c875aa8535346fbcdcbc93d",
  "sdk/chunks/slide-engine-BO57YFbB.js": "7f657665558904aafa2b582c840d54531ca86088a457ada8b49f8b416276560b",
  "sdk/chunks/view-CGk76XEq.js": "e14dc4d5874ffbe1fc7b08305b0169322d265b4fcc2716ed45cdfbcd653a6190",
  "sdk/player.js": "bd56a376fe3d4b4e0726fb7166bd69ea2dfb08117c99fcd5d2fd6ae5720706a9",
  // DeepChuni src/chart-preview.json. Only the chart and player dependency trees.
  "sdk/preview-01e1c70ec2c2c673/chart.js": "f22455ddfbeffc28ff038231cf22c7d360441147c386a2d731c809323540356c",
  "sdk/preview-01e1c70ec2c2c673/chunks/arbiter-Dab_KZYv.js": "9b3b09ab76c1f11dd1051480dfe45061d1609c075d91866ffd6d59c1564d6416",
  "sdk/preview-01e1c70ec2c2c673/chunks/chart-diff-l4sWlA5l.js": "2ee178a70364029aab3ecffadf30c6a46e3eeb0b9909337afacafb7574c07fda",
  "sdk/preview-01e1c70ec2c2c673/chunks/engine-hLlUEXjW.js": "18498aa6c42dbf68ddd4f7a72249c1bea0ce92694896a8faf8ceacd507e858d8",
  "sdk/preview-01e1c70ec2c2c673/chunks/note-model-batcher-DakegzcB.js": "be6778a2959cf14ef973b6a9f7aeb9af023fc40655c2bb070237d7d427066450",
  "sdk/preview-01e1c70ec2c2c673/player.js": "0d1da8f6b06e8bc328e464d8303629fde457a39289229bf91bea0e1aed3e90c7"
};
const base='/chart-kit/'+release+'/';
const arcade='assets/arcade-5a5d60d68c8fd54b/';
const visual=/^(?:manifest\.json|hud\/[\w-]+\.(?:png|json)|stages\/0000(?:0\d|1[0-2])\/(?:scene\/)?[\w-]+\.(?:png|json|mesh\.json))$/;
const reject=(status=404)=>{throw Object.assign(Error('站内播放器资源不可用'),{status})};

export function previewResource(path,query){
  if(path==='/api/chart-key'){
    const id=query.get('id'),revision=query.get('revision');
    if(!/^\d{4}_0[0-5]$/.test(id)||!/^[1-9]\d{0,6}$/.test(revision))reject(400);
    return {url:origin+path+'?'+new URLSearchParams({id,revision}),noStore:true};
  }
  if(!path.startsWith(base))reject();
  const name=path.slice(base.length);
  const digest=Object.hasOwn(modules,name)?modules[name]:null;
  // The generic asset rule also matches JSON. Reserve the entire arcade
  // namespace for the pinned HUD and the 13 supported stage directories.
  if(name.startsWith('assets/arcade-')){
    if(!name.startsWith(arcade)||!visual.test(name.slice(arcade.length)))reject();
  }else if(!digest&&!/^(?:songs\/\d{4}\.json|charts\/[a-f0-9]{64}\.mck|assets\/(?:[\w-]+\/)*[\w-]+\.(?:audio\.json|json|webp|webp\.bin|bin))$/.test(name))reject();
  return {url:origin+path,digest};
}

export function localPreview({enabled,request=fetch}){
  let until=0,available=false,pending;
  async function check(){
    if(!enabled)return false;
    if(Date.now()<until)return available;
    if(!pending)pending=(async()=>{
      try{
        const r=await request(origin+'/api/motion-labels/preview',{redirect:'error',signal:AbortSignal.timeout(3800)});
        const info=r.ok?await r.json():null;
        available=info?.ok===true&&info.version===release;
      }catch{available=false}
      until=Date.now()+(available?60000:5000);
      pending=null;
      return available;
    })();
    return pending;
  }
  async function serve(path,query,res){
    const spec=previewResource(path,query);
    if(!await check())reject(503);
    const remote=await request(spec.url,{redirect:'error',signal:AbortSignal.timeout(18000)});
    if(!remote.ok||!remote.body){await remote.body?.cancel();reject(remote.status===429?429:502)}
    const type=spec.digest?'text/javascript; charset=utf-8':spec.noStore?'application/json':
      path.endsWith('.png')?'image/png':path.endsWith('.webp')?'image/webp':
      path.endsWith('.json')&&!/\.(?:audio|mesh)\.json$/.test(path)?'application/json':'application/octet-stream';
    const headers={'Content-Type':type,'Cache-Control':spec.noStore?'no-store':'private, max-age=86400, immutable'};
    if(spec.digest){
      const data=Buffer.from(await remote.arrayBuffer());
      if(createHash('sha256').update(data).digest('hex')!==spec.digest)reject(502);
      res.writeHead(200,headers);return res.end(data);
    }
    const stream=Readable.fromWeb(remote.body);
    res.once('close',()=>stream.destroy());
    stream.once('error',()=>res.destroy());
    res.writeHead(200,headers);stream.pipe(res);
  }
  return {version:async()=>await check()?release:null,serve};
}
