import {gunzipSync} from 'node:zlib';

export const studioModules=['lxnsEngine','lxnsPreview','lxnsStage','handRenderer','audioSync'];
export const requiredStudioModules=studioModules.filter(name=>name!=='audioSync');

// Read just the named map. BOOT also contains tens of MB of unrelated chart data.
function* entries(html,name){
  const boot=/<script\b[^>]*\bid=["']animator-boot-data["'][^>]*>/i.exec(html);
  if(!boot)return;
  const end=html.indexOf('</script>',boot.index);
  const map=new RegExp('"'+name+'"\\s*:\\s*\\{','g');
  map.lastIndex=boot.index+boot[0].length;
  if(end<0||!map.exec(html)||map.lastIndex>=end)return;
  let i=map.lastIndex;
  const skip=()=>{while(i<end&&/\s/.test(html[i]))i++};
  function string(){
    if(html[i++]!=='"')throw Error('Expected JSON string');
    while(i<end){
      const c=html[i++];
      if(c==='"')return;
      if(c==='\\')i++;
    }
    throw Error('Unterminated string');
  }
  skip();
  while(i<end&&html[i]!=='}'){
    const key=i;
    string();
    const k=JSON.parse(html.slice(key,i));
    skip();
    if(html[i++]!==':')throw Error('Expected colon');
    skip();
    const start=i;
    if(html[i]==='{'){
      let depth=0;
      do{
        if(html[i]==='"'){string();continue}
        if(html[i]==='{')depth++;
        if(html[i++]==='}')depth--;
      }while(depth&&i<end);
    }else string();
    const stop=i;
    skip();
    if(i>=end||![',','}'].includes(html[i]))throw Error('Invalid entry');
    yield [k,start,stop];
    if(html[i]==='}')return;
    i++;skip();
  }
}

export function extractStudioModulesFromHtml(html){
  try{
    const result={};
    for(const [key,a,b] of entries(html,'moduleSources')){
      if(!studioModules.includes(key))continue;
      const value=JSON.parse(html.slice(a,b));
      if(typeof value!=='string'||!value.trim())return null;
      result[key]=value;
    }
    return requiredStudioModules.every(k=>result[k])?result:null;
  }catch{return null}
}

// Detach the asset map from the large backing string without decoding its entries.
// Each map value is a flat {mime,gzip,base64} object.
export function embeddedAssetSlice(html){
  const boot=/<script\b[^>]*\bid=["']animator-boot-data["'][^>]*>/i.exec(html);
  if(!boot)return null;
  const start=html.indexOf('"embeddedLxnsAssets"',boot.index);
  const end=html.indexOf('</script>',boot.index);
  if(start<0||start>=end)return null;
  const close=/}\s*}/g;
  close.lastIndex=start;
  if(!close.exec(html)||close.lastIndex>end)return null;
  return Buffer.from('<script id="animator-boot-data">{'+html.slice(start,close.lastIndex)+'}</script>');
}

export function extractEmbeddedAssetFromHtml(html,assetKey){
  try{
    for(const [key,a,b] of entries(html,'embeddedLxnsAssets')){
      if(key!==assetKey)continue;
      const {base64,mime,gzip}=JSON.parse(html.slice(a,b));
      if(typeof base64!=='string'||!base64||base64.length%4||/[^a-zA-Z0-9+/=]/.test(base64))return null;
      const bytes=Buffer.from(base64,'base64');
      if(bytes.toString('base64')!==base64)return null;
      return {buffer:gzip===true?gunzipSync(bytes,{maxOutputLength:67108864}):bytes,mime};
    }
  }catch{/* Missing or damaged optional fallback. */}
  return null;
}
