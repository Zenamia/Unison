const clips=["neon-bounce","sparkling-wave","equalizer","floating-notes","disco"];
const $=id=>document.getElementById(id);
const video=$("projection-video");
const captions=$("projection-lyrics");
const current=$("lyric-current");
const next=$("lyric-next");
const sheet=$("lyric-sheet");
let previousClip;
let cues=[];
let previousText;

export function startProjection(performance){
  const options=clips.filter(clip=>clip!==previousClip);
  previousClip=options[Math.floor(Math.random()*options.length)];
  if(!matchMedia("(prefers-reduced-motion: reduce)").matches){
    video.src="/loops/"+previousClip+".mp4";
  }
  cues=performance?.cues??[];
  previousText=undefined;
  sheet.replaceChildren();
  if(!cues.length){
    for(const line of performance?.lines??[]){
      const text=document.createElement("p");
      text.dir="auto";
      text.textContent=line;
      sheet.append(text);
    }
    sheet.scrollTop=0;
  }
  sheet.hidden=Boolean(cues.length)||!sheet.childElementCount;
  captions.hidden=!cues.length;
  updateProjection(0);
}
export function updateProjection(t){
  if(!cues.length)return;
  const i=cues.findIndex(cue=>t>=cue.start&&t<cue.end+.20);
  const line=cues[i]?.text??"";
  if(line!==previousText){
    previousText=line;
    current.textContent=line;
    if(line&&!matchMedia("(prefers-reduced-motion: reduce)").matches){
      current.animate([{transform:"translateY(8px)",opacity:.15},{transform:"translateY(0)",opacity:1}],{duration:250,easing:"ease-out"});
    }
  }
  const upcoming=i>=0?cues[i+1]:cues.find(cue=>cue.start>t);
  const following=upcoming&&upcoming.start-t<6?upcoming.text:"";
  if(next.textContent!==following)next.textContent=following;
}
export function playProjection(){
  if(video.hasAttribute("src"))video.play().catch(()=>{});
}
export function pauseProjection(){video.pause();}
export function endProjection(){
  video.pause();
  video.removeAttribute("src");
  video.load();
  cues=[];
}
