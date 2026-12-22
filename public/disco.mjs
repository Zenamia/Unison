// Orthographic mirror ball. The faces move around the vertical axle while
// their reflected image is sampled in the fixed reference frame of the room.
const { sin, cos, PI, max, min, round, exp } = Math;
const tau = PI * 2;
const tilt = .19;
const ct = cos(tilt), st = sin(tilt);
const rgba = (color, a) => 'rgba(' + color + ',' + a + ')';
const rgb = (r,g,b) => 'rgb(' + round(r) + ',' + round(g) + ',' + round(b) + ')';
const stops = (g, colors) => {
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color));
  return g;
};

function canvas(parent, cls) {
  const surface = document.createElement('canvas');
  surface.className = cls;
  parent.append(surface);
  return surface.getContext('2d');
}

function bevel(ctx,x,y,w,h,r) {
  if(ctx.roundRect)ctx.roundRect(x,y,w,h,r);
  else ctx.rect(x,y,w,h);
}

// Polished interlocking links. Kept outside the animation canvas.
function rig(ctx, size) {
  const w = max(10, round(size * .05));
  const h = round(ctx.canvas.clientHeight * w / max(1,ctx.canvas.clientWidth));
  ctx.canvas.width = w;
  ctx.canvas.height = min(4096, max(w, h));
  ctx.translate(w/2, ctx.canvas.height);
  ctx.scale(w,w);
  const paint=stops(ctx.createLinearGradient(-.44,0,.44,0),['#8e5291','#fff2fc','#f8a888','#28173f','#b68be1','#f8dafa','#967fda']);
  const edge=stops(ctx.createLinearGradient(-.14,0,.14,0),['#a567ac','#ffeda0','#4d215b','#c1edff']);
  for(let y=0;y > -ctx.canvas.height/w - 1;y-=1.44){
    ctx.beginPath();
    ctx.ellipse(0,y,.31,.57,0,0,tau);
    ctx.lineWidth=.36;
    ctx.strokeStyle='#150d2f';
    ctx.stroke();
    ctx.lineWidth=.24;
    ctx.strokeStyle=paint;
    ctx.stroke();
    ctx.beginPath();
    bevel(ctx,-.13,y-1.25,.26,1.09,.13);
    ctx.fillStyle=edge;
    ctx.fill();
  }
}

function buildMesh(rows) {
  let seed=14;
  function random(){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    return seed/4294967296;
  }
  const mesh=[];
  for(let row=0;row<rows;row++){
    const step=PI/rows;
    const pitch=(row+.5)*step-PI*.5;
    const radius=cos(pitch), y=sin(pitch);
    const count=max(6,2*round(rows*radius));
    const span=tau/count;
    const top=pitch-step*.487, bottom=pitch+step*.487;
    const edge=span*.486;
    const shift=random()*.3;
    for(let slot=0;slot<count;slot++){
      const angle=(slot+shift)*span;
      mesh.push({
        x:sin(angle), z:cos(angle), y, radius,
        x0:sin(angle-edge), x1:sin(angle+edge),
        z0:cos(angle-edge), z1:cos(angle+edge),
        topY:sin(top), botY:sin(bottom), topR:cos(top), botR:cos(bottom),
        biasX:(random()-.5)*step*.85, biasY:(random()-.5)*step*.85,
        polish:.65+random()*.5, phase:random()*tau
      });
    }
  }
  return mesh;
}

function glow(ctx,x,y,r,color,alpha){
  const light=ctx.createRadialGradient(x,y,0,x,y,r);
  light.addColorStop(0,rgba(color,alpha));
  light.addColorStop(.38,rgba(color,alpha*.4));
  light.addColorStop(1,rgba(color,0));
  ctx.fillStyle=light;
  ctx.fillRect(x-r,y-r,2*r,2*r);
}

