import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {buildMuniReplay} from '../labeler/core/muni-replay.mjs';
import {matchesGeometry,openPublishedChart} from '../labeler/ui/muni-stage.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {mark,setHand} from '../labeler/core/note-edits.mjs';
import {chooseTechnique} from '../labeler/ui/inspector.mjs';

const tip=(x,deckV)=>({tip:{x,deckV,z:0}});
function state(rows,pads,ir=()=>0){
  return {pc:{judgments:rows},synth:{count:160,evalPoseAt(ms){
    const q=Math.round(ms*.12);
    return {L:{fingers:pads(q),irMask:ir(q)},R:{irMask:0}};
  }}};
}
const makePlayer=(chart,live)=>({
  getBaseChart:()=>chart,getSimulationEngine:()=>live,getPlayOptions:()=>({speed:8})
});
const head=(id,ms,l)=>({id,noteId:id,kind:'tap',role:'head',ms,l,r:l+1});

// A minimal contract fixture exercises pooled event objects. A second,
// optional test below uses the actual locally provided SDK, with no media.
class Model {
  constructor(chart,options){
    this.chart=chart;this.options=options;
    this.inputs=[];this.judgeEvents=[];this.reused={};
    this.snapshot={counts:{jhv:0,jcr:0,jus:0,atk:0,mis:0},score:0,combo:0,maxCombo:0,
      gauge:0,judgedCount:0,totalCount:2};
  }
  getChart(){return this.chart}
  getSnapshot(){return this.snapshot}
  exportReplay(){return {inputs:this.inputs,options:this.options.playOptions}}
  step(frame,input){
    assert.equal(this.options.mode,'play');
    assert.equal(this.options.recordReplay,true);
    assert.equal(frame,input.frame);
    this.inputs.push(structuredClone(input));
    const {snapshot,judgeEvents}=this;
    judgeEvents.length=0;
    if(frame===30||frame===60){
      const first=frame===30;
      judgeEvents.push(Object.assign(this.reused,{frame,tickId:first?0:1,grade:first?3:2,deltaFrame:0}));
      snapshot.judgedCount++;
      snapshot.counts[first?'jcr':'jus']++;
      snapshot.combo=snapshot.maxCombo=snapshot.judgedCount;
      snapshot.gauge=snapshot.combo/2;
      snapshot.score=first?505000:1005000;
    }
    return {snapshot,judgeEvents};
  }
}
test('32 pad bits, per-cell edges and six infrared beams reach only the isolated 120 Hz recorder',()=>{
  const ticks=['TAP','AIR'].map((category,id)=>({
    id,noteId:4,category,msec:500*(id+1),lane:14,width:2,countsInTotal:true
  }));
  const chart={finalMsec:1000,judgeTicks:ticks};
  const live=new Model(chart,{mode:'autoplay'}),player=makePlayer(chart,live);
  const local=[head(57,500,14),{...head(83,1000,14),kind:'air',role:'wave'}];
  const s=state(local,k=>k===60?[tip(15.1,.2)]:k===61||k===62?[tip(15.1,.8)]:[],k=>k===120?63:0);
  const before=structuredClone(local);
  const {replay,judgment}=buildMuniReplay(player,s);
  assert.deepEqual(local,before);
  assert.equal(live.inputs.length,0);
  assert.equal(replay.options.inputRateHz,120);
  assert.equal(replay.inputs[61].frame,30.5);
  assert.deepEqual(replay.inputs[61].touch,{groundMask:0x80000000,lanesMask:0x8000,pressMask:0x8000});
  assert.equal(replay.inputs[62].touch.pressMask,0);
  assert.equal(replay.inputs[120].air.irMask,63);
  assert.deepEqual(judgment.events.map(e=>[e.noteId,e.sdkNoteId,e.q,e.tier]),[[57,4,60,0],[83,4,120,1]]);
  assert.deepEqual(judgment.final.counts,[1,1,0,0]);
  assert(judgment.endMs>1000);
  assert.deepEqual(judgment.at(judgment.endMs),judgment.final);
  assert.deepEqual(judgment.at(1000),judgment.final);
  assert.deepEqual(judgment.at(501).counts,[1,0,0,0]);
  assert.equal(judgment.at(499).score,0);
});

test('a missing player or an incomplete SDK result never becomes a perfect preview',()=>{
  assert.throws(()=>buildMuniReplay(makePlayer(null,null),{}),/载入/);
  const chart={finalMsec:1000,judgeTicks:[]};
  assert.throws(()=>buildMuniReplay(makePlayer(chart,new Model(chart,{})),state([],()=>[])),/未完成/);
});

const sdk=process.env.MUNI_SDK_DIR;
const sdkOnly={skip:!sdk&&'set MUNI_SDK_DIR to the local SDK chunks directory'};
async function loadSDK(){
  const names=readdirSync(sdk);
  const load=name=>import(pathToFileURL(join(sdk,names.find(f=>f.startsWith(name+'-')&&f.endsWith('.js')))).href);
  const {p:parse}=await load('arbiter'),{S:Simulation}=await load('engine');
  return {parse,Simulation};
}
test('real SDK plays two taps, then reports a missed second tap and verifies both replays',
  sdkOnly,async()=>{
    const {parse,Simulation}=await loadSDK();
    const chart=parse(['VERSION\t1.00.00','MUSIC\t0','DIFFICULT\t3','BPM_DEF\t120\t120\t120\t120',
      'BPM\t0\t0\t120','TAP\t0\t96\t2\t2','TAP\t0\t192\t10\t2'].join('\n'));
    const live=new Simulation(chart,{mode:'autoplay'}),player=makePlayer(chart,live);
    for(const both of [true,false]){
      const s=state([head(53,500,2),head(54,1000,10)],
        q=>q===60?[tip(2.5,.7)]:q===120&&both?[tip(10.5,.2)]:[]);
      const {judgment,replay}=buildMuniReplay(player,s);
      assert.equal(live.getMode(),'autoplay');
      assert.equal(live.getSnapshot().judgedCount,0);
      assert.equal(live.verifyReplay(replay).valid,true);
      assert.equal(judgment.final.score,both?1010000:505000);
      assert.deepEqual(judgment.at(499).counts,[0,0,0,0]);
      assert.deepEqual(judgment.at(500).counts,[1,0,0,0]);
      assert.deepEqual(judgment.at(1200).counts,both?[2,0,0,0]:[1,0,0,1]);
      const replayed=new Simulation(chart,{mode:'autoplay'});
      replayed.setMode('replay',replay);
      const final=replayed.step(120).snapshot;
      assert.equal(final.score,judgment.final.score);
      assert.equal(final.counts.mis,both?0:1);
    }
  });

