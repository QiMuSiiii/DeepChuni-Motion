import {IR,ease,flightTime,sampleHand,onDeck,dt} from '../../air-physics/air-sensor-refined.mjs';
import {solveRigidDigitChain,U_ROOT,V_ROOT,STRIKE_ROW,REST_OFF} from '../../runtime/v2/digit-ik.mjs';
import {spanAt,mid} from '../../runtime/v2/group-planner.mjs';
import {clamp,mix,wristCurve,cosine} from './interp.mjs';
import {sides,airborne,gestures} from './schema.mjs';

const floor=.30*IR.zScale;
export {floor as deckHeightCm};
const isDip=n=>n.subPrimitive==='air_dip'||['dip','air_dip'].includes(n.airAction?.motion);
const flightFrames=peak=>{
  const {rise,fall}=flightTime(floor,peak,floor);
  // Rounding down can put the cruise portion above the IR speed limit.
  return {up:Math.max(1,Math.ceil(rise/dt)),down:Math.max(1,Math.ceil(fall/dt))};
};
const sign=h=>h==='L'?-1:1;
const frame=t=>Math.round(t/dt);
function targets(h,count,notes,active,mask){
  const array=()=>new Float32Array(count);
  const x=array().fill(NaN),z=array().fill(floor),v=array().fill(.62);
  const tips=Array.from({length:5},()=>({x:array(),v:array(),note:new Array(count)}));
  const air=[],dips=[],groups=new Map(),lastPress=Array(5).fill(-100);
  const direction=sign(h);
  // Simultaneous same-hand palms and AIR notes share one span, grouped or not.
  const chords=new Map(),airs=new Map();
  const chordKey=n=>frame(n.ms);
  for(const n of notes){
    if(!sides(n.hand).includes(h))continue;
    if(n.subPrimitive==='palm'){
      const key=chordKey(n),span=chords.get(key)??[16,0];
      span[0]=Math.min(span[0],n.l);span[1]=Math.max(span[1],n.r+1);chords.set(key,span);
    }
    if(airborne(n)||n.primitive==='CLOTH_AIR'){
      const key=chordKey(n),span=airs.get(key)??[16,0];
      span[0]=Math.min(span[0],n.l);span[1]=Math.max(span[1],n.r+1);airs.set(key,span);
    }
  }
  function stroke(n,s,start,end){
    if(!sides(s.hand).includes(h))return;
    const a=airborne(n)||s.primitive==='CLOTH_AIR';
    const ids=s.fingers.filter(f=>f[0]===h).map(f=>+f[1]-1);
    const p=active[n.eventIndex],center=n.contactX??mid(p);
    const action=n.airAction,peak=action?.peakCm??IR.peak;
    if(a){
      const motion=s.subPrimitive==='air_dip'?'dip':action?.motion??'raise';
      const dip=motion==='dip'||motion==='air_dip',lower=motion==='lower';
      const {up,down}=flightFrames(peak);
      // First build the upper envelope. A dip needs room for a complete
      // approach AND a complete rebound before the final descent.
      const begin=dip||lower?start-down-up:start;
      const tail=lower?start-down:Math.max(end,start+up+2);
      if(dip)dips.push({n,start,up,down});
      for(let k=Math.max(0,begin);k<=Math.min(count-1,tail+down);k++){
        const u=ease(Math.min((k-begin)/up,1-(k-tail)/down));
        const height=mix(floor,peak,u);
        if(z[k]>height+1e-6)continue;
        z[k]=Math.max(z[k],height);
        // Preserve an existing flight's lateral path. The dip blends from
        // that path to the actual strike below, even at equal peak heights.
        if(dip&&air[k])continue;
        air[k]=n;
        const span=chords.get(start)??airs.get(start);
        const [l,r]=span??spanAt(p,k*dt);
        const dx=span?0:(action?.targetX??center)-mid(p);
        const dir=action?.dir??'';
        x[k]=(l+r)/2+dx+(motion==='wave'?Math.sin(Math.PI*u)*2:u)*(dir.includes('left')?-1:dir.includes('right')?1:0);
      }
      if(airborne(n)&&!dip)return;
      end=start;
    }
    const rub=s.primitive==='LOCKED_RUB',sweep=s.primitive==='SWEEP_BLADE',flick=s.subPrimitive==='flick';
    const palm=s.subPrimitive==='palm',press=s.primitive==='INDEP_PRESS';
    const chord=palm&&n.ms===n.endMs?chords.get(chordKey(n)):null;
    const group=n.gestureGroupId&&(rub||sweep)?n.gestureGroupId:null;
    const prev=group&&groups.get(group);
    if(group)groups.set(group,{end,x:center,n});
    const stop=Math.min(count-1,n.slideRelays.length?end:Math.max(end,start+(flick?5:press?1:2)));
    for(let j=0;j<ids.length;j++){
      const i=ids[j],tip=tips[i],row=s.row==='both'?(j%2?'lower':'upper'):s.row;
      const depth=row==='upper'?.36:row==='lower'?.68:STRIKE_ROW[i];
      if(press){
        for(let k=Math.max(lastPress[i],start-2,0);k<start;k++)if(tip.note[k]?.primitive==='INDEP_PRESS')tip.note[k]=null;
        lastPress[i]=start+1;
      }
      const from=prev&&prev.end<start?prev.end+1:start;
      for(let k=Math.max(0,from);k<=stop;k++){
        const [l,r]=chord??spanAt(p,k*dt);
        let tx=n.contactX==null?(l+r)/2:n.contactX+(l+r)/2-mid(p);
        if(k<start){
          const u=(k-prev.end)/(start-prev.end);
          tx=mix(prev.x,center,u)+(rub&&Math.abs(prev.x-center)<1?.26*Math.sin(2*Math.PI*u):0);
          if(n.verified||prev.n.verified||n.source==='human_edited')mask[k]=1;
        }
        if(palm&&ids.length>1){
          // Keep a wide chord inside a reachable palm so IK abduction cannot yank the wrist.
          const width=Math.min(r-l,3.4);
          tx+=width*direction*((j+.5)/ids.length-.5);
        }
        else if(!press)tx+=direction*(j-(ids.length-1)/2)*.52;
        if(flick)tx+=direction*2*clamp((k-start)/5,0,1);
        tip.x[k]=clamp(tx,.04,15.96);tip.v[k]=depth;tip.note[k]=n;
      }
    }
  }
  for(const n of notes){
    const a=n.slideRelays;
    if(!a.length)stroke(n,n,frame(n.ms),frame(n.endMs));
    else a.forEach((s,j)=>{
      const overlap=t=>t?.handoffMode==='overlap_relay'?2:t?.handoffMode==='both_hold'?5:0;
      stroke(n,s,frame(s.startMs)-overlap(s),frame(s.endMs)+(j+1<a.length?(overlap(a[j+1])||-1):0));
    });
  }
  // Cut the touch into the completed envelope, including any overlapping
  // hold. A higher surrounding flight needs longer ramps on its own side.
  for(const {n,start,up,down} of dips){
    const before=z[Math.max(0,start-down)],after=z[Math.min(count-1,start+up)];
    const fall=flightFrames(before).down,rise=flightFrames(after).up;
    let sum=0,num=0;
    for(let i=0;i<5;i++)if(tips[i].note[start]){
      sum+=tips[i].x[start]-direction*U_ROOT[i];num++;
    }
    const touchX=num?clamp(sum/num,0,16):x[start];
    for(let k=Math.max(0,start-fall);k<=Math.min(count-1,start+rise);k++){
      const u=ease(k<start?(start-k)/fall:(k-start)/rise);
      z[k]=Math.min(z[k],mix(floor,k<start?before:after,u));
      x[k]=mix(touchX,x[k],u);
      air[k]=n;
    }
  }
  let last=-1;
  for(let k=0;k<count;k++){
    let sum=0,num=0;
    for(let i=0;i<5;i++)if(tips[i].note[k]){sum+=tips[i].x[k]-direction*U_ROOT[i];num++}
    if(num&&z[k]<=floor+.01)x[k]=clamp(sum/num,0,16);
    if(!Number.isFinite(x[k]))continue;
    const idle=h==='L'?4:12;
    for(let j=last+1;j<k;j++){
      const t=last<0?0:last;
      x[j]=mix(last<0?idle:x[last],x[k],ease((j-t)/(k-t)));
    }
    last=k;
  }
  x.fill(last<0?(h==='L'?4:12):x[last],last+1);
  // Takeoff must continue from the grounded palm/wrist x. AIR centers alone
  // would snap sideways on the first airborne frame.
  for(let k=1;k<count;k++){
    if(!(z[k-1]<=floor+.01&&z[k]>floor+.01)||!Number.isFinite(x[k-1])||!Number.isFinite(x[k]))continue;
    const shift=x[k-1]-x[k];
    if(Math.abs(shift)<1e-4)continue;
    for(let j=k;j<count&&z[j]>floor+.01;j++)if(Number.isFinite(x[j]))x[j]+=shift;
  }
  return {x,z,v,tips,air};
}

