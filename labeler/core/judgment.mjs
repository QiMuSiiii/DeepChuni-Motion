import {IR,dt,HZ,onDeck} from '../../air-physics/air-sensor-refined.mjs';
import {limits} from '../../runtime/v2/motion-limits.mjs';
import {spanAt} from '../../runtime/v2/group-planner.mjs';
import {airborne,sides} from './schema.mjs';
import {airTailPlan,headDown,tailMotion} from './air-tails.mjs';
import {relayContacts} from './relays.mjs';

export const tiers=['JUSTICE CRITICAL','JUSTICE','ATTACK','MISS'];
const both=['L','R'];
const step=ms=>Math.round(ms/dt);
const beamFrames=9;
const sweepFrames=4; // at most one critical window at 120 Hz
const weight=[101,100,50,0],gain=[100,80,10,0];
const gaugeWeight=j=>['hold','slide'].includes(j.kind) ? .5 : 1;

// A replay is immutable for one synth/anchor revision. Keep cumulative rows
// so a backwards seek costs the same as a forward seek and never re-scores.
export function summarize(events){
  const total=events.length,capacity=events.reduce((s,j)=>s+gaugeWeight(j),0);
  const counts=[0,0,0,0],history=[];
  let points=0,combo=0,maxCombo=0,gauge=0;
  function snapshot(progress=0){
    return {score:Math.floor(points*10000/(total||1)),combo,maxCombo,counts:[...counts],
      gauge:Math.min(12000,gauge*120/(capacity||1)),progress};
  }
  const empty=snapshot();
  for(const j of events){
    const i=j.tier;
    counts[i]++;points+=weight[i];gauge+=gain[i]*gaugeWeight(j);
    combo=i===3?0:combo+1;maxCombo=Math.max(combo,maxCombo);
    history.push(snapshot((history.length+1)/total));
  }
  function at(ms){
    let l=0,r=total;
    while(l<r){const m=(l+r)>>>1;if(events[m].ms<=ms)l=m+1;else r=m}
    return history[l-1]??empty;
  }
  return {events,at,final:at(Infinity)};
}

// Compress each 120 Hz pose to physical sensor contacts. Target lanes, labels
// and solver note IDs alone never count as hits.
function sampleHand(hand){
  if(!hand)return {pads:[],x:0,z:0,air:false};
  const down=(hand.fingers??[]).filter(onDeck);
  const pads=down.map(f=>f.tip.x);
  const x=hand.wrist?.x??hand.palm?.x??pads[0]??0;
  const z=hand.palmHeightCm??(hand.palm?.z??0)*IR.zScale;
  const palm=hand.palmSpan??(hand.control==='palm'&&pads.length>=3?
    [Math.min(...pads)-.3,Math.max(...pads)+.3]:null);
  return {x,z,pads,palm,air:!!hand.irMask||z>=IR.beams[0].z};
}
function covers(hand,l,r){
  return hand.pads.some(x=>x>=l&&x<r)||!!(hand.palm&&hand.palm[1]>l&&hand.palm[0]<r);
}
function strain(a,b){
  const dx=Math.abs(a.x-b.x)*IR.pitch*HZ,dz=(b.z-a.z)*HZ;
  const ratio=Math.max(dx/limits.x,Math.hypot(dx,dz)/limits.arm,dz/IR.up,-dz/IR.down);
  return ratio>2?3:ratio>1.35?2:ratio>1.01?1:0;
}
export function timingTier(offsetMs,ex=false){
  const d=Math.abs(offsetMs);
  return d<=(ex?50:1000/30)+1e-6?0:d<=50+1e-6?1:d<=1000/12+1e-6?2:3;
}

