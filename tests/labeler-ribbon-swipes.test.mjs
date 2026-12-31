import test from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync} from 'node:fs';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {limits} from '../runtime/v2/motion-limits.mjs';
import {dt,onDeck,IR,HZ} from '../air-physics/air-sensor-refined.mjs';
import {spanAt} from '../runtime/v2/group-planner.mjs';
import {prefill} from '../labeler/core/prefill.mjs';
import {chooseTechnique} from '../labeler/ui/inspector.mjs';
import {setHand,mark} from '../labeler/core/note-edits.mjs';
import {createPoseSynth} from '../labeler/core/pose-synth.mjs';
import {createJudgment} from '../labeler/core/judgment.mjs';
import {buildMuniReplay} from '../labeler/core/muni-replay.mjs';

// Two inward bends 72 ticks (~223 ms) apart. The left ribbon is already
// held at the first swipe, the right starts on the same sample as its FLICK.
const chartText=[
  'bpm 0 202','beat 0 4/4',
  'slide 96 0-3 -> 192 0-3 ~> 196 2-5 ~> 204 4-7 ~> 228 6-9 ~> 263 6-9 -> 264 0-3 ~> 268 2-5 ~> 276 4-7 ~> 300 6-9 -> 336 6-9',
  'slide 192 12-15 ~> 196 10-13 ~> 204 8-11 ~> 228 6-9 ~> 263 6-9 -> 264 12-15 ~> 268 10-13 ~> 276 8-11 ~> 300 6-9 -> 336 6-9',
  'flick 192 3-6','flick 192 9-12','flick 264 3-6','flick 264 9-12'
].join('\n');
async function fixture(swipe,grip){
  const m=await prefill({chartText});
  for(const n of m.doc.notes){
    setHand(n,n.l<8?'L':'R');
    chooseTechnique(n,n.kind==='slide'?grip:swipe);
    if(n.kind==='slide'&&grip==='press')n.fingers=[n.hand+'4'];
    n.slideRelays=[];
    mark(n);
  }
  return m;
}
const synth=(m,mode)=>createPoseSynth(m.pc,m.activeNotes,m.timeline,m.doc,mode);
const frame=ms=>Math.round(ms/dt);
function checkGrip(m,s,slide){
  const h=slide.hand,ribbon=m.activeNotes[slide.eventIndex];
  const hits=m.doc.notes.filter(n=>n.kind==='flick'&&n.hand===h);
  assert.equal(hits.length,2);
  const pads=q=>s.evalPoseAt(q*dt)[h].fingers.filter(onDeck);
  for(let q=frame(slide.ms);q<=frame(slide.endMs);q++){
    const down=pads(q),[l,r]=spanAt(ribbon,q*dt);
    assert.ok(down.some(f=>f.tip.x>=l&&f.tip.x<r),h+' left ribbon at '+q);
    const hit=hits.find(n=>q>=frame(n.ms)&&q<=frame(n.ms)+5);
    if(hit){
      assert.ok(hit.fingers.every(id=>down.some(f=>f.id===id)),h+' missed swipe at '+q);
    }else{
      // Never keep the palm or the two swiping fingers down for the gap.
      assert.deepEqual(down.map(f=>f.id),slide.fingers,h+' grip at '+q);
      assert.ok(down.every(f=>f.noteId===slide.noteId));
    }
  }
  for(const hit of hits){
    const center=q=>pads(q).filter(f=>hit.fingers.includes(f.id))
      .reduce((sum,f)=>sum+f.tip.x,0)/hit.fingers.length;
    const start=frame(hit.ms);
    for(let k=start;k<=start+6;k++){
      const prev=pads(k-1);
      for(const f of pads(k)){
        const a=prev.find(g=>g.id===f.id)?.tip,b=f.tip;
        if(!a)continue;
        const speed=HZ*Math.hypot((b.x-a.x)*IR.pitch,(b.deckV-a.deckV)*IR.depth,(b.z-a.z)*IR.zScale);
        assert.ok(speed<=limits.tip+.01,f.id+' speed '+speed+' at '+k);
      }
    }
    assert.ok((center(start+5)-center(start))*(h==='L'?1:-1)>1,h+' must swipe inward at '+start);
  }
}
for(const swipe of ['palm_flick','flick'])for(const grip of ['press','join']){
  test(swipe+' across two moving SLIDEs restores the '+grip+' grip after each swipe',async()=>{
    const m=await fixture(swipe,grip),original=structuredClone(m.doc);
    for(const mode of ['hybrid','annotations_only']){
      const s=synth(m,mode);
      for(const n of m.doc.notes)if(n.kind==='slide')checkGrip(m,s,n);
      assert.deepEqual(createJudgment(m.pc,s,m.doc).final.counts,[16,0,0,0]);
      assert.deepEqual(m.doc,original);
    }
  });
}

const sdk=process.env.MUNI_SDK_DIR;
test('MuniPlay validates both ribbon bends and the intervening hold without media',
  {skip:!sdk&&'set MUNI_SDK_DIR to the local SDK chunks directory'},async()=>{
    const names=readdirSync(sdk);
    const load=name=>import(pathToFileURL(join(sdk,names.find(f=>f.startsWith(name+'-')&&f.endsWith('.js')))).href);
    const {p:parse}=await load('arbiter'),{S:Simulation}=await load('engine');
    for(const swipe of ['palm_flick','flick']){
      const m=await fixture(swipe,'press');
      const lines=['VERSION\t1.00.00','MUSIC\t0','DIFFICULT\t3','BPM_DEF\t202\t202\t202\t202','BPM\t0\t0\t202'];
      for(const n of m.activeNotes){
        if(n.kind==='flick')lines.push(['FLK',0,n.tick,n.l,n.w].join('\t'));
        else for(let i=1;i<n.nodes.length;i++){
          const a=n.nodes[i-1],b=n.nodes[i];
          lines.push([b.joinType==='curve'?'SLC':'SLD',0,a.tick,a.l,a.w,b.tick-a.tick,b.l,b.w].join('\t'));
        }
      }
      const chart=parse(lines.join('\n')),sim=new Simulation(chart,{mode:'autoplay'});
      const player={getBaseChart:()=>chart,getSimulationEngine:()=>sim,getPlayOptions:()=>sim.getOptions()};
      const {judgment,replay}=buildMuniReplay(player,{...m,synth:synth(m,'hybrid')});
      assert.deepEqual(judgment.final.counts,[16,0,0,0]);
      assert.ok(sim.verifyReplay(replay).valid);
    }
  });