// Evaluate one chain for collision candidates without building an entire pose.
function digit(dir,i,tip,k,x,rock,lift){
  const n=tip.note[k];
  // Solve at a fixed origin to avoid the IK module's absolute 6-lane height cap.
  const root={x:dir*U_ROOT[i],deckV:1.04+V_ROOT[i]/3,z:1.82+(i ? .33 : .28),p:-.075};
  const target={x:n?tip.x[k]-x:dir*REST_OFF[i],v:n?tip.v[k]:STRIKE_ROW[i],
    pressure:n?1:0,isAir:lift>.8,overhang:true,rebound:0};
  const chain=solveRigidDigitChain(i,root,target,n?.primitive==='PALM_JOIN' ? .85 : .22,1.82,0);
  for(const name of ['mcp','pip','dip','tip']){
    const p=chain[name];p.x+=x;p.deckV+=rock;p.z+=lift-1.82;
  }
  // Remove sub-ulp IK roundoff at a fully pressed fingertip.
  chain.tip.z=Math.max(0,chain.tip.z);
  return chain;
}
function rigid(h,b,t,k,xBody){
  const dir=sign(h),{x,zCm,deckV}=b,rock=deckV-.62,lift=Math.max(0,zCm/IR.zScale-.30);
  const y=1.04+rock,z=Math.max(.30,zCm/IR.zScale),isAir=lift>.8;
  const joint=(x,deckV,z,p)=>({x,deckV,z,p});
  const air=t.air[k];
  let current=air;
  const fingers=t.tips.map((tip,i)=>{
    const n=tip.note[k],pressure=n?1:0;
    if(n&&!isAir)current=n;
    const chain=digit(dir,i,tip,k,x,rock,lift);
    const pressed=onDeck(chain);
    return {...chain,id:h+(i+1),num:i+1,nameCn:'拇食中无小'[i],fullCn:(h==='L'?'左':'右')+'拇食中无小'[i],
      pressure,pressed,holding:!!(pressed&&n?.endMs>n?.ms),role:n?.kind.toUpperCase()??(isAir?'AIR':'IDLE'),
      control:n?.subPrimitive??null,unit:null,targetLane:n?tip.x[k]:null,laneSpan:n?[n.l,n.r+1]:null,noteId:n?.noteId??air?.noteId??null};
  });
  const name=current?gestures[current.primitive][current.subPrimitive]:isAir?'抬手':'悬停';
  const hand={hand:h,palm:joint(x,y+.14/3,z,-.1),wrist:joint(x,y+.66,z+.06,-.18),
    elbow:joint(mix(xBody+dir*2.78,x,.46)+dir*.96,3.12,.82+.48*lift,-.4),
    shoulder:joint(xBody+dir*2.78,3.45,1.32+.12*lift,-.62),deckV,anchored:!!b.anchored,
    yawRad:0,swipe:current?.kind==='flick',glide:current?.primitive==='SWEEP_BLADE',technique:current?.primitive??'IDLE',
    isAir,airDir:air?.airAction?.dir??null,control:current?.subPrimitive??null,activeSummaryCn:name,
    isMultiFingerActive:fingers.filter(f=>f.pressed).length>1,fingers};
  Object.assign(hand,sampleHand(hand,IR));
  hand.airPhase=hand.contact?'触板':hand.irMask?'滞空':isAir?(t.z[k]>t.z[k-1]?'上升':'回落'):'悬停';
  return hand;
}

