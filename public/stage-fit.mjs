// Only the host display uses fitted scenes. The tablets keep normal document flow.
export function mountStage(content) {
  const player=document.getElementById("player");
  const track=document.getElementById("show-audio");
  const sheet=document.getElementById("lyric-sheet");
  const pages=new Map();
  const mobile=matchMedia("(max-width: 699px) and (orientation: portrait)");
  const compact=matchMedia("(max-height: 520px)");
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  let section,menu;

  // Size from the actual stage left after the top and bottom bars. The fallback
  // scale is independent of animated transforms, and never enlarges artwork.
  function fit() {
    for(const [box,scene] of [[content,section],[player,player.querySelector(".player-body")]]) {
      if(!scene?.offsetHeight || !box.clientHeight)continue;
      const ratio=Math.min(1,box.clientHeight/scene.offsetHeight,box.clientWidth/scene.offsetWidth);
      const scale=ratio<1?String(ratio):"";
      if(scene.style.scale!==scale)scene.style.scale=scale;
    }
    if(menu?.open){
      const ratio=Math.min(1,document.documentElement.clientHeight*.95/menu.offsetHeight);
      menu.style.scale=ratio<1?String(ratio):"";
    }else if(menu)menu.style.scale="";
  }
  const sizeObserver=new ResizeObserver(fit);
  sizeObserver.observe(content);
  sizeObserver.observe(player);
  sizeObserver.observe(player.querySelector(".player-body"));

  // Paginate by whole cards, never by a pixel offset. Keeping each item in
  // the DOM preserves vote animation targets, focus order and team identity.
  function paginate(list, key, title, limit, preferred) {
    if(!list)return;
    const cards=Array.from(list.children);
    const total=Math.ceil(cards.length/limit);
    const previous=pages.get(key);
    const position=previous?Math.floor(previous.page*previous.limit/limit):0;
    const page=Math.max(0,Math.min(total-1,preferred??position));
    const same=previous?.list===list;
    if(same&&previous.count===cards.length&&previous.limit===limit&&previous.page===page)return;
    const nav=same?previous.nav:document.createElement("nav");
    pages.set(key,{list,nav,page,limit,count:cards.length});
    for(const [index,card] of cards.entries())card.hidden=Math.floor(index/limit)!==page;
    if(total<=1){nav.remove();return}
    if(!nav.isConnected){
      nav.className="stage-pages";
      nav.setAttribute("aria-label",title);
      nav.innerHTML='<button type="button" aria-label="Page précédente">‹</button><span aria-live="polite"></span><button type="button" aria-label="Page suivante">›</button>';
      list.after(nav);
      nav.addEventListener("click",event=>{
        const arrow=event.target.closest("button");
        if(!arrow)return;
        const state=pages.get(key);
        const delta=arrow===nav.firstElementChild?-1:1;
        paginate(list,key,title,state.limit,state.page+delta);
        pages.get(key).manual=true;
        if(!reduced.matches)list.animate([{opacity:.55,translate:(delta*12)+"px 0"},{opacity:1,translate:"0"}],{duration:190,easing:"ease-out"});
      });
    }
    nav.children[1].textContent=(page+1)+" / "+total;
    nav.firstElementChild.disabled=page===0;
    nav.lastElementChild.disabled=page===total-1;
  }
  function cards(){
    const narrow=mobile.matches;
    const short=compact.matches;
    const visible=content.querySelector(".playlist");
    if(visible&&document.body.dataset.phase!=="rating")
      paginate(visible,"songs","Chansons",narrow?4:short?6:8);
    paginate(content.querySelector(".rank-list"),"ranks","Classement",narrow?5:short?6:8);
    paginate(content.querySelector(".stage-teams"),"teams","Équipes",narrow?8:short?12:30);
    paginate(content.querySelector(".stage-directory"),"controls","Gestion des équipes",short?3:6);
  }
  function messages(list,newest,winner) {
    const current=pages.get("messages");
    if(current?.manual&&!newest)winner=null;
    const count=mobile.matches||compact.matches?4:8;
    const match=winner?Array.from(list.children).findIndex(n=>n.textContent===winner):-1;
    if(match>=0)list.children[match].classList.add("winner");
    const preferred=match>=0?Math.floor(match/count):newest?Math.floor((list.children.length-1)/count):undefined;
    paginate(list,"messages","Phrases du public",count,preferred);
    if(current?.manual&&!newest)pages.get("messages").manual=true;
  }
  function refresh(changed) {
    if(section)sizeObserver.unobserve(section);
    section=content.querySelector("section");
    if(section)sizeObserver.observe(section);
    if(menu)sizeObserver.unobserve(menu);
    menu=content.querySelector(".screen-controls");
    if(menu)sizeObserver.observe(menu);
    if(changed){
      pages.get("lines")?.nav.remove();
      pages.clear();
    }
    cards();
    fit();
  }
  // Old songs without synchronized lyrics have a readable, manually
  // navigable lyric booklet. Advance it with playback until the host browses.
  function lyrics(reset=false) {
    if(sheet.hidden||!sheet.children.length){
      pages.get("lines")?.nav.remove();
      pages.delete("lines");
      return;
    }
    const limit=compact.matches?2:4;
    const count=Math.ceil(sheet.children.length/limit);
    const manual=!reset&&pages.get("lines")?.manual;
    paginate(sheet,"lines","Paroles",limit,manual?undefined:Math.floor(count*track.currentTime/(Number(document.getElementById("seek").max)||60)));
    if(manual)pages.get("lines").manual=true;
  }
  new MutationObserver(()=>lyrics(true)).observe(sheet,{childList:true,attributes:true,attributeFilter:["hidden"]});
  track.addEventListener("timeupdate",()=>{if(!sheet.hidden)lyrics()});
  window.addEventListener("resize",()=>{
    cards();
    const list=content.querySelector(".bubbles");
    if(list)messages(list,false,list.querySelector(".winner")?.textContent);
    lyrics();
  });
  document.addEventListener("keydown",event=>{
    if(event.key!=="Escape"||document.querySelector("dialog[open]"))return;
    const menu=content.querySelector(".screen-controls[open]");
    if(menu){menu.open=false;menu.querySelector("summary").focus({preventScroll:true})}
  });
  document.addEventListener("pointerdown",event=>{
    const menu=content.querySelector(".screen-controls[open]");
    if(menu&&!menu.contains(event.target))menu.open=false;
  });
  return {refresh,messages};
}