// Diffraction spikes. A pair of tapered highlights and bloom are drawn
// only on facets that catch a moving spotlight.
function flare(ctx,x,y,size,color,rotation){
  ctx.save();
  ctx.globalAlpha=min(1,size*8);
  ctx.translate(x,y);
  ctx.rotate(rotation);
  ctx.scale(size,size);
  glow(ctx,0,0,1.4,color,.33);
  glow(ctx,0,0,.44,'255,252,255',.78);
  for(let i=0;i<4;i++){
    const length=i<2?1:.47;
    const width=i<2 ? .058 : .021;
    const ray=ctx.createLinearGradient(0,-length,0,length);
    ray.addColorStop(0,'transparent');
    ray.addColorStop(.3,rgba(color,.75));
    ray.addColorStop(.49,'white');
    ray.addColorStop(.51,'white');
    ray.addColorStop(.7,rgba(color,.75));
    ray.addColorStop(1,'transparent');
    ctx.beginPath();
    ctx.moveTo(0,-length);
    ctx.quadraticCurveTo(.005,0,width,0);
    ctx.quadraticCurveTo(.005,0,0,length);
    ctx.quadraticCurveTo(-.005,0,-width,0);
    ctx.quadraticCurveTo(-.005,0,0,-length);
    ctx.fillStyle=ray;
    ctx.fill();
    ctx.rotate(i===1?PI/4:PI/2);
  }
  ctx.restore();
}

// Soft boxes, dark trusses and LED strips around the stage. Coordinates
// are the reflected view vector, so the light changes twice as fast as
// each individual mirror. Slight variation in the tile normals breaks up
// neighbouring reflections.
function reflection(x,y,z,t){
  const ink=.5+.5*sin(7*x+2*z);
  const band=.5+.5*cos(17*y+sin(x*4)+2*z);
  const sky=.4+.6*max(0,-y);
  let r=13+57*ink*band+23*sky;
  let g=6+25*ink*band+13*sky;
  let b=47+62*ink*band+39*sky;
  const pink=max(0, -.77*x-.48*y+.4*z);
  const aqua=max(0, .96*x+.22*y+.17*z);
  const gold=max(0, .31*x-.9*y+.28*z);
  const foot=max(0, .82*y-.53*z);
  const h=pink**7, a=aqua**7, w=gold**9, f=foot**10;
  r+=323*h+8*a+343*w+160*f;
  g+=8*h+252*a+201*w+34*f;
  b+=94*h+220*a+4*w+101*f;
  const strip=exp(-100*(y+.26*x-.15)**2);
  const bar=exp(-175*(x-.25*y+.38)**2);
  const bank=exp(-150*(y-.8)**2);
  const louver=.6+.4*cos(24*x-2*t);
  r+=strip*145+bar*90+bank*louver*195;
  g+=strip*92+bar*84+bank*louver*165;
  b+=strip*180+bar*182+bank*louver*195;
  const key=max(0,-.51*x-.49*y+.706*z)**28;
  const fill=max(0,.63*x+.48*y+.61*z)**55;
  const lime=max(0,-.9*x+.38*y-.2*z)**35;
  const front=exp(-28*((x-.42*sin(t*1.15))**2+(y+.18*cos(t*1.4))**2))*max(0,z);
  r+=450*key+218*fill+90*lime+154*front;
  g+=350*key+376*fill+320*lime+154*front;
  b+=445*key+428*fill+271*lime+190*front;
  return [r,g,b];
}