export function createPoseSynth(pc,activeNotes,solver,doc,mode='hybrid'){
  const count=Math.ceil(doc.chart.durationMs/dt)+1,mask=new Float32Array(count);
  const pure=mode==='annotations_only',original=mode==='solver_only';
  if(pure)mask.fill(1);
  else if(!original)for(const n of doc.notes){
    if(!n.verified&&n.source!=='human_edited')continue;
    const air=airborne(n)||n.airAction||n.primitive==='CLOTH_AIR';
    const dip=isDip(n),{up,down}=dip?flightFrames(n.airAction?.peakCm??IR.peak):{};
    const start=frame(n.ms)-(dip?up+down:n.airAction?.motion==='lower'?24:0);
    let end=frame(n.endMs)+(dip?up+2+down:air?24:5);
    // A verified palm with simultaneous AIR must keep the edited center through
    // takeoff; otherwise hybrid blend snaps back to the unedited solver x.
    if(!air)for(const o of doc.notes){
      if(frame(o.ms)!==frame(n.ms)||!sides(o.hand).some(side=>sides(n.hand).includes(side)))continue;
      if(!(airborne(o)||o.airAction||o.primitive==='CLOTH_AIR'))continue;
      const odip=isDip(o),flight=odip?flightFrames(o.airAction?.peakCm??IR.peak):null;
      end=Math.max(end,frame(o.endMs)+(odip?flight.up+2+flight.down:24));
    }
    for(let k=Math.max(0,start-16);k<=Math.min(count-1,end+16);k++)
      mask[k]=Math.max(mask[k],cosine(1-Math.max(start-k,k-end,0)/16));
  }
  const tracks={},curves={};
  function updateAnchors(){
    for(const h of ['L','R'])curves[h]=wristCurve(original?[]:doc.wristAnchors[h]);
  }
  updateAnchors();
  for(const h of ['L','R'])tracks[h]=targets(h,count,doc.notes,activeNotes,mask);
  if(original)mask.fill(0);
  const index=ms=>clamp(frame(ms),0,count-1);
  function sample(h,ms,k=index(ms)){
    const a=tracks[h],u=mask[k];
    let x=a.x[k],zCm=a.z[k],deckV=a.v[k];
    if(u<1){
      const t=solver.tracks?.[h];
      const w=t?null:solver.evalWristsAt(k*dt)[h].wrist;
      x=mix(t?t.x[k]:w.x,x,u);
      zCm=mix((t?t.z[k]+.3:w.z-.06)*IR.zScale,zCm,u);
      deckV=mix(t ? .62+(t.rock?.[k]??0) : w.deckV-1.08,deckV,u);
    }
    const base={x,zCm,deckV};
    const w=doc.wristAnchors[h].length&&!original?curves[h](ms,base):base;
    if(w.anchored)w.zCm=Math.max(floor,w.zCm);
    return w;
  }
  function evalPoseAt(ms){
    const k=index(ms),a=sample('L',ms,k),b=sample('R',ms,k);
    if(!mask[k]&&!a.anchored&&!b.anchored)return solver.evalPoseAt(ms);
    const raw=mask[k]?null:solver.evalPoseAt(ms);
    const xBody=raw?.xBody??clamp((a.x+b.x)/2,5.8,10.2);
    const L=raw&&!a.anchored?raw.L:rigid('L',a,tracks.L,k,xBody);
    const R=raw&&!b.anchored?raw.R:rigid('R',b,tracks.R,k,xBody);
    const wristCrossed=L.wrist.x>R.wrist.x;
    L.isCross=R.isCross=wristCrossed;
    return {ms,xBody,L,R,wristCrossed,irMask:L.irMask|R.irMask};
  }
  function evalDigit(h,k,i,w){
    return digit(sign(h),i,tracks[h].tips[i],k,w.x,w.deckV-.62,Math.max(0,w.zCm/IR.zScale-.30));
  }
  return {mode,count,mask,tracks,solver,evalPoseAt,sample,evalDigit,updateAnchors};
}
