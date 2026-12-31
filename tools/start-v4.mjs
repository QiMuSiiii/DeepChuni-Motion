// Standalone editor. The optional preview only reads the public DeepChuni kit.
import {existsSync} from 'node:fs';
import {spawn,spawnSync,fork} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {createServer} from 'node:net';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
if(Number(process.versions.node.split('.')[0])<22)throw Error('需要 Node.js 22 或以上版本');
if(existsSync('output/v4_examples')){
  const r=spawnSync(process.execPath,['tools/import-v4-examples.mjs'],{stdio:'inherit'});
  if(r.status!==0)throw Error('未能安全导入示例，请检查现有存档');
}
const port=await new Promise((resolve,reject)=>{
  const probe=createServer();
  probe.once('error',e=>e.code==='EADDRINUSE'?resolve(0):reject(e));
  probe.listen(4401,'127.0.0.1',()=>probe.close(()=>resolve(4401)));
});
const mode=process.argv.includes('--offline')?'--offline':'--no-studio-proxy';
const child=fork('tools/labeler-server.mjs',['--port',String(port),mode],{windowsHide:true});
child.once('message',({port})=>{
  const address='http://127.0.0.1:'+port+'/';
  console.log('请保留此窗口。按 Ctrl+C 关闭本地标注器。');
  if(process.platform==='win32'&&!process.argv.includes('--no-open')){
    const open=spawn('explorer.exe',[address],{windowsHide:true,stdio:'ignore'});
    open.on('error',()=>console.log(address));
    open.unref();
  }
});
process.once('SIGINT',()=>{if(child.connected)child.send('close')});
child.once('exit',code=>{process.exitCode=code??0});
