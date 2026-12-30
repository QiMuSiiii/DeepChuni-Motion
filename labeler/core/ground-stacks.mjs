import {airborne} from './schema.mjs';

// Group by chart geometry, never by rounded pixels or proximity in time.
export const groundKey=p=>airborne(p)||p.kind==='mine'?null:p.ms+'/'+p.l+'/'+p.r;
export function groundStacks(items,noteOf=item=>item){
  const groups=new Map(),stacks=[];
  for(const item of items){
    const key=groundKey(noteOf(item));
    if(key==null)continue;
    const group=groups.get(key);
    if(!group)groups.set(key,[item]);
    else if(group.push(item)===2)stacks.push(group);
  }
  return stacks;
}

export function stackHeads(heads){
  const stacks=groundStacks(heads,q=>q.p);
  for(const stack of stacks)for(const q of stack)q.stack=stack;
  return stacks;
}

export function nextHead(head,after){
  if(!head?.stack||after==null)return head;
  const a=head.stack,i=a.findIndex(q=>q.n.eventIndex===after);
  return i<0?head:a[(i+a.length-1)%a.length];
}

export function labelAt(heads,x,y){
  return heads.findLast(q=>{
    const b=q.badgeBox;
    return b&&x>=b.left&&x<=b.right&&y>=b.top&&y<=b.bottom;
  });
}
