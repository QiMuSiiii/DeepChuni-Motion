import {hiSpeedToLookaheadMs} from '../../lookahead/hispeed-physics.mjs';
import {spanAt} from '../../runtime/v2/group-planner.mjs';
import {airborne} from './schema.mjs';
import {clamp} from './interp.mjs';

export const HISPEED_MIN=4,HISPEED_MAX=14,HISPEED_DEFAULT=8,HISPEED_PRESETS=[6,8,10];
export const DEPTH_AT_HORIZON=Math.pow(.12,1.65),DEPTH_RANGE_INV=1/(1-DEPTH_AT_HORIZON);
export const AIR_HEIGHT_Z=2.6,P_MIN=-.14,P_MAX=1.02;
export function hiSpeedToApproachMs(h=HISPEED_DEFAULT){
  return hiSpeedToLookaheadMs(clamp(Number.isFinite(h)?h:HISPEED_DEFAULT,HISPEED_MIN,HISPEED_MAX),{clamp:false});
}
export function createStage3DGeometry(width,height){
  const centerX=width*.5,botHalfW=Math.min(width*.425,455),laneW=botHalfW/8,topHalfW=botHalfW*.215;
  const topY=Math.max(16,Math.round(height*.038)),judgeY=Math.round(height*.565);
  const highwayH=Math.max(40,judgeY-topY),airTopY=judgeY-Math.min(112,Math.round(height*.165));
  const airZoneH=Math.max(20,judgeY-airTopY),screenBottomY=Math.round(judgeY+Math.max(12,height*.025));
  const bezelH=clamp(Math.round(height*.018),8,13),deckTopY=screenBottomY+bezelH;
  const lowerH=Math.max(96,height-deckTopY),sliderTopY=deckTopY+Math.max(15,Math.round(lowerH*.1));
  const sliderRowH=clamp(Math.round(Math.min(laneW*1.15,lowerH*.245)),18,54);
  const sliderMidY=sliderTopY+sliderRowH,sliderBotY=sliderMidY+sliderRowH,span=botHalfW-topHalfW;
  function project(lane,p,z=0){
    const u=p>=0?(Math.pow(Math.max(.04,1-Math.min(1.06,p)*.88),1.65)-DEPTH_AT_HORIZON)*DEPTH_RANGE_INV:
      1+Math.min(-p,.25)*1.4974+Math.max(0,-p-.25)*.92;
    const groundY=topY+highwayH*u,halfW=topHalfW+span*u,scale=Math.max(.01,halfW/botHalfW);
    return {x:centerX+(lane-8)*halfW/8,y:groundY-z/6*airZoneH*scale,groundY,scale,halfW,u};
  }
  function unproject(x,y,nowMs=0,approachMs=1,z=0){
    const k=z/6*airZoneH/botHalfW,u=(y-topY+k*topHalfW)/(highwayH-k*span);
    const lane=8+(x-centerX)/Math.max(1e-6,topHalfW+span*u)*8,du=u-1;
    const depth=clamp(DEPTH_AT_HORIZON+u/DEPTH_RANGE_INV,.04**1.65,1);
    const p=u<=1?(1-depth**(1/1.65))/.88:du<=.25*1.4974?-du/1.4974:-.25-(du-.25*1.4974)/.92;
    return {lane,p,ms:nowMs+p*approachMs,u,inHighway:y>=topY-10&&y<=screenBottomY+6&&lane>=-.35&&lane<=16.35};
  }
  function projectDeck(lane,v,z=0){
    const flare=1+clamp((v-.5)*.022,-.015,.055),camY=sliderMidY+sliderRowH*.65;
    const groundX=centerX+(lane-8)*laneW*flare,groundY=sliderTopY+v*sliderRowH*2;
    const zoom=1+Math.min(.26,Math.max(0,z)*.042),scale=flare*zoom;
    return {x:centerX+(groundX-centerX)*zoom,y:Math.max(deckTopY+3,camY+(groundY-camY)*zoom-Math.max(0,z)*sliderRowH*.26),
      groundX,groundY,scale,laneW:laneW*scale};
  }
  return {width,height,centerX,botHalfW,topHalfW,laneW,topY,judgeY,highwayH,airTopY,airZoneH,screenBottomY,
    bezelH,deckTopY,lowerH,sliderTopY,sliderRowH,sliderMidY,sliderBotY,project,unproject,projectDeck};
}

