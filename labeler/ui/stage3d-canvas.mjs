import {DEPTH_ORIGIN,heightToWorldY,buildScrollModel,createLxnsStageGeometry,stageScene,hiSpeedToApproachMs} from '../core/perspective-3d.mjs';
import {verified} from '../core/schema.mjs';
import {spanAt} from '../../runtime/v2/group-planner.mjs';
import {surface,handInk,line,dot,badge,drawStack,drawAirTail} from './chart-canvas.mjs';
import {cabinetController} from './lxns-runtime.mjs';

const aliases={sweep:'stair',rub_protect:'rub',fixed_brace:'spread'};
export function adaptPoseForLxnsDeck(pose){
  if(!pose)return pose;
  function adapt(hand){
    return {...hand,control:aliases[hand.control]??hand.control,fingers:hand.fingers.map(f=>({
      ...f,control:aliases[f.control]??f.control,unit:f.unit??f.noteId
    }))};
  }
  return {...pose,L:adapt(pose.L),R:adapt(pose.R)};
}

const gold='#ffdf7c';
function pill(c,x,y,text,ink,w){
  c.beginPath();c.roundRect(x-w/2,y-7,w,14,6);
  c.fillStyle='rgba(7,17,37,.84)';c.fill();c.strokeStyle=ink;c.lineWidth=1;c.stroke();
  c.fillStyle='#fff';c.fillText(text,x,y,w-4);
}
function ribbon(c,q,active,marks){
  if(!marks&&!active)return;
  const {n,points}=q;
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i];
    const part=n.slideRelays.find(r=>r.startMs<=a.ms&&a.ms<r.endMs);
    const color=marks?handInk(c,part?.hand??n.hand,a.xL,a.xR):'#fff';
    for(const x of ['xL','xR']){
      if(active&&marks)line(c,a[x],a.y,b[x],b.y,'#fff',4);
      line(c,a[x],a.y,b[x],b.y,color,2.2);
    }
  }
}
function outline(c,q,active,hovered,marks){
  const {xL,xR,y,top,bottom,scale,n}=q,w=xR-xL;
  const ok=verified(n),ink=n.ambiguous?'#abc1dc':handInk(c,n.hand,xL,xR);
  if(marks){
    if(q.layer==='air'&&(active||hovered)){
      c.setLineDash([3,3]);line(c,xL+w/2,y,xL+w/2,q.groundY,'#a0ffff',1.5);
      c.setLineDash([]);dot(c,xL+w/2,q.groundY,2.5,'#a0ffff');
    }
    if(!ok)c.setLineDash([4,3]);
    c.beginPath();c.roundRect(xL,top,w,bottom-top,3);c.lineWidth=ok?2:1.5;c.strokeStyle=ink;c.stroke();
    c.setLineDash([]);c.globalAlpha=ok?1:.65;line(c,xL,bottom,xR,bottom,ink,ok?3:2);c.globalAlpha=1;
  }
  if(active){
    c.save();c.shadowColor='#6bffff';c.shadowBlur=10;c.strokeStyle='#fff';c.lineWidth=2.5;
    c.beginPath();c.roundRect(xL-3,top-3,w+6,bottom-top+6,5);c.stroke();c.restore();
  }
  if(marks&&(ok||n.ambiguous)){
    const color=ok?'#65ffad':'#cfdae9',compact=scale<.45||w<22;
    dot(c,xR,top,compact?3:6.5,'#071728');
    if(compact)dot(c,xR,top,2,color);
    else{c.fillStyle=color;c.fillText(ok?'✓':'?',xR,top)}
  }
}
function drawMarks(c,scene,s,marks,hover,drag){
  c.save();c.textAlign='center';c.font='bold 10px "Segoe UI","Microsoft YaHei",sans-serif';
  const active=q=>s.selected.has(q.i),occupied=[];
  for(const q of scene.bodies)ribbon(c,q,active(q),marks);
  for(const q of scene.heads)outline(c,q,active(q),hover?.i===q.i,marks);
  if(marks){
    for(const q of scene.tails)occupied.push(drawAirTail(c,q,s));
    for(const q of scene.cuts){
      line(c,q.xL,q.y,q.xR,q.y,gold,2.5);dot(c,q.xL,q.y,4,gold);
      if(active(q)||q.scale>=.5){
        pill(c,q.xL-20,q.y,q.text,gold,34);occupied.push({x:q.xL-20,y:q.y,w:34});
      }
    }
    for(const stack of scene.stacks){
      const q=stack[0],x=(q.xL+q.xR)/2;
      const half=Math.max((q.xR-q.xL)/2,stack.length*16);
      occupied.push(drawStack(c,stack,s.selected,x-half,x+half,Math.max(8,q.top-8)));
    }
    const priority=scene.heads.filter(q=>!q.stack).reverse().sort((a,b)=>Number(active(b))-Number(active(a)));
    for(const q of priority){
      const width=q.xR-q.xL;
      if(width<(q.n.holdBodyPosture?14:26)||q.scale<.36)continue;
      const arrow=q.layer==='air'?({up:'↑',down:'↓',upleft:'↖',upright:'↗',downleft:'↙',downright:'↘'}[q.p.airDir]??'↑'):
        q.p.kind==='flick'?'↔':'';
      const text=arrow+badge(q.n),x=q.xL+width/2,w=Math.min(Math.max(width,q.n.holdBodyPosture?42:0),Math.max(24,8+text.length*8));
      const y=q.top-5;
      if(occupied.some(p=>Math.abs(y-p.y)<15&&Math.abs(x-p.x)<(w+p.w)/2+1))continue;
      occupied.push({x,y,w});pill(c,x,y,text,handInk(c,q.n.hand,x-w/2,x+w/2),w);
    }
    if(hover?.ms!=null&&!drag&&!s.playing){
      const [a,b]=spanAt(s.activeNotes[hover.i],hover.ms),z=scene.zAt(hover.ms);
      const l=scene.g.projectLane(a,z,hover.worldY),r=scene.g.projectLane(b,z,hover.worldY);
      if(l&&r){c.setLineDash([4,3]);line(c,l.x,l.y,r.x,r.y,'#fff',2);c.setLineDash([])}
    }
  }
  // LXNS emits section beams without result text for AIR-HOLD. Only fill
  // gaps in the native text stream, including effects culled by its budget.
  for(const j of s.extraResults??[]){
    const age=s.now-j.ms;
    if(age<0)break;
    if(age>280)continue;
    const p=scene.g.projectLane((j.l+j.r+1)/2,DEPTH_ORIGIN,heightToWorldY(j));
    if(!p)continue;
    c.globalAlpha=Math.min(1,(280-age)/90);
    pill(c,p.x,p.y-16-age*.05,j.judgment,['#ffdc69','#ffad6c','#81df9e','#ff6172'][j.tier],j.judgment.length*6+12);
  }
  c.globalAlpha=1;
  if(drag?.box){
    const {x,y,u,v}=drag;
    c.fillStyle='#53e3d42c';c.fillRect(x,y,u-x,v-y);c.strokeStyle='#53e3d4';c.strokeRect(x,y,u-x,v-y);
  }
  c.restore();
}