function draw(ctx,mesh,t) {
  const scale=ctx.canvas.width/3.6;
  ctx.setTransform(scale,0,0,scale,scale*1.8,scale*1.8);
  ctx.clearRect(-1.8,-1.8,3.6,3.6);
  glow(ctx,-.67,-.45,.99,'255,40,154',.54);
  glow(ctx,.74,.22,1,'32,236,255',.46);
  glow(ctx,.15,-.82,.81,'255,180,74',.36);
  // Collar and centre axle
  ctx.fillStyle=stops(ctx.createLinearGradient(-.14,0,.14,0),['#6e2d9f','#fca667','#fff1fb','#921b55','#29243b','#8bd3ff']);
  ctx.beginPath();
  bevel(ctx,-.087,-1.075,.174,.15,.025);
  bevel(ctx,-.135,-1.04,.27,.12,.02);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0,0,1,0,tau);
  const base=ctx.createRadialGradient(0,0,.63,0,0,1);
  base.addColorStop(0,'#170e2b');
  base.addColorStop(.84,'#2a1951');
  base.addColorStop(1,'#9579ca');
  ctx.fillStyle=base;
  ctx.fill();
  ctx.save();
  ctx.clip();
  const angle=t*tau/14;
  const c=cos(angle),s=sin(angle);
  const sparks=[];
  for(const v of mesh){
    const z0=(v.z*c-v.x*s)*v.radius;
    const z=z0*ct+v.y*st;
    if(z<.006)continue;
    const x=(v.x*c+v.z*s)*v.radius;
    const y=v.y*ct-z0*st;
    const left=v.x0*c+v.z0*s,right=v.x1*c+v.z1*s;
    const near=(v.z0*c-v.x0*s)*st,far=(v.z1*c-v.x1*s)*st;
    const ax=left*v.topR, ay=v.topY*ct-near*v.topR;
    const bx=right*v.topR, by=v.topY*ct-far*v.topR;
    const cx=right*v.botR, cy=v.botY*ct-far*v.botR;
    const dx=left*v.botR, dy=v.botY*ct-near*v.botR;
    const nx=x+v.biasX, ny=y+v.biasY;
    const d=2*z/(nx*nx+ny*ny+z*z);
    const [r,g,b]=reflection(d*nx,d*ny,d*z-1,t);
    const intensity=v.polish*(.83+.17*z);
    const face=ctx.createLinearGradient(ax,ay,cx,cy);
    face.addColorStop(0,rgb(r*intensity*1.15+15,g*intensity*1.15+11,b*intensity*1.15+19));
    face.addColorStop(1,rgb(r*intensity*.78,g*intensity*.77,b*intensity*.81));
    ctx.beginPath();
    ctx.moveTo(ax,ay);
    ctx.lineTo(bx,by);
    ctx.lineTo(cx,cy);
    ctx.lineTo(dx,dy);
    ctx.closePath();
    ctx.fillStyle=face;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(dx,dy);
    ctx.lineTo(ax,ay);
    ctx.lineTo(bx,by);
    ctx.strokeStyle='rgba(255,247,255,.54)';
    ctx.lineWidth=.005;
    ctx.stroke();
    const flareGain=(r+g+b)*intensity;
    if(flareGain>573&&z>.2){
      const pulse=max(0,cos(t*4.3+v.phase))**10;
      const raySize=.27*pulse*min(1.65,(flareGain-573)/367);
      if(raySize>.025)sparks.push([x,y,raySize,x<0?'255,187,232':'166,245,255']);
    }
  }
  const rim=ctx.createRadialGradient(0,0,.75,0,0,1);
  rim.addColorStop(0,'transparent');
  rim.addColorStop(.77,'rgba(239,164,255,.08)');
  rim.addColorStop(.965,'rgba(232,226,255,.53)');
  rim.addColorStop(1,'rgba(255,248,255,.94)');
  ctx.fillStyle=rim;
  ctx.fillRect(-1,-1,2,2);
  ctx.restore();
  ctx.globalCompositeOperation='lighter';
  glow(ctx,-.31,-.28,.52,'255,154,200',.35);
  glow(ctx,.36,.3,.48,'108,233,255',.33);
  for(const [x,y,r,color] of sparks)flare(ctx,x,y,r,color,.13+.35*sin(t*.7));
  const edge=-.66+.22*sin(t*.83);
  flare(ctx,cos(edge)*.976,sin(edge)*.976,.36+.11*sin(t*3.7),'255,211,146',.09+.2*cos(t*.7));
  flare(ctx,-cos(edge*.81)*.977,-sin(edge*.81)*.977,.26+.1*cos(t*3.3),'220,203,255',.24);
  ctx.globalCompositeOperation='source-over';
}