function section(g,p,z,l,r){
  const q=g.project(clamp(l,0,16),p,z),xR=g.project(clamp(r,0,16),p,z).x;
  return {...q,xL:q.x,xR};
}
export function sampleRibbon3D(g,note,nowMs,approachMs,z=0,relays=[]){
  const start=Math.max(note.ms,nowMs+P_MIN*approachMs),end=Math.min(note.endMs,nowMs+P_MAX*approachMs);
  if(end<=start)return [];
  const stops=new Set([start,end]);
  for(const {ms} of note.nodes??[])if(ms>start&&ms<end)stops.add(ms);
  for(const {startMs:t} of relays)if(t>start&&t<end)stops.add(t);
  const points=[];
  function sample(ms){
    points.push({...section(g,(ms-nowMs)/approachMs,z,...spanAt(note,ms)),ms});
  }
  let prev=start;
  for(const t of [...stops].sort((a,b)=>a-b)){
    const count=Math.ceil((t-prev)/(.04*approachMs));
    for(let j=1;j<count;j++)sample(prev+(t-prev)*j/count);
    sample(t);prev=t;
  }
  return points;
}
const farFirst=(a,b)=>b.p.ms-a.p.ms||a.i-b.i;
export function stageScene(g,nowMs,approachMs,activeNotes,labels,mines=[]){
  const heads=[],bodies=[],cuts=[],hazards=[];
  const min=nowMs+P_MIN*approachMs,max=nowMs+P_MAX*approachMs;
  function collect(p,i){
    if(p.ms>max||(p.endMs??p.ms)<min)return;
    const n=labels[i],z=airborne(p)?AIR_HEIGHT_Z:0,layer=z?'air':'ground';
    const item={p,n,i,z,layer};
    if(n&&p.endMs>p.ms){
      const points=sampleRibbon3D(g,p,nowMs,approachMs,z,n.slideRelays);
      if(points.length)bodies.push({...item,points});
      for(const [j,part] of n.slideRelays.entries()){
        if(!j||part.startMs<min||part.startMs>max)continue;
        const q=section(g,(part.startMs-nowMs)/approachMs,z,...spanAt(p,part.startMs));
        if(q.y>=0&&q.y<=g.screenBottomY)cuts.push({...item,...q,j,text:n.slideRelays[j-1].hand+'→'+part.hand});
      }
    }
    if(p.ms<min)return;
    const q=section(g,(p.ms-nowMs)/approachMs,z,p.l,p.r+1);
    if(q.xL===q.xR){
      if(!n)return;
      if(p.r<0)q.xR+=4;else q.xL-=4;
    }
    const h=clamp(18*q.scale,5,22),top=q.y-h/2,bottom=q.y+h/2;
    if(top>g.screenBottomY||bottom<0)return;
    (n?heads:hazards).push({...item,...q,top,bottom});
  }
  activeNotes.forEach(collect);
  for(const p of mines)collect(p,-1);
  for(const list of [heads,bodies,cuts,hazards])list.sort(farFirst);
  return {g,nowMs,approachMs,heads,bodies,cuts,hazards};
}
export function cutAt3D(scene,x,y){
  if(y<0||y>scene.g.screenBottomY)return;
  return scene.cuts.findLast(q=>Math.abs(y-q.y)<=7&&x>=q.xL-6&&x<=q.xR+6);
}
export function hitTest3D(scene,x,y){
  const {g,nowMs,approachMs,heads,bodies}=scene;
  if(y<0||y>g.screenBottomY)return;
  const cut=cutAt3D(scene,x,y);
  if(cut)return cut;
  for(const layer of ['air','ground']){
    const head=heads.findLast(q=>{
      const pad=Math.max(3,(14-(q.bottom-q.top))/2);
      return q.layer===layer&&x>=q.xL-2&&x<=q.xR+2&&y>=q.top-pad&&y<=q.bottom+pad;
    });
    if(head)return head;
  }
  for(const layer of ['air','ground']){
    const u=g.unproject(x,y,nowMs,approachMs,layer==='air'?AIR_HEIGHT_Z:0);
    if(u.p<P_MIN||u.p>P_MAX||u.lane<-.18||u.lane>16.18)continue;
    const body=bodies.findLast(({p,layer:l})=>{
      if(l!==layer||u.ms<=p.ms||u.ms>=p.endMs)return false;
      const [a,b]=spanAt(p,u.ms);
      return u.lane>=a-.18&&u.lane<=b+.18;
    });
    if(body)return body;
  }
}
export function selectInMarquee3D(scene,{x,y,u,v,keep=[]}){
  const ids=new Set(keep);
  if(y<=scene.g.screenBottomY&&Math.hypot(x-u,y-v)>=3){
    for(const q of scene.heads)if(q.xR>=Math.min(x,u)&&q.xL<=Math.max(x,u)&&
      q.bottom>=Math.min(y,v)&&q.top<=Math.max(y,v))ids.add(q.i);
  }
  return [...ids].sort((a,b)=>a-b);
}