export function stage3DCanvas(el,s,view,draw,rate){
  const $=id=>document.querySelector('#'+id);
  // In geometry/interaction tests the supplied canvas is the overlay itself.
  const real=!!$('lxnsOverlay')?.getContext,overlay=real?$('lxnsOverlay'):el;
  const host=real?cabinetController({canvas:$('official-screen'),deck:$('official-deck'),status:$('lxnsStatus'),
    s,draw,rate,poseAt:(_,ms)=>adaptPoseForLxnsDeck(s.synth.evalPoseAt(ms))}):null;
  let source,scroll;
  function render(hover,drag){
    const m=host?.render(!!drag);
    if(host&&!m)return null;
    const {c,w,h}=surface(overlay);
    if(!w||!h)return null;
    if(source!==s.pc){source=s.pc;scroll=buildScrollModel(source.timeline)}
    const g=createLxnsStageGeometry(w,h,m);
    const scene=stageScene(g,s.now,hiSpeedToApproachMs(view.hiSpeed),s.activeNotes,s.doc.notes,s.mines,scroll);
    drawMarks(c,scene,s,view.stageMarks!==false,hover,drag);
    return scene;
  }
  return {overlay,render,onChartChanged:()=>host?.onChartChanged(),show(active){
    if(!real)return;
    el.hidden=active;$('lxnsWrap').hidden=!active;
    if(active)host.retry();
  }};
}
