import patterns from './patterns.js';
import scenes from './scenes.js';

export function newArtworkSeed() {
  const id = crypto.randomUUID();
  return parseInt(id.slice(0, 2), 16) < 192 ? 'ink/' + id : id;
}

const cache = new WeakMap();

export function variation(seed) {
  let state = 2166136261;
  for (const c of String(seed)) state = Math.imul(state ^ c.charCodeAt(0), 16777619);
  if (String(seed).startsWith('ink/')) {
    const names = Object.keys(scenes);
    return { name: names[(state >>> 0) % names.length], center: (state & 256) === 0, rotated: false };
  }
  const option = (state >>> 0) % 20;
  return { name: Object.keys(patterns)[Math.floor(option / 4)],
    center: (option & 2) === 0, rotated: (option & 1) !== 0 };
}

export function composition(seed) {
  const { name, center, rotated } = variation(seed);
  const runs = [];
  const distance = ([x,y]) => center ? Math.hypot((x-.5)*1.6,y-.5) : Math.min(x,1-x,y,1-y);
  function add(points, accent) {
    if (points.length < 2) return;
    let start=0;
    for (let i=1;i<points.length;i++) if(distance(points[i])<distance(points[start])) start=i;
    const priority=distance(points[start]);
    if (Math.hypot(points[0][0]-points.at(-1)[0],points[0][1]-points.at(-1)[1]) < .002) {
      runs.push({points:points.slice(start,-1).concat(points.slice(0,start+1)),accent,priority});
      return;
    }
    if (start < points.length*.12 || start > points.length*.88) {
      runs.push({points:start>points.length/2 ? points.reverse() : points,accent,priority});
      return;
    }
    if(start>0) runs.push({points:points.slice(0,start+1).reverse(),accent,priority});
    if(start<points.length-1) runs.push({points:points.slice(start),accent,priority});
  }
  if (scenes[name]) {
    for (const [accent, points] of scenes[name]) {
      const first = distance(points[0]), last = distance(points.at(-1));
      runs.push({points: first <= last ? points : [...points].reverse(), accent, priority: Math.min(first,last)});
    }
  }
  for (const [accent, points] of patterns[name] || []) {
    let run=[];
    for (const [x,y] of points) {
      if(x<0 || x>1 || y<0 || y>1) { add(run,accent); run=[]; }
      else run.push(rotated?[1-x,1-y]:[x,y]);
    }
    add(run,accent);
  }
  runs.sort((a,b)=>a.priority-b.priority);
  let total=0;
  const phase = [...String(seed)].reduce((sum,c)=> (Math.imul(sum,31)+c.charCodeAt(0))>>>0,7);
  const paths=runs.map(({points,accent},index)=>({accent,pressure:index*2.39996+(phase%4096)/651.9,points:points.map(([x,y],i)=>{
    if(i) total+=Math.hypot((x-points[i-1][0])*1.6,y-points[i-1][1]);
    return {x,y,at:total};
  })}));
  return {paths,total, figurative: Boolean(scenes[name])};
}

function inkRibbon(points, width, height, limit, accent, pressure, strength) {
  const left=[], right=[];
  for (let i=0;i<points.length;i++) {
    let {x,y,at}=points[i];
    const previous=points[Math.max(0,i-1)];
    const next=points[Math.min(points.length-1,i+1)];
    if(at>limit) {
      const t=(limit-previous.at)/(at-previous.at);
      x=previous.x+(x-previous.x)*t;
      y=previous.y+(y-previous.y)*t;
      at=limit;
    }
    const dx=(next.x-previous.x)*width, dy=(next.y-previous.y)*height;
    const length=Math.hypot(dx,dy)||1;
    const direction=Math.abs((dx-dy)/length/Math.SQRT2);
    const wave=.5+.32*Math.sin(at*40+pressure)+.18*Math.sin(at*76+pressure*1.7);
    const radius=(.25+.47*direction+.64*wave)*(accent?1.24:1)*(1+strength*.23);
    const nx=-dy/length*radius, ny=dx/length*radius;
    left.push([x*width+nx,y*height+ny]);
    right.push([x*width-nx,y*height-ny]);
    if(at>=limit) break;
  }
  const outline=new Path2D();
  outline.moveTo(...left[0]);
  for(let i=1;i<left.length;i++) outline.lineTo(...left[i]);
  for(let i=right.length-1;i>=0;i--) outline.lineTo(...right[i]);
  outline.closePath();
  return outline;
}

export function draw(canvas, seed, progress, dark, emphasis = progress === 1 ? 1 : 0) {
  const width = Math.max(1,Math.round(canvas.clientWidth || canvas.width));
  const height = Math.max(1,Math.round(canvas.clientHeight || canvas.height));
  const p = Math.round(Math.max(0,Math.min(1,progress))*180000)/180000;
  const e = Math.round(Math.max(0,Math.min(1,emphasis))*100)/100;
  let current = cache.get(canvas);
  if (!current || current.seed!==seed) {
    current = { seed, ...composition(seed), outlines: [] };
    cache.set(canvas,current);
  }
  const geometryKey = [width,height,dark].join(':');
  const key = [geometryKey,p,e].join(':');
  if (current.key===key) return;
  current.key=key;
  if (canvas.width!==width) canvas.width=width;
  if (canvas.height!==height) canvas.height=height;
  const limit = p*current.total;
  const penWidth = current.figurative ? Math.min(width,height*1100/620) : width;
  const penHeight = current.figurative ? penWidth*620/1100 : height;
  const color = dark ? '#b8c4a1' : '#385141';
  if(current.geometryKey!==geometryKey || limit<current.limit) {
    current.geometryKey=geometryKey;
    current.layer=document.createElement('canvas');
    current.layer.width=width;
    current.layer.height=height;
    current.ink=current.layer.getContext('2d');
    current.ink.translate((width-penWidth)/2,(height-penHeight)/2);
    current.ink.fillStyle=color;
    current.finished=0;
  }
  current.limit=limit;
  const ribbon=(stroke,end)=>inkRibbon(stroke.points,penWidth,penHeight,end,stroke.accent,stroke.pressure,0);
  while(current.finished<current.paths.length && current.paths[current.finished].points.at(-1).at<=limit) {
    current.ink.fill(ribbon(current.paths[current.finished++],Infinity));
  }
  const context=canvas.getContext('2d');
  context.clearRect(0,0,width,height);
  context.save();
  context.globalAlpha=.58+.34*e*e*(3-2*e);
  context.drawImage(current.layer,0,0);
  const active=current.paths[current.finished];
  if(active && active.points[0].at<limit) {
    context.translate((width-penWidth)/2,(height-penHeight)/2);
    context.fillStyle=color;
    context.fill(ribbon(active,limit));
  }
  context.restore();
}