export function mountDisco(container){
  if(!container)return;
  const root=document.createElement('div');
  root.className='mirror-orbit';
  root.setAttribute('aria-hidden','true');
  container.append(root);
  const chain=canvas(root,'mirror-chain'), sphere=canvas(root,'mirror-ball');
  if(!chain||!sphere){root.remove();return;}
  const quiet=matchMedia('(prefers-reduced-motion: reduce)');
  const player=document.getElementById('player');
  let mesh, frame=0, last=-Infinity, visible=true, seconds=0;
  function animate(now){
    frame=0;
    if(!root.isConnected||!visible||document.hidden||!mesh||player?.matches('[open].is-projected'))return;
    if(now-last>=1000/30-1){
      seconds+=min(.08,(now-last)/1000);
      draw(sphere,mesh,seconds);
      last=now;
    }
    if(!quiet.matches)frame=requestAnimationFrame(animate);
  }
  function restart(){
    cancelAnimationFrame(frame);
    last=-Infinity;
    frame=requestAnimationFrame(animate);
  }
  let chainHeight=0;
  function fit(){
    const size=root.clientWidth;
    if(!size){cancelAnimationFrame(frame);mesh=null;return;}
    const width=min(810,round(size*1.8*max(1.5,devicePixelRatio)));
    if(mesh&&sphere.canvas.width===width&&chainHeight===chain.canvas.clientHeight)return;
    chainHeight=chain.canvas.clientHeight;
    sphere.canvas.width=sphere.canvas.height=width;
    mesh=buildMesh(size>245?22:size>140?19:16);
    rig(chain,width/1.8);
    restart();
  }
  // Measure the actual header and voting dialog only on layout changes.
  // A long team name can make the dialog taller, even on the same device.
  const bounds=selector=>document.querySelector(selector)?.getBoundingClientRect();
  let ballot=null;
  function place(){
    const slot=container.getBoundingClientRect();
    const logo=bounds('.unisson-logo'), mix=bounds('.stage-audio'), actions=bounds('.top-actions');
    let left=max(logo?.right||0,mix?.right||0)+12;
    let right=(actions?.width?actions.left:innerWidth)-12;
    let diameter=slot.width, top=slot.top;
    if(actions&&logo&&actions.top>=logo.bottom&&actions.width>innerWidth*.75){
      // Narrow host toolbar. The audio control is on the right of the
      // logo and the remaining controls are underneath the mirror.
      left=logo.right+8;
      right=(mix?.left??innerWidth)-8;
      diameter=min(diameter,actions.top-top-10);
    }
    const robot=ballot?.querySelector('.robot-pop')?.getBoundingClientRect();
    if(robot?.width){
      // Keep the sphere centred above the headphones. On very short
      // displays use the wider free strip beside them instead.
      const compact=robot.top<54;
      if(!compact||(robot.top>=32&&max(robot.left-left,right-robot.right)<50)){
        diameter=min(diameter,robot.top-(compact?10:18));
        top=min(top,robot.top-diameter-(compact?6:11));
      }else{
        diameter=min(diameter,52);
        if(robot.left-left>=right-robot.right)right=robot.left-14;
        else left=robot.right+14;
      }
    }
    diameter=min(diameter,right-left);
    if(diameter<22)diameter=0;
    const x=max(left,min(right-diameter,slot.left+(slot.width-diameter)/2));
    root.style.width=diameter+'px';
    root.style.left=(x-slot.left)+'px';
    root.style.top=(top-slot.top)+'px';
    fit();
  }
  const resize=new ResizeObserver(place);
  resize.observe(container);
  for(const node of document.querySelectorAll('#scenery,.topbar,.top-actions,#stage-mix'))resize.observe(node);
  function detectBallot(){
    const next=document.querySelector('.rate-dialog[open]');
    if(next===ballot)return;
    if(ballot)resize.unobserve(ballot);
    ballot=next;
    if(ballot)resize.observe(ballot);
    place();
  }
  const scenes=new MutationObserver(detectBallot);
  const content=document.getElementById('content');
  if(content)scenes.observe(content,{childList:true});
  const observer=new IntersectionObserver(([entry])=>{
    visible=entry.isIntersecting;
    restart();
  });
  // IntersectionObserver alone cannot detect a full-screen dialog covering
  // the scene. Suspend the mirror renderer until the stage is visible again.
  const projection=new MutationObserver(restart);
  if(player)projection.observe(player,{attributes:true,attributeFilter:['open']});
  observer.observe(root);
  quiet.addEventListener('change',restart);
  document.addEventListener('visibilitychange',restart);
  detectBallot();
  place();
  return ()=>{
    cancelAnimationFrame(frame);
    resize.disconnect();
    scenes.disconnect();
    observer.disconnect();
    projection.disconnect();
    quiet.removeEventListener('change',restart);
    document.removeEventListener('visibilitychange',restart);
    root.remove();
  };
}
