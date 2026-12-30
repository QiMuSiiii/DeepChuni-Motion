// Milliseconds relative to the *chart* time, negative = FAST, positive = LATE.
// Each row nests inclusive JC, JUSTICE and ATTACK intervals in that order.
// The first containing interval wins. Missing intervals are impossible grades.
const interval=(lo,hi)=>Object.freeze([lo,hi]);
const symmetric=radius=>interval(-radius,radius);
const row=(...ranges)=>Object.freeze(ranges);

export const windows=Object.freeze({
  tap:row(symmetric(33.333),symmetric(66.667),symmetric(83.333)),
  tapEasy:row(symmetric(33.333),symmetric(66.667),symmetric(100)),
  ex:row(symmetric(83.333)),
  exEasy:row(symmetric(100)),
  flickTap:row(symmetric(33.333),symmetric(83.333)),
  flickSlide:row(symmetric(83.333),symmetric(166.67)),
  groundBody:row(interval(-50,0),interval(-100,0),interval(-150,0)),
  airUp:row(interval(0,200),interval(-83.333,283.333),interval(-166.667,366.667)),
  airUpTap:row(interval(0,150),interval(-83.333,233.333),interval(-166.667,316.667)),
  airDown:row(interval(-100,150),interval(-183.333,233.333),interval(-266.667,316.667)),
  airDownTap:row(interval(-100,100),interval(-183.333,183.333),interval(-266.667,266.667)),
  airBody:row(interval(-200,0),interval(-400,0),interval(-600,0)),
  action:row(symmetric(100),symmetric(183.333),symmetric(266.667)),
  crush:row(symmetric(266.667))
});

export const heavenMs=16.667;
export const tailToleranceMs=2;
// The supplied table does not specify a DAMAGE radius. Retain the labeler's
// five samples either side of the target at 120 Hz.
export const mineRadiusMs=5*1000/120;

export function tierFor(ranges,offsetMs){
  for(let i=0;i<ranges.length;i++){
    const [early,late]=ranges[i];
    if(offsetMs>=early&&offsetMs<=late)return i;
  }
  return 3;
}

export function easyDifficulty(diff){
  return /^(0|1|bas|basic|adv|advanced)$/i.test(String(diff));
}

export function tapWindow(ex,easy){
  if(ex)return easy?windows.exEasy:windows.ex;
  return easy?windows.tapEasy:windows.tap;
}

export function timingTier(offsetMs,ex=false,easy=false){
  return tierFor(tapWindow(ex,easy),offsetMs);
}
