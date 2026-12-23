const reduced=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;

// Each transition follows the action: advance a question, report a result,
// introduce an artist. Polling and editing must never replay an entrance.
export function enterScene(node,phase){
  if(!node||reduced())return;
  const slide=(element,from,delay=0,duration=420)=>{
    element?.animate([{opacity:0,transform:from},{opacity:1,transform:"none"}],
      {duration,delay,fill:"backwards",easing:"cubic-bezier(.19,.78,.2,1)"});
  };
  if(phase==="arrive")return slide(node,"translateY(16px)");
  if(phase==="rating"){
    slide(node,"translateY(28px)",0,370);
    node.querySelectorAll(".score-button").forEach((pad,index)=>slide(pad,"translateY(10px)",135+index*21,215));
    return;
  }
  if(node.classList.contains("writing")){
    slide(node.querySelector(".studio-act"),"translateY(12px)",110,380);
    slide(node.querySelector(".studio-rules"),"translateY(10px)",165,360);
    slide(node.querySelector(".song-ticket"),"translateX(22px)",75,385);
    return;
  }
  if(phase==="question"){
    slide(node,"translateX(21px)",0,265);
    node.querySelectorAll(".choice,.phrase-ideas button,.chart-row").forEach((c,i)=>slide(c,"translateY(12px)",95+i*25,245));
    return;
  }
  if(phase==="reveal"||phase==="awards")return; // The outcome itself supplies the reveal.
  if(phase==="spotlight")return slide(node.firstElementChild,"translateX(-28px)");
  if(node.matches(".opening,.gate")){
    const copy=node.lastElementChild;
    for(const [i,child] of [...copy.children].entries())slide(child,"translateY(16px)",80+i*85);
    return;
  }
  if(node.matches(".stage-board")){
    slide(node.querySelector(".stage-heading>div"),"translateY(-16px)");
    const cards=node.querySelectorAll(".stage-team-card,.stage-empty");
    cards.forEach((card,index)=>slide(card,"translateY(18px)",95+Math.min(index,10)*35));
    slide(node.querySelector(".stage-dock"),"translateY(20px)",220+Math.min(cards.length*26,300));
    return;
  }
  if(phase==="ranking"){
    node.querySelectorAll(".score-card").forEach((card,index,all)=>slide(card,"translateX(-20px)",Math.min(all.length-index-1,7)*66));
    return;
  }
  if(!["rated","between"].includes(phase))slide(node,phase==="release"?"translateX(23px)":"translateY(15px)",0,345);
}
export function spinWheel({wheel,pointer,items,index,elapsed,onSector,onTick,onFinish}){
  const segment=360/Math.max(1,items);
  const total=3760;
  const stop=2160+360-(index+.5)*segment;
  const start=performance.now()-Math.max(0,elapsed);
  let last,click;
  let soundAt=-Infinity;
  function frame(now){
    if(!wheel.isConnected)return;
    const fraction=items===1||reduced()?1:Math.min(1,Math.max(0,(now-start)/total));
    const position=stop*(1-Math.pow(1-fraction,3.35));
    wheel.style.transform="rotate("+position+"deg)";
    const tick=Math.floor(position/segment);
    // The marker is fixed at twelve o’clock. Derive its sector from the
    // same angle we paint instead of observing CSS changes every frame.
    const sector=fraction===1?index:Math.floor((360-position%360)/segment)%items;
    onSector(sector);
    if(last!==undefined&&tick!==last&&now-soundAt>72&&fraction<.99){
      soundAt=now;
      click?.cancel();
      click=pointer.animate([{transform:"rotate(0)"},{transform:"rotate(-18deg)"},{transform:"rotate(0)"}],{duration:130});
      onTick();
    }
    last=tick;
    if(fraction<1)requestAnimationFrame(frame);
    else onFinish();
  }
  requestAnimationFrame(frame);
}

export function revealChoice(chart,result,winner){
  if(reduced()||!chart.children.length){
    result.hidden=false;
    return;
  }
  const children=[...chart.children];
  if(!chart.classList.contains("bubbles")){
    result.hidden=false;
    chart.querySelector(".winner")?.animate([
      {transform:"scale(.98)",filter:"brightness(1)"},
      {transform:"scale(1.025)",filter:"brightness(1.3)"},
      {transform:"scale(1)",filter:"brightness(1)"}],{duration:690,easing:"ease-out"});
    return;
  }
  let tick=0;
  const speeds=[60,70,80,95,112,150,215,285];
  function cycle(){
    if(!chart.isConnected)return;
    children.forEach(node=>node.classList.remove("drawing","winner"));
    if(tick===speeds.length){
      children.find(node=>node.textContent===winner)?.classList.add("winner");
      chart.dataset.draw="settled";
      result.hidden=false;
      return;
    }
    children[tick%children.length].classList.add("drawing");
    setTimeout(cycle,speeds[tick++]);
  }
  chart.dataset.draw="running";
  cycle();
}