// Synth tracks are immutable during an anchor drag. Reuse only unanchored
// samples, and re-check both curves before reuse so moving or deleting an
// anchor also restores every affected frame. Bound retention on long charts.
const baseSamples=new WeakMap();
export function createJudgment(pc,synth,doc){
  const labels=new Map(doc?.notes.map(n=>[n.noteId,n]));
  const geometry=new Map(pc.notes.map(n=>[n.id,n]));
  const downstrokes=new Set(),transfers=new Map();
  const assigned=n=>n&&synth.mode!=='solver_only'&&(synth.mode!=='hybrid'||n.verified||n.source==='human_edited');
  for(const n of labels.values()){
    if(n.slideRelays?.length&&assigned(n)){
      const cuts=relayContacts(n,doc.notes);
      if(cuts.some(c=>c?.landing))transfers.set(n,cuts);
    }
    if(n.kind==='airhold'){
      for(const h of airTailPlan(n,doc.notes).hands)downstrokes.add(h+'/'+step(n.endMs));
    }else if(airborne(n)&&headDown(n)){
      for(const h of sides(n.hand))downstrokes.add(h+'/'+step(n.ms));
    }
  }
  const cache=new Map(),last=new Map(),strikes=new Map();
  const maxFrame=(synth.count??Infinity)-1;
  let base=baseSamples.get(synth);
  if(!base&&synth.sample&&synth.anchorRevision!=null&&maxFrame<=45000){
    base=new Array(maxFrame+1);
    baseSamples.set(synth,base);
  }
  function sample(k){
    k=Math.min(maxFrame,Math.max(0,k));
    let a=cache.get(k);
    if(!a){
      if(base?.[k]&&!synth.sample('L',k*dt,k).anchored&&!synth.sample('R',k*dt,k).anchored){
        a=base[k];
      }else{
        const p=synth.evalPoseAt(k*dt);
        a={L:sampleHand(p.L),R:sampleHand(p.R)};
        if(base&&!p.L?.anchored&&!p.R?.anchored)base[k]=a;
      }
      cache.set(k,a);
      if(cache.size>512)cache.delete(cache.keys().next().value);
    }
    return a;
  }
  function owners(n,ms){
    if(!assigned(n))return both;
    const cuts=transfers.get(n);
    if(cuts){
      const k=step(ms);
      const seg=n.slideRelays.findLast((s,j)=>cuts[j]?.landing?k>=step(cuts[j].ms):ms>=s.startMs);
      return sides(seg?.hand??n.hand);
    }
    const relay=n.slideRelays?.find(a=>ms>=a.startMs&&ms<a.endMs)??(ms>=n.endMs?n.slideRelays?.at(-1):null);
    return sides(relay?.hand??n.hand);
  }
  function speed(h,k){
    let penalty=0;
    for(let i=k-2;i<=k;i++)penalty=Math.max(penalty,strain(sample(i-1)[h],sample(i)[h]));
    return penalty;
  }
  function swipe(h,k){
    const a=sample(k)[h];
    for(let j=-5;j<=5;j++){
      const b=sample(k+j)[h];
      if(b.pads.length&&Math.abs(a.x-b.x)>=.45)return true;
    }
    return false;
  }
  function head(j,p,n,k){
    const air=airborne(j),down=j.kind!=='airhold'&&(headDown(n)||p.airDir?.startsWith('down'));
    let best={tier:3,offsetMs:null,hand:null};
    // The synth starts an upstroke at onset and ends a downstroke there.
    // Allow the physical flight to/from the first IR beam (up to 9 frames).
    for(const h of owners(n,j.ms)){
      arrival: for(let d=0;d<=10;d++)for(const sign of d?[1,-1]:[1]){
        let q=k+sign*d;
        if(q<0||q>maxFrame)continue;
        const a=sample(q)[h];
        let offset=q-k;
        if(air){
          if(!a.air)continue;
          offset-=Math.sign(offset)*Math.min(d,sign===(down?-1:1)?beamFrames:0);
        }else{
          if(!covers(a,j.l,j.r+1))continue;
          if(j.kind==='flick'&&!swipe(h,q))continue;
          // A contact that began early and stayed down has one arrival,
          // even when its release occurs after the nominal hit time.
          if(q<=k&&j.kind!=='flick'){
            let edge=q;
            while(edge>0&&edge>=k-10&&covers(sample(edge-1)[h],j.l,j.r+1))edge--;
            if(edge>=k-10){q=edge;offset=q-k}
          }
          // One uninterrupted contact cannot replay a same-lane jack.
          const previous=strikes.get(h+'/'+j.l+'/'+j.r);
          if(previous!=null&&previous.k<k){
            let fresh=false;
            for(let f=q;f>previous.q;f--)if(!covers(sample(f-1)[h],j.l,j.r+1)){fresh=true;break}
            if(!fresh)continue;
          }
        }
        const tier=Math.max(timingTier(offset*dt,p.isEx),speed(h,q));
        if(tier<best.tier)best={tier,offsetMs:offset*dt,hand:h,q};
        // Grade arrival once. Waiting on the same pad cannot erase a warp.
        break arrival;
      }
      if(best.tier===0)break;
    }
    if(best.hand&&!air)strikes.set(best.hand+'/'+j.l+'/'+j.r,{k,q:best.q});
    return best;
  }
  // At a shared HOLD end / DOWN, the last beam crossing completes the
  // sustain. Require an actual uninterrupted fall from IR to the deck
  // within the same flight budget as the wave. Still grade every velocity.
  function descent(h,k,n){
    if(!downstrokes.has(h+'/'+k))return k;
    // A free downward swing ends at deck height without pressing a key.
    const end=sample(k)[h];
    if(!end.pads.length&&!(n?.kind==='airhold'&&tailMotion(n)==='lower'&&Math.abs(end.z-.30*IR.zScale)<=.01))return k;
    for(let f=k;f>Math.max(0,k-beamFrames);f--){
      const a=sample(f-1)[h],b=sample(f)[h];
      if(a.z<=b.z||strain(a,b))break;
      if(a.air)return f-1;
    }
    return k;
  }
  // Bridge only a continuous deck sweep out of a held ribbon into a
  // simultaneous strike. Both real contacts must bracket the transfer.
  function sweepBridge(p,cut){
    const {from,to,outgoing,landing,ms}=cut,k=step(ms);
    if(!outgoing||step(outgoing.ms)!==k)return k;
    const hit=outgoing.note,end=sample(k);
    if(!covers(end[from],hit.l,hit.r+1)||!covers(end[to],...spanAt(p,k*dt)))return k;
    if(landing.ground&&!covers(end[to],landing.note.l,landing.note.r+1))return k;
    for(let f=k;f>=k-sweepFrames;f--){
      const a=sample(f-1),b=sample(f);
      if(strain(a[from],b[from])||strain(a[to],b[to]))return k;
      if(!b[from].pads.some(x=>a[from].pads.some(y=>Math.abs(x-y)*IR.pitch*HZ<=limits.tip)))return k;
      if(covers(a[from],...spanAt(p,(f-1)*dt)))return f;
    }
    return k;
  }
  function body(j,p,n,k,from){
    const air=airborne(j);
    const landing=air&&k===step(p.endMs)?{L:descent('L',k,n),R:descent('R',k,n)}:null;
    let gap=0,drop=0,penalty=0,hand=null;
    for(let f=Math.min(k,from+1);f<=k;f++){
      const ms=f*dt,[l,r]=spanAt(p,ms);
      let best=3;
      for(const h of owners(n,ms)){
        const a=sample(f)[h];
        if(!(air?a.air||f>landing?.[h]:covers(a,l,r)))continue;
        const cost=strain(sample(f-1)[h],a);
        if(cost<best){best=cost;hand=h}
      }
      if(best===3&&transfers.has(n)){
        const cut=transfers.get(n).find(c=>c?.landing&&f<step(c.ms)&&f>=step(c.ms)-sweepFrames);
        if(cut&&f>=(cut.bridge??=sweepBridge(p,cut))){best=0;hand=cut.from}
      }
      if(best===3){gap++;drop=Math.max(drop,gap)}
      else{gap=0;penalty=Math.max(penalty,best)}
    }
    return {hand,dropMs:drop*dt,tier:Math.max(penalty,drop>=6||gap>=4?3:drop>=4?2:drop>=2?1:0)};
  }
  const events=pc.judgments.map(j=>{
    const k=step(j.ms),p=geometry.get(j.noteId)??j,n=labels.get(j.noteId);
    const prev=last.get(j.noteId);
    last.set(j.noteId,k);
    let result;
    if(j.kind==='mine'){
      let hit=false;
      for(let f=k-5;f<=k+5&&!hit;f++)hit=both.some(h=>covers(sample(f)[h],j.l,j.r+1));
      result={tier:hit?3:0};
    }else if(j.role==='tick'){
      const start=prev??step(p.ms);
      const grace=airborne(j)&&start===step(p.ms)?beamFrames:0;
      result=body(j,p,n,k,start+grace);
    }else result=head(j,p,n,k);
    return {...j,...result,judgment:tiers[result.tier]};
  });
  return summarize(events);
}
