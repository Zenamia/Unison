import {reactions as reactionLabels} from "./encore.mjs";
// One analyser feeds both the VU strip and the membranes. No beat timer.
const $=id=>document.getElementById(id);
const player=$("player"), video=$("projection-video");
const title=$("player-title"), captions=$("projection-lyrics");
const rows=["previous","current","next"].map(id=>$("lyric-"+id));
const reduced=matchMedia("(prefers-reduced-motion: reduce)");
const clips=["neon-bounce","sparkling-wave","equalizer","floating-notes","disco"];
let previousClip, cues=[], currentIndex, started;
let stageOn=false, measuring=0;

function estimatedCues(lines,duration){
  // Legacy audio has no aligned words. Weight each line by its syllable proxy,
  // preserving the intro and fade, and make seek work in either direction.
  const lyrics=lines.filter(line=>typeof line==="string"&&line.trim());
  const weights=lyrics.map(line=>Math.sqrt(Math.max(8,line.trim().length)));
  const seconds=(duration-3)/(weights.reduce((sum,n)=>sum+n,0)||1);
  let cursor=2;
  return lyrics.map((text,i)=>{
    const start=cursor;
    cursor+=weights[i]*seconds;
    return {text,start,end:cursor};
  });
}

function fitText(){
  measuring=0;
  if(!stageOn||!player.open)return;
  const nodes=[title,...rows].filter(node=>node.textContent);
  for(const node of nodes)node.style.fontSize="";
  // Separate layout reads and writes. This runs when a line or viewport
  // changes, not while the sound-reactive layers are animating.
  for(let pass=0;pass<4;pass++){
    const scale=[];
    for(const node of nodes){
      const space=node.parentElement.clientHeight;
      const used=node.offsetHeight;
      if(space&&used>space+1){
        const px=parseFloat(getComputedStyle(node).fontSize);
        scale.push([node,px*Math.min(.94,Math.pow(space/used,.62))]);
      }
    }
    if(!scale.length)return;
    for(const [node,size] of scale)node.style.fontSize=size+"px";
  }
}
function queueMeasure(){
  if(stageOn&&!measuring)measuring=requestAnimationFrame(fitText);
}
new ResizeObserver(queueMeasure).observe(player.querySelector(".concert-content"));
document.fonts.addEventListener("loadingdone",queueMeasure);

export function startProjection(performance,duration=60,reactions={}){
  clearAudience();
  // Reopening a song must not celebrate reactions from its previous play.
  previousVotes={...reactions};
  stageOn=true;
  prepareWoofers();
  const options=clips.filter(clip=>clip!==previousClip);
  previousClip=options[Math.floor(Math.random()*options.length)];
  if(!reduced.matches&&!navigator.connection?.saveData){
    video.src="/loops/"+previousClip+".mp4";
  }
  cues=(performance?.cues??[]).filter(cue=>cue?.text&&Number.isFinite(cue.start)&&cue.start<duration);
  if(!cues.length)cues=estimatedCues(performance?.lines??[],Math.min(performance?.vocalSeconds??duration,duration));
  captions.hidden=!cues.length;
  currentIndex=started=undefined;
  updateProjection(0);
  queueMeasure();
}
export function updateProjection(t){
  if(!stageOn||!cues.length)return;
  let index=currentIndex??0;
  while(index<cues.length-1&&t>=cues[index+1].start)index++;
  while(index>0&&t<cues[index].start)index--;
  const vocal=t>=cues[index].start&&t<cues[index].end+.32;
  if(currentIndex===index&&vocal===started)return;
  const animate=currentIndex!==undefined&&currentIndex!==index;
  started=vocal;
  currentIndex=index;
  captions.classList.toggle("in-voice",vocal);
  for(const [offset,node] of rows.entries()){
    const line=cues[index+offset-1]?.text??"";
    if(node.textContent!==line)node.textContent=line;
  }
  if(animate&&!reduced.matches){
    captions.animate([{translate:"0 9px",opacity:.64},{translate:"0 0",opacity:1}],{duration:220,easing:"cubic-bezier(.2,.7,.3,1)"});
  }
  queueMeasure();
}