test('preview selects the published difficulty and its own music, never an adjacent chart',async()=>{
  const song={id:3,music:'0012',charts:[{id:'c',difficulty:2,revisions:[{revision:1},{revision:4}]}]};
  const sdk={
    loadSong:async()=>song,
    keyFrom:url=>{assert.equal(url,'/api/chart-key');return ()=>{}},
    loadChart:async({baseUrl},id,revision)=>[baseUrl,id,revision]
  };
  const open=diff=>openPublishedChart(sdk,'/chart-kit/release',{songId:3,diff});
  assert.deepEqual(await open(2),{data:['/chart-kit/release/charts','c',4],music:'/chart-kit/music/0012.mp3',revision:4});
  await assert.rejects(open(3),/难度/);
  song.music='../0012';assert.equal((await open(2)).music,null);
  song.id=4;await assert.rejects(open(2));
});

test('an incorrect lane, head type, extra note or timing change rejects mismatched revisions',()=>{
  const a=Array.from({length:100},(_,id)=>head(id,100*id,4));
  const s={activeNotes:[...a,{kind:'air',l:4,r:5,ms:100}]};
  const notes=a.map(p=>({kind:'EXTAP',lane:p.l,width:2,msec:p.ms+.2}));
  assert(matchesGeometry({notes},s));
  assert(!matchesGeometry({notes:notes.slice(1)},s));
  for(const change of [{lane:3},{width:3},{kind:'SLIDE'},{msec:50}])
    assert(!matchesGeometry({notes:[{...notes[0],...change},...notes.slice(1)]},s));
});

test('real SDK sees a single five-key FLICK sweep, including the reversal, with no manual grouping',
  sdkOnly,async()=>{
    const {parse,Simulation}=await loadSDK();
    const lanes=[9,6,3,6,9];
    const chart=parse(['VERSION\t1.00.00','MUSIC\t0','DIFFICULT\t3','BPM_DEF\t175\t175\t175\t175',
      'BPM\t0\t0\t175','TAP\t0\t96\t12\t4',...lanes.map((l,i)=>['FLK',0,112+i*16,l,3].join('\t')),
      'TAP\t0\t192\t12\t4'].join('\n'));
    const m=await prefill({chartText:['bpm 0 175','beat 0 4/4','tap 96 12-15',
      ...lanes.map((l,i)=>'flick '+(112+i*16)+' '+l+'-'+(l+2)),'tap 192 12-15'].join('\n')});
    for(const n of m.doc.notes){
      setHand(n,'R');mark(n);n.gestureGroupId=null;
      chooseTechnique(n,n.kind==='flick'?'sweep':'press');
      if(n.kind==='tap')n.fingers=['R4'];
    }
    m.synth=createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,'hybrid');
    const live=new Simulation(chart,{mode:'play',playOptions:{inputRateHz:120,trackSkip:'OFF'}});
    const {judgment,replay}=buildMuniReplay(makePlayer(chart,live),m);
    assert.deepEqual(judgment.final.counts,[7,0,0,0]);
    assert.ok(live.verifyReplay(replay).valid);
  });

test('one beam pulse and a one-lane wide flick differ between native and local judgments',
  sdkOnly,async()=>{
    const {parse,Simulation}=await loadSDK();
    const chart=parse(['VERSION\t1.00.00','MUSIC\t0','DIFFICULT\t3','BPM_DEF\t120\t120\t120\t120',
      'BPM\t0\t0\t120','TAP\t0\t96\t2\t2','AIR\t0\t96\t2\t2\tTAP','FLK\t0\t192\t0\t8'].join('\n'));
    const {pc}=await prefill({chartText:'bpm 0 120\nbeat 0 4/4\ntap 96 2-3\n  air up\nflick 192 0-7'});
    const live=new Simulation(chart,{mode:'autoplay'});
    const {synth}=state([],q=>q===60?[tip(2.5,.2)]:
      q>=120&&q<123?[tip(3.5,.2),tip(4.5,.2)]:
      q>=123&&q<126?[tip(2.5,.2),tip(3.5,.2)]:[],q=>q>=60&&q<=66?1:0);
    const {judgment,replay}=buildMuniReplay(makePlayer(chart,live),{pc,synth});
    assert.deepEqual(createJudgment(pc,synth,{}).final.counts,[3,0,0,0]);
    assert.deepEqual(judgment.final.counts,[1,0,1,1]);
    assert.deepEqual(judgment.events.map(e=>[e.noteId,e.sdkNoteId,e.tier]),[[0,0,0],[1,0,3],[2,1,2]]);
    assert.equal(live.verifyReplay(replay).valid,true);
  });
