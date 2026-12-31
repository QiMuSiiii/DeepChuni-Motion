// Optional local hot publication. Only compressed inference decisions and
// hashes, no model parameters, charts, solver baselines or user annotations.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {read,sha,inventory,protectedChart} from './hybrid-data.mjs';
import {HYBRID} from '../labeler/core/hybrid.mjs';

const root='output/v4_library/',out='labeler/local-v4/';
const {weights,model,entries}=read(root+'index.json'),live=inventory();
assert.equal(model,HYBRID);
assert(/^[a-f0-9]{64}$/.test(weights));
const files={},groups=new Map();
for(const [key,entry] of Object.entries(entries)){
  assert(/^\d{1,6}-[234]$/.test(key));
  if(protectedChart(entry,live))continue;
  const bytes=fs.readFileSync(root+weights+'/'+key+'.json.gz');
  assert.equal(sha(bytes),entry.hash);
  const n=entry.songId%128;
  if(!groups.has(n))groups.set(n,{});
  groups.get(n)[key]=bytes.toString('base64');
  files[key]=entry.hash;
}
function publish(name,data){
  fs.writeFileSync(name+'.tmp','export default '+JSON.stringify(data)+';\n');
  fs.renameSync(name+'.tmp',name);
}
fs.mkdirSync(out+weights,{recursive:true});
for(const [n,group] of groups)publish(out+weights+'/'+n+'.mjs',group);
publish(out+'index.mjs',{weights,files});
console.log('Published',Object.keys(files).length,'unlabeled charts');