// Exact cone centres and radii in the 1672 × 941 stage artwork. Only the
// flexible part of each woofer moves, not the frame, band or typography.
const cabinets=[];
function prepareWoofers(){
  if(cabinets.length)return;
  const sides=[player.querySelector(".wing-left"),player.querySelector(".wing-right")];
  for(const [cx,cy,rx,ry] of [[156,646,86,94],[148,469,52,58],[145,356,29,32]]){
    const cones=sides.map((side,index)=>{
      const cone=document.createElement("i");
      const x=(index===0?cx:1672-cx)-rx;
      const y=cy-ry;
      Object.assign(cone.style,{
        left:x/1672*100+"%",top:y/941*100+"%",
        width:2*rx/1672*100+"%",height:2*ry/941*100+"%",
        backgroundSize:1672/(2*rx)*100+"% "+941/(2*ry)*100+"%",
        backgroundPosition:x/(1672-2*rx)*100+"% "+y/(941-2*ry)*100+"%"
      });
      side.append(cone);
      return cone;
    });
    cabinets.push({cones,level:0,mean:0,last:null});
  }
}
const bands=[[40,155,.122],[155,540,.09],[1700,5100,.064]];
export function pumpBass(bins,hertz){
  if(!stageOn||reduced.matches)return;
  for(let i=0;i<cabinets.length;i++){
    const [low,high,amplitude]=bands[i];
    const item=cabinets[i];
    const first=Math.max(1,Math.round(low/hertz));
    const last=Math.min(bins.length,Math.ceil(high/hertz));
    let energy=0;
    for(let b=first;b<last;b++)energy+=bins[b]*bins[b];
    const peak=Math.sqrt(energy/Math.max(1,last-first))/255;
    // A running floor emphasises attacks in both loud and quiet mixes.
    item.mean+=.07*(peak-item.mean);
    const kick=Math.min(1,peak*.27+Math.max(0,peak-item.mean)*3.4);
    item.level=Math.max(kick,item.level*.68);
    const level=Math.round(item.level*40)/40;
    if(level===item.last)continue;
    item.last=level;
    for(const cone of item.cones){
      cone.style.transform="scale("+(1+level*amplitude)+")";
      cone.style.setProperty("--kick",level);
    }
  }
}
function quiet(){
  for(const item of cabinets){
    item.mean=item.level=0;
    item.last=null;
    for(const cone of item.cones){
      cone.style.transform="";
      cone.style.removeProperty("--kick");
    }
  }
}

// One short impact per poll. Each distinct reaction gets its own visible
// counter, even when thirty tablets send several kinds of applause together.
const lights=$("crowd-lights");
const stage=player.querySelector(".concert-stage");
const content=player.querySelector(".concert-content");
const rally=document.createElement("div");
rally.className="crowd-rally";
rally.setAttribute("aria-live","polite");
player.append(rally);
const labels=Object.fromEntries(reactionLabels);
const badges=new Map();
function cheer(key,count){
  const previous=badges.get(key);
  if(previous){
    clearTimeout(previous.timer);
    previous.badge.remove();
  }
  const badge=document.createElement("div");
  badge.className="crowd-pop";
  badge.dataset.value=key;
  const label=document.createElement("span");
  const name=document.createElement("span");
  name.textContent=labels[key];
  const tally=document.createElement("strong");
  tally.textContent="×"+count;
  label.append(name,tally);
  badge.append(label);
  rally.append(badge);
  const timer=setTimeout(()=>{
    badge.remove();
    badges.delete(key);
  },2400);
  badges.set(key,{badge,timer});
}
const gestures={
  fire:[{translate:"0 17%"},{translate:"0 0",offset:.5},{translate:"0 -16%"}],
  dance:[{translate:"-14% 0"},{translate:"10% 0"},{translate:"-3% 0"}],
  laugh:[{rotate:"-7deg"},{rotate:"6deg"},{rotate:"0deg"}],
  clap:[{scale:1.19},{scale:1},{scale:1.13}],
  love:[{scale:1.09},{scale:.94},{scale:1.05},{scale:.96},{scale:1}]
};
const palettes=Object.keys(gestures);
let previousVotes={},impact=[];
function stopImpact(){
  for(const animation of impact)animation.cancel();
  impact=[];
}
reduced.addEventListener("change",stopImpact);
function clearAudience(){
  stopImpact();
  delete lights.dataset.effect;
  for(const {timer} of badges.values())clearTimeout(timer);
  badges.clear();
  rally.replaceChildren();
  previousVotes={};
}
export function pulseAudience(reactions){
  if(!stageOn)return;
  let strongest=0,total=0,kind;
  for(const key of palettes){
    const count=(reactions?.[key]||0)-(previousVotes[key]||0);
    if(count<=0)continue;
    previousVotes[key]=reactions[key];
    cheer(key,reactions[key]);
    if(count>strongest){kind=key;strongest=count;}
    total+=count;
  }
  if(!kind||reduced.matches)return;
  stopImpact();
  lights.dataset.effect=kind;
  const brightness=Math.min(.92,.56+.06*total);
  // The scenery takes most of the kick. Keep the transport stationary and
  // move the lyrics only a few pixels, without forcing any new text layout.
  impact=[
    stage.animate([
      {transform:"none"},{transform:"scale(1.035) translate(-.58%,.75%)"},
      {transform:"scale(1.026) translate(.48%,-.6%)"},{transform:"scale(1.018) translate(-.31%,.42%)"},
      {transform:"scale(1.012) translate(.16%,-.21%)"},{transform:"none"}
    ],{duration:330,easing:"ease-out"}),
    content.animate([{translate:"0"},{translate:"-.3% .85%"},{translate:".25% -.65%"},
      {translate:"-.12% .32%"},{translate:"0"}],{duration:260,easing:"ease-out"}),
    lights.animate(gestures[kind],{duration:1230,easing:"ease-in-out"}),
    lights.animate([{opacity:0},{opacity:brightness,offset:.18},{opacity:0}],{duration:1230,easing:"ease-out"})
  ];
}
export function playProjection(){
  if(video.hasAttribute("src"))video.play().catch(()=>{});
}
export function pauseProjection(){
  video.pause();
  quiet();
}
export function endProjection(){
  stageOn=false;
  pauseProjection();
  clearAudience();
  if(video.hasAttribute("src")){
    video.removeAttribute("src");
    video.load();
  }
  cues=[];
  title.style.fontSize="";
  for(const node of rows)node.textContent="";
}
