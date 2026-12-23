import {preloadPrizeAudio,playPrizeAudio,stopPrizeAudio} from "./prize-audio.mjs";
import {standby,djLine,launchScreen,soundShow,mission,livePad,scoreMood,ceremony} from "./encore.mjs";
import {avatarPicker,avatarPortrait} from "./avatars.mjs";
import {setupAmbience} from "./ambience.mjs";
import {showTeamPoster,hideTeamPoster} from "./poster.mjs";
import { languages, suspenseMs, minTeams, maxTeams, maxMembers, launchStatus, phraseIdeas, scoreHigh, scoreLow, questions, styles } from "./live-data.mjs";

import {pumpBass,pulseAudience,startProjection,updateProjection,playProjection,pauseProjection,endProjection} from "./projection.mjs";

import {setupReset} from "./reset.mjs";
import {mountDisco} from "./disco.mjs";
import {mountStage} from "./stage-fit.mjs";
import {refreshSprites} from "./dj.mjs";
import {enterScene,revealChoice,spinWheel} from "./show-motion.mjs";

const SHOW_SECONDS=60;
const $ = id => document.getElementById(id);
const view = {"/live":"home","/ecran":"screen","/regie":"control","/jouer":"team"}[location.pathname] || "home";
const hostView = view==="screen" || view==="control";
const storage = window.localStorage;
const fragment = new URLSearchParams(location.hash.slice(1)).get("code");
if (fragment && hostView) {
  storage.setItem("imys-live-host",fragment);
  history.replaceState(null,"",location.pathname+location.search);
}
let roomCode=hostView?(storage.getItem("imys-live-host")||""):"";
let teamToken=view==="team"?(storage.getItem("imys-live-team")||""):"";
let state;
let skew=0;
let renderKey="";
let sceneKey="";
let phaseDissolve;
let pendingScore=null;
let polling;
let waiting=false;
let alertTimeout;
let clockKey="";
let activeTrack;
let audioContext;
let spectrum;
let musicNodes;
let visualizerFrame, lastDraw=0;
let previews=[];
let suppressAutoTarget;
const soundButton=$("sound");
let effects=view==="screen"&&storage.getItem("unisson-fx")!=="off";
const soundClips={};
const el=$("content");
const stage=view==="screen"?mountStage(el):null;
const player=$("player");
const syncReset=setupReset({hostView,player,act,notify});
const audio=$("show-audio");
audio.volume=Number($("volume").value);

const safe = value => String(value??"").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[ch]);
const button = (label,action,{kind="primary",team="",value="",disabled=false}={}) =>
  '<button class="'+kind+'" type="button" data-action="'+action+'" data-team="'+safe(team)+'" data-value="'+safe(value)+'" '+(disabled?"disabled":"")+'>'+safe(label)+'</button>';
const findTeam = id => state.teams.find(team=>team.id===id);
const teamActive = () => state.teams.filter(team=>!team.released);
const attendance=()=>launchStatus(state.teams,state.settings.expectedTeams);
function waitingTeams(){
  // The wheel and its pointer must keep the same order for the whole spin.
  if(state.phase==="spotlight"&&state.round.pool)return state.round.pool.map(findTeam).filter(Boolean);
  return teamActive().filter(t=>!t.assigned&&(state.phase==="spotlight"||t.online));
}
const statusOf = team => team.queued?"Demande enregistrée":({waiting:"En attente",assigned:"Contraintes tirées",writing:"Écriture",draft:"Paroles à valider",generating:"En génération",done:"Morceau prêt",error:"À vérifier"})[team.work] || "En attente";
const shortTime = n => {const t = Math.floor(n||0);return Math.floor(t/60)+":"+String(t%60).padStart(2,"0");};
function setText(node,value){
  if(node.textContent!==value)node.textContent=value;
}
const chip = (value,extra="") => '<span class="chip '+extra+'" dir="auto">'+safe(value)+'</span>';

function notify(message){
  $("alert").textContent=message;
  $("alert").hidden=false;
  clearTimeout(alertTimeout);
  alertTimeout=setTimeout(()=>$("alert").hidden=true,5000);
}
function readyNode(){
  return '<span class="timer" data-timer>'+state.settings.seconds+' s</span>';
}
function timerBar(){
  return '<div class="timer-track" aria-hidden="true"><div class="timer-progress"></div></div>';
}
function clock(){
  if(state.phase!=="question"||document.hidden)return;
  for(const timer of document.querySelectorAll("[data-timer]")){
    const duration=state.settings.seconds*1000;
    const remaining=Math.max(0,(state.deadline||0)-Date.now()-skew);
    const seconds=Math.ceil(remaining/1000);
    setText(timer,seconds+" s");
    timer.classList.toggle("urgent",seconds<=5);
    const key=state.phase+"/"+(state.round?.index??state.target)+"/"+seconds;
    if(effects&&seconds>0&&seconds<=3&&clockKey!==key)playEffect("tick");
    clockKey=key;
    const fill=document.querySelector(".timer-progress");
    if(fill)fill.style.width=Math.min(100,remaining/duration*100)+"%";
  }
}
function display(title,description,actions="",label=""){
  return '<section class="surface wait">'+(label?'<p class="eyebrow">'+safe(label)+'</p>':"")+'<h1>'+safe(title)+'</h1><p class="lede">'+safe(description)+'</p>'+(actions?'<div class="buttons">'+actions+'</div>':"")+'</section>';
}
const optionArt = {disco:14,rap:0,opera:2,chaabi:11,rock:1,pop:13,fr:0,ar:0};
const artwork = (index, classes="") => '<span class="avatar-art '+classes+'" data-art="'+(index??0)+'" aria-hidden="true"></span>';
const robot = (pose="idle", classes="") =>
  '<span class="robot-character '+classes+'" aria-hidden="true"><span class="robot-sprite" data-pose="'+pose+'"></span></span>';
const levels = {waiting:8,assigned:22,writing:42,draft:62,generating:81,done:100,error:24};

function stageHeader(title,description,pose="idle"){
  return '<div class="stage-heading dj-headline"><div><h1>'+safe(title)+'</h1><p>'+safe(description)+'</p></div>'+robot(pose,pose==="dance"?"headline-dj dj-desk":"headline-dj")+'</div>';
}
function leadPlayer(){
  const surface=el.querySelector("section.surface");
  if(!surface||surface.querySelector(".robot-character,.guest-dj")||surface.classList.contains("song-ready")||
     (view==="screen"&&surface.querySelector(".roulette")))return;
  const pose=({lobby:"appear",question:"idle",reveal:"cheer",studio:"idle",show:"dance",ranking:"cheer"})[state.phase]??"idle";
  const wrapper=document.createElement("div");
  wrapper.className="scene-dj";
  wrapper.setAttribute("aria-hidden","true");
  wrapper.innerHTML=robot(pose,["show","studio"].includes(state.phase)?"dj-desk":"");
  surface.prepend(wrapper);
  surface.classList.add("with-scene-dj");
}
function teamCards(teams, registration=false){
  if(!teams.length)return '<p class="stage-empty">Scannez le QR code pour inscrire votre équipe.</p>';
  return '<div class="stage-teams" data-count="'+teams.length+'">'+teams.map(team=>{
    const status=registration?(!team.online?"Hors ligne":team.ready?"Prête à jouer":"En préparation"):statusOf(team);
    const level=registration?(!team.online?0:team.ready?100:22):(levels[team.work]??8);
    return '<article class="stage-team-card'+(registration&&!team.online?' offline':'')+'" data-id="'+safe(team.id)+'"><header>'+avatarPortrait(team.avatar)+'<strong>'+safe(team.name)+'</strong></header><progress value="'+level+'" max="100" aria-label="'+safe(status)+'"></progress><small>'+safe(status)+'</small></article>';
  }).join("")+'</div>';
}

function listTeam(team,extra=""){
  return '<div class="tile '+(!team.online?"offline ":"")+(team.released?"released":"")+'">'+avatarPortrait(team.avatar)+'<div><strong>'+safe(team.name)+'</strong><small>'+safe(team.members)+" "+(team.members===1?"personne":"personnes")+" · "+safe(team.released?"Libérée":(!team.online?"Hors ligne · ":"")+(extra||statusOf(team)))+'</small></div></div>';
}
function choicesFor(team){
  const ids=team?.choices;
  if(!ids)return "";
  return '<div class="chips">'+chip(styles.find(s=>s.id===ids.style)?.label||ids.style,"assigned")+chip(languages.find(s=>s.id===ids.language)?.label||ids.language,"assigned")+chip(ids.phrase,"assigned")+'</div>';
}
function hostGate(){
  const regie=view==="control";
  return '<section class="gate stage-grid"><div class="home-art fabrique-host">'+robot("idle",regie?"dj-desk":"")+'</div><div class="surface access"><p class="eyebrow">'+(regie?"Régie":"Grand écran")+'</p><h1>Accès animateur</h1><form id="host-form" class="stack"><label>Code privé<input type="password" name="code" placeholder="••••••" autocomplete="off" required maxlength="96"></label><div class="buttons"><button class="primary" type="submit">'+(regie?"Accéder à la régie":"Entrer en scène")+'</button></div></form></div></section>';
}
function intro(open){
  const links=open ? button("Ouvrir les inscriptions","open") : '<a class="primary" href="/jouer">Rejoindre le jeu</a><a class="secondary" href="/ecran">Grand écran</a><a class="secondary" href="/regie">Régie</a>';
  return '<section class="opening stage-grid"><div class="home-art fabrique-host">'+robot("idle")+'</div><div class="pitch"><p class="eyebrow">Unisson</p><h1>La Fabrique<br><em>à tubes</em></h1><p class="lede">Le public choisit le style. Votre équipe écrit la chanson. La salle élit son tube.</p><div class="buttons">'+links+'</div></div></section>';
}
function home(){return intro(false);}
function attendanceText({connected,expected}){
  const count=connected+" équipe"+(connected<=1?" connectée":"s connectées");
  return expected?count+" sur "+expected+" attendues":count;
}
function lobby(){
  const teams=teamActive();
  const stats=attendance();
  const disabled=stats.connected<minTeams;
  const summary=attendanceText(stats)+(disabled?" · Minimum 2":"");
  const actions=button("Lancer la roulette","draw",{disabled})+
    button("Tirage automatique","auto",{kind:"secondary",disabled});
  return '<section class="stage-board lobby-board">'+stageHeader("À vous de jouer !",summary,"appear")+teamCards(teams,true)+'<div class="stage-dock"><div class="join-sign"><img src="/live-qr.png?origin='+encodeURIComponent(location.origin)+'" width="120" height="120" alt="QR code pour rejoindre sur une tablette"><div class="link-box"><output dir="ltr">'+safe(location.origin+"/jouer")+'</output>'+button("Copier le lien tablettes","copy",{kind:"secondary"})+'</div></div><div class="buttons">'+actions+'</div></div></section>';
}
const wheelNumber=index=>String(index+1).padStart(2,"0");
function wheel(pool, active, portraits){
  const repeated=new Set();
  const seen=new Set();
  for(const {avatar} of pool){
    if(seen.has(avatar))repeated.add(avatar);
    seen.add(avatar);
  }
  const labels=pool.map((item,index)=>{
    const angle=(index+.5)*360/pool.length;
    const number=wheelNumber(index);
    const badge=repeated.has(item.avatar)?'<b class="wheel-badge">'+number+'</b>':"";
    const tag=portraits?avatarPortrait(item.avatar)+badge:number;
    return '<div class="wheel-segment" data-angle="'+angle+'"><span class="wheel-face" aria-label="'+safe(item.name)+'">'+tag+'</span></div>';
  }).join("");
  return '<div class="roulette" id="roulette" data-draw="'+(active?"true":"false")+'"><div class="wheel" id="wheel">'+labels+'</div><div class="wheel-pointer" id="wheel-pointer"></div><div class="wheel-center"><img src="/art/fabrique-logo.webp" alt="Unisson"></div></div>';
}
function drawBoard(team){
  const pool=waitingTeams();
  // Count only the teams that the server can still draw. A release or a
  // completed round can change both the roster layout and the dial style.
  const count=pool.length;
  if(!team&&attendance().connected<minTeams)return display("En attente de connexion","Il faut au moins deux équipes connectées pour relancer la roulette. La partie reprendra ici.");
  if(!count){
    const offline=teamActive().some(t=>!t.assigned);
    return display(offline?"Les dernières équipes sont hors ligne":"Tout le monde est passé",
      offline?"Attendez leur retour ou attribuez-leur les contraintes automatiquement.":"Toutes les équipes ont leur style, leur phrase et leur langue.",
      button("Passer au studio","auto"));
  }
  const portraits=count<=12;
  const columns=count<=4?1:count<=18?2:3;
  const roster=pool.map((item,i)=>'<li class="wheel-entry"><strong>'+wheelNumber(i)+'</strong>'+avatarPortrait(item.avatar)+'<bdi class="'+(item.name.length>15?'long-name':'')+'" title="'+safe(item.name)+'">'+safe(item.name)+'</bdi></li>').join("");
  const actions=team?button("Ouvrir la première question","next"):button(count===1?"Passer à cette équipe":"Tirer une équipe","draw");
  const mode=(portraits?" portrait-draw":"")+(count>30?" extended":"");
  return '<section class="wheel-layout stage-grid numbered-draw'+mode+'" data-columns="'+columns+'"><div class="surface wheel-console">'+
    '<header class="wheel-header"><div><p class="eyebrow" id="draw-status">Roulette · '+pool.length+' équipe'+(pool.length===1?"":"s")+'</p>'+
    '<h1 aria-live="polite"><span id="draw-copy">'+(count===1?"Dernière équipe":"À qui le micro&nbsp;?")+'</span><bdi id="wheel-name" class="'+(team?.name.length>21?"long-name":"")+'" hidden>'+safe(team?.name)+'</bdi></h1></div>'+
    robot("idle","wheel-dj")+'</header>'+
    '<ol aria-label="Équipes en lice" class="wheel-roster">'+roster+'</ol>'+
    (team?'<div class="wheel-track" aria-hidden="true"><strong></strong><bdi></bdi></div>':"")+
    '<div class="buttons" id="draw-controls" '+(team?"hidden":"")+'>'+actions+button("Tirage automatique","auto",{kind:"secondary"})+'</div>'+
    '</div>'+wheel(pool,Boolean(team),portraits)+'</section>';
}
function initializeWheel(){
  const screen=$("roulette");
  if(!screen)return;
  const wheel=$("wheel");
  const pool=waitingTeams();
  const board=screen.parentElement;
  const numbered=!board.classList.contains("portrait-draw");
  board.style.setProperty("--roster-rows",Math.ceil(pool.length/Number(board.dataset.columns)));
  const colors=numbered?["#b21c65","#492399","#006a71","#932066","#263e95","#5a239f"]:["#ce226c","#5630bb","#057c82","#bb4a10","#2552ab","#aa2089","#006a54"];
  const segment=360/Math.max(1,pool.length);
  wheel.style.setProperty("--slices",String(pool.length));
  wheel.style.background=pool.length
    ? "conic-gradient("+pool.map((team,i)=>colors[i%colors.length]+" "+i*segment+"deg "+((i+1)*segment-Math.min(1.15,segment*.12))+"deg,#1d1034 0 "+(i+1)*segment+"deg").join(",")+")"
    : "conic-gradient(#553074,#a92b85,#237971,#553074)";
  for(const label of wheel.children){
    label.style.rotate=label.dataset.angle+"deg";
    label.firstElementChild.style.rotate=-Number(label.dataset.angle)+"deg";
  }
  if(screen.dataset.draw!=="true")return;
  const drawId=state.round.team;
  const index=pool.findIndex(team=>team.id===drawId);
  if(index<0)return;
  const roster=board.querySelector(".wheel-roster");
  const track=el.querySelector(".wheel-track");
  const hub=screen.querySelector(".wheel-center");
  const faces=Array.from(roster.querySelectorAll(".team-portrait"));
  const portrait=faces[0].cloneNode(false);
  hub.replaceChildren(portrait);
  let highlighted;
  function lightTeam(i){
    if(i===highlighted)return;
    if(highlighted!==undefined)roster.children[highlighted].classList.remove("lit");
    const row=roster.children[i];
    row.classList.add("lit");
    Object.assign(portrait.dataset,faces[i].dataset);
    track.firstElementChild.textContent=wheelNumber(i);
    track.lastElementChild.textContent=pool[i].name;
    highlighted=i;
  }
  spinWheel({
    wheel,pointer:$("wheel-pointer"),items:pool.length,index,
    elapsed:Date.now()+skew-state.changed,
    onSector:lightTeam,
    onTick:()=>playEffect("tick"),
    onFinish:()=>{
      if(state.phase!=="spotlight"||state.round.team!==drawId)return;
      screen.dataset.draw="finished";
      $("wheel-name").hidden=false;
      $("draw-status").textContent="Au micro · Équipe "+wheelNumber(index);
      $("draw-copy").hidden=true;
      track.hidden=true;
      wheel.children[index].classList.add("chosen");
      if(pool.length>maxTeams)roster.scrollTop=roster.children[index].offsetTop-roster.clientHeight/2;
      $("draw-controls").hidden=false;
      screen.classList.add("landed");
      // Settle portraits upright regardless of where the pointer stopped.
      const rest=(index+.5)*segment;
      for(const face of screen.querySelectorAll(".wheel-face")){
        face.style.transform="rotate("+(rest>180?rest-360:rest)+"deg)";
      }
      playEffect("reveal");
    }
  });
}
function stageQuestion(){
  const round=state.round;
  const target=findTeam(round.team);
  const label="Question "+(round.index+1)+" sur "+questions.length+" · "+target.name;
  const revealing=state.phase==="reveal";
  return '<section class="surface on-air-question"><p class="eyebrow">'+safe(label)+'</p><div class="question-head"><h1>'+safe(round.title)+'</h1>'+(!revealing?readyNode():djLine(round))+'</div>'+
    (!revealing?timerBar():"")+
    (!revealing&&round.key==="phrase"?'<p class="phrase-guide">Sur vos tablettes, choisissez ou écrivez une phrase. Une réponse sera tirée au sort.</p>':"")+
    '<div id="visual-votes" class="'+(round.options?"chart":"bubbles")+'"></div><div id="winning-choice" hidden></div>'+
    '<div class="buttons">'+(revealing?button(round.index===questions.length-1?"Valider et continuer":"Question suivante","next",{disabled:!round.options}):'<p class="muted" id="vote-progress"></p><button class="primary" data-action="closeQuestion" id="all-in" hidden>Révéler le résultat</button>')+'</div></section>';
}
function syncPhrases(chart,messages){
  // One bubble per phrase. Duplicate submissions still count in the server draw.
  const counts=new Map();
  for(const {value} of messages)counts.set(value,(counts.get(value)||0)+1);
  const current=new Map();
  for(const bubble of [...chart.children]){
    if(counts.has(bubble.textContent))current.set(bubble.textContent,bubble);
    else bubble.remove();
  }
  let added=false;
  for(const [value,total] of counts){
    let bubble=current.get(value);
    if(!bubble){
      bubble=document.createElement("span");
      bubble.dir="auto";
      bubble.className="bubble";
      bubble.textContent=value;
      chart.append(bubble);
      added=true;
    }
    if(bubble.dataset.count!==String(total))bubble.dataset.count=total;
  }
  stage?.messages(chart,added&&state.phase==="question",$("winning-choice").hidden?null:state.round.winner);
}
function updateVisualVotes(){
  const chart=$("visual-votes");
  const round=state.round;
  if(!chart || !round)return;
  if(round.options){
    if(!chart.firstChild)chart.innerHTML=round.options.map(option=>'<div class="chart-row" data-option="'+option.id+'"><span class="chart-label">'+artwork(optionArt[option.id])+safe(option.label)+'</span><div class="bar-track"><div class="bar"></div></div><strong></strong></div>').join("");
    for(const row of chart.children){
      const option=round.options.find(item=>item.id===row.dataset.option);
      row.classList.toggle("winner",option.id===round.winner);
      const count=row.lastElementChild;
      const width=(round.total?option.total/round.total*100:0)+"%";
      const bar=row.querySelector(".bar");
      if(bar.style.width!==width)requestAnimationFrame(()=>{bar.style.width=width;});
      if(count.textContent!==String(option.total)){
        const bumped=Boolean(count.textContent)&&!matchMedia("(prefers-reduced-motion: reduce)").matches;
        count.textContent=option.total;
        if(bumped)count.animate([{scale:".85"},{scale:"1.24"},{scale:"1"}],{duration:310});
      }
    }
  }else{
    syncPhrases(chart,round.messages);
  }
  const result=$("winning-choice");
  if(round.winner && !result.firstChild){
    const winner=round.options?.find(option=>option.id===round.winner)?.label??round.winner;
    result.innerHTML='<p class="reveal" role="status" dir="auto">'+safe(winner)+'</p>';
    revealChoice(chart,result,winner);
    const next=el.querySelector('[data-action="next"]');
    if(next?.disabled){
      // The bubble draw finishes asynchronously unless reduced motion is on.
      const finish=()=>{
        next.disabled=false;
        stage?.messages(chart,false,winner);
      };
      if(!result.hidden)finish();
      else{
        const done=new MutationObserver(()=>{
          done.disconnect();
          finish();
        });
        done.observe(result,{attributes:true,attributeFilter:["hidden"]});
      }
    }
  }
  const progress=$("vote-progress");
  if(progress){
    const voters=teamActive().filter(team=>team.id!==round.team).length;
    $("all-in").hidden=round.total<voters||voters===0;
    setText(progress,round.total+" réponse"+(round.total===1?"":"s")+" sur "+voters+" équipe"+(voters===1?"":"s"));
  }
}
function distinctions(id){
  const prizes=(state.distinctions??[]).flatMap(p=>{
    const i=p.ids.indexOf(id);
    if(i<0)return [];
    return [p.label+(p.key==="clap"&&p.credits[i]?" × "+p.credits[i]:"")];
  });
  return prizes.length?'<span class="rank-honours">'+safe(prizes.join(" · "))+'</span>':"";
}
function ranking(){
  const rows=state.ranking||[];
  const scores=[...new Set(rows.map(t=>t.average))];
  return '<section class="surface podium"><p class="eyebrow">Palmarès</p><h1>Le vote de la salle</h1><div class="rank-list">'+(rows.length?rows.map((row,i)=>'<article class="score-card"><strong>'+(row.average===null?"—":scores.indexOf(row.average)+1)+'</strong><div><strong class="rank-team">'+avatarPortrait(row.avatar)+safe(row.name)+'</strong><p class="muted">'+row.count+' vote'+(row.count===1?"":"s")+distinctions(row.id)+'</p></div><strong class="rank-value">'+(row.average===null?"—":row.average+" / 10")+'</strong></article>').join(""):"<p>Aucun morceau classé.</p>")+'</div>'+(hostView?'<div class="buttons">'+button("Revenir à la playlist","reopenShow",{kind:"secondary"})+'</div>':"")+'</section>';
}
function show(){
  const songs=teamActive().filter(team=>team.tracks);
  const target=findTeam(state.target);
  const row=state.ranking?.find(t=>t.id===state.target);
  const status=state.phase==="rating"?-1:state.phase==="rated"?1:0;
  return '<section class="surface listening"><p class="eyebrow">Place aux chansons</p><div class="question-head"><h1>'+(status===-1?"À vous de voter":status===1?"Vote terminé":"La playlist du live")+'</h1>'+'</div>'+(target?'<p class="lede">'+safe(target.name)+'</p>':"")+
    (status===-1?'<div class="rating-meter"><strong id="rating-tally">'+(row?.count||0)+'</strong><span>votes sur '+Math.max(0,teamActive().length-1)+'</span>'+robot("dance","robot-tally")+'</div>':"")+
    '<div class="playlist buttons">'+songs.map(team=>'<button class="tile '+(team.id===state.target?"active":"")+'" data-action="play" data-team="'+team.id+'" '+(status===-1?"disabled":"")+'>'+avatarPortrait(team.avatar)+ '<div><strong>'+safe(team.name)+'</strong><small>'+safe(team.title||"Écouter")+(team.heard?" · déjà lancée":"")+'</small></div></button>').join("")+'</div>'+
    '<div class="buttons">'+(status===-1?button("Clore le vote","closeVote",{kind:"secondary"}):button("Ouvrir le vote","vote",{disabled:!target||state.ratingTargetDone||status===1})+button("Unisson Music Awards","awards",{kind:"secondary"}))+'</div></section>';
}
function screen(){
  switch(state.phase){
    case "closed":return launchScreen(button);
    case "soundcheck":return soundShow(true,button);
    case "awards":return ceremony(state,true,button,prizePending);
    case "lobby":return lobby();
    case "spotlight":return drawBoard(findTeam(state.round.team));
    case "question":case "reveal":return stageQuestion();
    case "between":return drawBoard();
    case "studio":return '<section class="stage-board">'+stageHeader("En studio",teamActive().filter(team=>team.tracks).length+' / '+teamActive().length+' chansons prêtes',"dance")+teamCards(teamActive())+'<div class="stage-dock studio-dock"><div class="buttons">'+button("Ouvrir la playlist","show",{disabled:!teamActive().some(team=>team.tracks)})+'</div></div></section>';
    case "show":case "rating":case "rated":return show();
    case "ranking":return ranking();
    default:return display("Salle en attente","L’animateur lancera la prochaine étape sur cet écran.");
  }
}
function registration(){
  if (state.phase!=="lobby")return display(state.phase==="closed"?"La salle va ouvrir.":"Les inscriptions sont terminées.","Garde cette page ouverte. Les équipes inscrites retrouvent le jeu depuis leur tablette.");
  return '<section class="surface wait compact signup"><p class="eyebrow">Inscriptions</p><h1>Votre groupe</h1><form id="join-form" class="stack"><label>Nom de l’équipe<input dir="auto" name="name" required maxlength="36" placeholder="Les micros ouverts"></label><label>Nombre de participants<input type="number" name="members" min="1" max="'+maxMembers+'" value="4" required inputmode="numeric"></label>'+avatarPicker()+'<div class="buttons"><button class="primary" type="submit">On est prêts</button></div></form></section>';
}
let ideasFor="";
let ideas=[];
function phraseForm(me,round){
  const key=[state.id,me.id,round.team].join("/");
  if(key!==ideasFor){
    ideas=phraseIdeas();
    ideasFor=key;
  }
  return '<form id="phrase-form" class="stack">'+
    '<p class="phrase-guide" id="phrase-guide">Touchez une idée ou écrivez la vôtre.</p>'+
    '<div class="phrase-ideas" role="group" aria-labelledby="phrase-guide">'+ideas.map(idea=>
      '<button type="button" class="secondary" dir="auto" data-action="suggest" aria-pressed="false">'+safe(idea)+'</button>'
    ).join("")+'</div>'+
    '<label>Votre phrase<input dir="auto" name="phrase" required maxlength="72" autocomplete="off" placeholder="Un mot ou une phrase"></label>'+
    '<div class="buttons"><button class="primary" type="submit" disabled>Envoyer</button></div></form>';
}
function syncPhraseField(input){
  const value=input.value.trim();
  for(const idea of input.form.querySelectorAll('[data-action="suggest"]')){
    const selected=idea.textContent===value;
    if(idea.getAttribute("aria-pressed")===String(selected))continue;
    idea.setAttribute("aria-pressed",String(selected));
    idea.classList.toggle("primary",selected);
    idea.classList.toggle("secondary",!selected);
  }
  const submit=input.form.querySelector('[type="submit"]');
  const empty=value.length===0;
  if(submit.disabled!==empty)submit.disabled=empty;
}
function voteQuestion(me){
  const round=state.round;
  const target=findTeam(round.team);
  if(target.id===me.id&&state.phase==="question")return mission(me,round,readyNode());
  if(state.phase==="reveal"){
    const choice=round.options?.find(option=>option.id===round.winner)?.label??round.winner;
    return '<section class="surface wait compact"><p class="eyebrow">'+safe("Question "+(round.index+1)+" sur "+questions.length)+'</p><h1>'+safe(target.name)+'</h1><p class="reveal">'+safe(choice)+'</p><p class="lede">Le grand écran lance la suite.</p></section>';
  }
  const votes = round.mine
    ? '<p class="reveal">Vote reçu</p>'+(round.key==="phrase"?'<p class="lede" dir="auto">'+safe(round.mine)+'</p>':"")
    : round.options
    ? '<div class="option-grid">'+round.options.map(option=>'<button type="button" class="choice" data-action="answer" data-value="'+option.id+'">'+artwork(optionArt[option.id])+safe(option.label)+'</button>').join("")+'</div>'
    : phraseForm(me,round);
  return '<section class="surface wait compact on-air-question"><p class="eyebrow">'+safe("Pour "+target.name+" · "+(round.index+1)+"/"+questions.length)+'</p><div class="question-head"><h1>'+safe(round.title)+'</h1>'+readyNode()+'</div>'+timerBar()+
    votes+'</section>';
}
// Keep the team's original brief and the validated lyrics separate. Switching
// editors never unmounts a field and the screen title has no click target.
function studioBill(me){
  const {style,language,phrase}=me.choices;
  const values=[styles.find(s=>s.id===style)?.label||style,languages.find(s=>s.id===language)?.label||language];
  return '<header class="studio-bill"><div class="studio-record">'+robot("idle","dj-desk")+'</div>'+
    '<div class="studio-act"><p class="eyebrow">En studio avec</p><h1 dir="auto">'+safe(me.name)+'</h1></div>'+
    '<div class="studio-rules"><div class="studio-credits">'+values.map(v=>'<span>'+safe(v)+'</span>').join("")+'</div>'+
    '<p class="studio-quote"><span>Phrase imposée</span><q dir="auto">'+safe(phrase)+'</q></p></div></header>';
}
function studioBrief(me){
  const brief=me.brief||{};
  const lyrics=brief.mode==="lyrics";
  const genres=styles.filter(s=>s.id!==me.choices.style).map(s=>'<option value="'+s.id+'" '+(s.id===brief.fusion?'selected':'')+'>'+safe(s.label)+'</option>').join("");
  return '<form id="write-form" class="stack" '+(me.draft?"hidden":"")+'>'+
    '<div class="ticket-title"><p class="eyebrow">Les paroles</p><h2 tabindex="-1">Écrivez votre tube</h2>'+
    '<p class="studio-hint">Quelques mots suffisent. Vous pouvez aussi laisser Unisson s’inspirer de votre équipe.</p></div>'+
    '<fieldset class="studio-mode"><legend>Point de départ</legend>'+
    '<label><input type="radio" name="mode" value="keywords" '+(!lyrics?'checked':'')+'><span>Nos idées</span></label>'+
    '<label><input type="radio" name="mode" value="lyrics" '+(lyrics?'checked':'')+'><span>Nos paroles</span></label></fieldset>'+
    '<label class="studio-copy"><span class="idea-prompt">Une anecdote, des mots-clés…</span>'+
    '<span class="song-prompt">Vos paroles, même incomplètes</span>'+
    '<textarea name="text" rows="4" dir="auto" maxlength="900" placeholder="Vendredi, on a retrouvé le badge de Samir dans la boîte à gâteaux…">'+safe(brief.text)+'</textarea></label>'+
    '<label class="studio-extra">Mélanger avec un autre style <small>(facultatif)</small><select name="fusion"><option value="">Garder le style du public</option>'+genres+'</select></label>'+
    '<div class="ticket-foot"><button class="primary" type="submit">Préparer les paroles</button>'+
    (me.draft?'<button type="button" class="studio-return" data-action="show-draft">Retour aux paroles</button>':'')+'</div></form>';
}
function studio(me){
  if(me.work==="generating"||me.work==="writing"){
    const writing=me.work==="writing";
    return '<section class="surface wait compact studio-busy">'+robot("dance","dj-desk")+
      '<p class="eyebrow">'+safe(me.name)+'</p><h1>'+(writing?"On écrit le refrain…":"En cabine !")+'</h1>'+
      '<p class="lede" role="status">'+safe(me.progress||(writing?"Préparation des paroles…":"Composition en cours…"))+'</p>'+
      '<div class="tape" aria-hidden="true">'+Array.from({length:9},()=>"<i></i>").join("")+'</div></section>';
  }
  if(me.work==="done"){
    const song=me.versions.find(v=>v.index===me.selected)??me.versions[0];
    return '<section class="surface wait compact song-ready"><div class="release-header">'+
      '<div class="release-cover"><img src="/art/dj-7.png" width="200" height="200" alt=""></div>'+
      '<div class="release-title"><p class="eyebrow">En scène · '+safe(me.name)+'</p><h1 dir="auto">'+safe(me.title||"Votre chanson")+'</h1>'+choicesFor(me)+'</div></div>'+
      '<p class="lede">Votre tube est prêt !</p><div class="buttons">'+(song?button("Écouter · "+shortTime(Math.min(SHOW_SECONDS,song.duration)),"preview",{value:song.index}):"")+
      (!me.heard?button("Retoucher nos paroles","revise",{kind:"secondary"}):"")+'</div></section>';
  }
  if(me.musicHold)return display("La régie vérifie votre titre","Vos paroles sont enregistrées. Vous n’avez rien à relancer.");
  const oldError=me.error?.includes("rédaction est indisponible");
  const warning=me.error?'<div class="studio-notice" role="alert">'+safe(oldError&&me.brief?.text?
    "La dernière tentative a échoué. Vos idées sont ici, vous pouvez relancer la rédaction.":me.error)+'</div>':"";
  const draft=me.draft;
  const split=draft?.split??Math.ceil((draft?.verse.length??0)/2);
  const edit=draft?'<form class="stack" id="generate-form">'+
    '<div class="ticket-title"><p class="eyebrow">Avant la mise en musique</p><h2 tabindex="-1">Validez les paroles</h2>'+
    '<p class="studio-hint">Unisson complète vos paroles à partir de vos idées et garde la phrase imposée dans le refrain.</p></div>'+
    '<label>Titre<input dir="auto" name="title" maxlength="75" value="'+safe(draft.title)+'"></label>'+
    '<label>Couplet 1<textarea dir="auto" name="verse" rows="4">'+safe(draft.verse.slice(0,split).join("\n"))+'</textarea></label>'+
    '<label>Refrain<textarea dir="auto" name="chorus" rows="3">'+safe(draft.chorus.join("\n"))+'</textarea></label>'+
    '<label>Couplet 2<textarea dir="auto" name="verse2" rows="4">'+safe(draft.verse.slice(split).join("\n"))+'</textarea></label>'+
    '<div class="ticket-foot"><button class="primary" type="submit">Valider et générer la chanson</button>'+
    '<button type="button" class="studio-return" data-action="show-brief">Revoir nos idées</button></div></form>':"";
  const restore=me.revising?'<div class="buttons">'+button("Garder notre chanson","restore",{kind:"secondary"})+'</div>':"";
  return '<section class="surface writing">'+studioBill(me)+'<div class="song-ticket">'+warning+edit+studioBrief(me)+restore+'</div></section>';
}
function syncBrief(){
  const form=$("write-form");
  if(!form)return;
  const field=form.elements.text;
  const lyrics=form.elements.mode.value==="lyrics";
  field.placeholder=lyrics?"[Couplet 1]\nVos premières lignes…\n[Refrain]\n"+state.me.choices.phrase:"Vendredi, on a retrouvé le badge de Samir dans la boîte à gâteaux…";
}
function switchEditor(review){
  const edit=$("generate-form"),brief=$("write-form");
  if(!edit||!brief)return;
  edit.hidden=!review;
  brief.hidden=review;
  const active=review?edit:brief;
  active.querySelector("h2").focus({preventScroll:true});
  enterScene(active,"edit");
  if(active.getBoundingClientRect().top<0)active.scrollIntoView({block:"start"});
}
function rating(me){
  const target=findTeam(state.target);
  if(me.id===target?.id)return display("C’est votre chanson.", "Les autres équipes donnent leur note. Place au suspense.", "", "Vote du public");
  const received=me.myScore!==undefined&&me.myScore!==null;
  return '<dialog class="rate-dialog" aria-labelledby="score-title" data-received="'+received+'">'+robot(received?"cheer":"appear","robot-pop")+
    '<div class="rate-panel"><p class="eyebrow">'+safe("Vote pour "+(target?.name??"la chanson"))+'</p><h1 id="score-title">Votre note&nbsp;?</h1>'+
    '<div class="score-mood" aria-live="polite">'+(received?scoreMood(me.myScore):"")+'</div>'+
    (received?'<p class="confirmed-score" role="status">'+safe(me.myScore)+'<small> / 10</small></p><p>Votre note est enregistrée.</p>':
    '<div class="score-grid">'+Array.from({length:11},(_,value)=>'<button type="button" class="score-button" data-action="choose-score" data-value="'+value+'" aria-label="'+value+' sur 10" aria-pressed="false">'+value+'</button>').join("")+'</div><div class="score-labels"><span>0 · '+scoreLow+'</span><span>10 · '+scoreHigh+'</span></div><div class="buttons">'+button("Valider ma note","submit-score",{disabled:true})+'</div>')+
    '</div></dialog>';
}
function participant(){
  const me=state.me;
  if(state.phase==="closed")return standby();
  if(state.phase==="soundcheck")return soundShow(false,button);
  if(!me)return registration();
  if(me.released)return display("Équipe libérée","L’animateur peut réintégrer cette tablette. Garde cette page ouverte.",button("Quitter cette équipe","leave",{kind:"secondary"}));
  if(state.phase==="lobby")return display(me.name,me.members+" participant"+(me.members===1?"":"s")+". Attendez le tirage sur le grand écran.",button(me.ready?"Passer en préparation":"On est prêts","ready",{kind:"secondary",value:!me.ready}),me.ready?"Équipe prête":"En préparation");
  if(state.phase==="question"||state.phase==="reveal")return voteQuestion(me);
  if(state.phase==="studio")return studio(me);
  if(state.phase==="rating")return rating(me);
  if(state.phase==="awards")return ceremony(state,false,button,prizePending);
  if(state.phase==="ranking")return ranking();
  if(state.phase==="show"||state.phase==="rated"){
    const target=findTeam(state.target);
    const listening=state.phase==="show"&&target;
    if(me.work!=="done"&&me.choices)return studio(me)+(listening?livePad(state,me,target):"");
    if(listening)return livePad(state,me,target);
    return display(target?.name||"Les chansons arrivent",state.phase==="rated"?"Le vote est clos. Attendez la chanson suivante.":"Écoutez sur le grand écran. Le vote apparaîtra ici quand l’animateur l’ouvrira.","","Écoute du live");
  }
  return display("Regardez le grand écran",state.phase==="spotlight"?"La roulette désigne la prochaine équipe.":"La prochaine équipe va être tirée.","",me.name);
}

function regulation(){
  const teams=state.teams;
  const stats=attendance();
  const statuses={soundcheck:"Sound Check",awards:"Music Awards",closed:"Fermée",lobby:"Inscriptions",between:"Entre deux équipes",spotlight:"Roulette",question:"Question ouverte",reveal:"Choix révélé",studio:"Studio",show:"Playlist",rating:"Vote final ouvert",rated:"Vote final clos",ranking:"Palmarès"};
  const live=teams.filter(t=>!t.released);
  const pending=live.filter(t=>t.queued).length;
  const running=live.filter(t=>t.work==="generating"&&!t.queued).length;
  const ready=live.filter(t=>t.tracks).length;
  const oldCreditFailure=live.some(t=>state.teamErrors?.[t.id]?.includes("pas assez de crédits"));
  const creditNotice=state.musicPaused?
    '<section class="production-alert" role="alert"><div><h2>Production musicale en pause</h2>'+
    '<p>Crédits Kie insuffisants. Rechargez le compte avant de reprendre. Les demandes restent dans la file, dans le même ordre.</p></div>'+
    button("Reprendre la file","resumeMusic")+'</section>':
    oldCreditFailure?'<section class="production-alert" role="alert"><div><h2>Crédits Kie insuffisants</h2>'+
    '<p>Ces demandes ont été refusées avant la mise en place de la pause. Après recharge, vérifiez l’historique Kie. Pour chaque titre absent, demandez à l’équipe de valider à nouveau ses paroles sur la tablette.</p></div></section>':"";
  const problems=live.filter(t=>t.musicHold||state.teamErrors?.[t.id]).map(t=>
    '<div class="incident"><strong>'+safe(t.name)+'</strong><p>'+safe(state.teamErrors?.[t.id])+'</p>'+
    (t.musicHold?button("Vérification effectuée","unlockMusic",{kind:"secondary",team:t.id}):"")+'</div>').join("");
  const ballots=state.round?.key==="phrase"&&state.phase==="question"?state.round.messages.map(item=>'<div class="table-line"><span>'+safe(item.value)+'</span></div>').join(""):"";
  return '<div class="regie-grid">'+creditNotice+'<section class="surface compact"><p class="eyebrow">Régie</p><h1>Le direct</h1><div class="chips">'+chip(statuses[state.phase]||state.phase)+chip(attendanceText(stats),"assigned")+chip(state.participants+" participant"+(state.participants<=1?"":"s"))+'</div>'+
    (state.deadline?'<div class="buttons">'+readyNode()+'</div>'+timerBar():"")+
    '<div class="stack"><p class="muted">L’animateur pilote les étapes depuis le grand écran.</p><a class="secondary" href="/ecran" target="_blank" rel="noopener">Accéder au grand écran</a></div></section>'+
    '<section class="surface"><h2>Réglages de salle</h2><form id="settings-form" class="stack"><label>Équipes attendues<input name="expectedTeams" type="number" inputmode="numeric" placeholder="Facultatif · 2 à 30" value="'+(state.settings.expectedTeams??"")+'" min="'+minTeams+'" max="'+maxTeams+'" step="1" aria-describedby="team-setting-hint"><small id="team-setting-hint">La roulette démarre à partir de 2 équipes connectées. Laissez ce champ vide pour démarrer sans confirmation.</small></label><label>Secondes par question<input name="seconds" type="number" value="'+state.settings.seconds+'" min="5" max="90" required></label><div class="buttons"><button class="primary" type="submit">Enregistrer</button></div></form></section>'+
    '<section class="surface"><h2>Équipes et avancement</h2><div class="chips">'+chip(pending+" en attente")+chip(running+" en production")+chip(ready+" prêts")+'</div>'+problems+'<div class="stack">'+(teams.map(team=>listTeam(team,state.phase==="lobby"?(team.online?"Connectée":"Inscrite"):"")).join("")||'<p class="muted">Aucune équipe inscrite.</p>')+'</div></section>'+
    '<section class="surface"><h2>Votes</h2><div class="stack">'+(state.round?'<p><strong>'+safe(state.round.title)+'</strong> · '+state.round.total+' réponse(s)</p>':"")+
    (state.round?.options?.map(option=>'<div class="table-line"><span>'+safe(option.icon+" "+option.label)+'</span><strong>'+option.total+'</strong></div>').join("")||"")+ballots+
    ((state.ranking||[]).map(row=>'<div class="table-line"><span>'+safe(row.name)+' · '+row.count+' vote(s)</span><strong>'+(row.average===null?"—":row.average+'/10')+'</strong></div>').join(""))+'</div></section></div>';
}

function screenControls(){
  if(["closed","awards"].includes(state.phase))return "";
  const teams=state.teams.map(team=>'<div class="table-line"><span>'+safe(team.name)+'</span>'+button(team.released?"Réintégrer":"Libérer",team.released?"returnTeam":"release",{kind:"secondary",team:team.id})+'</div>').join("");
  const actions=state.phase==="lobby"?button("Retour au lancement","welcome",{kind:"secondary"}):state.phase==="question"?button("Prolonger de 5 s","extend",{kind:"secondary",value:5})+button("Révéler maintenant","closeQuestion",{kind:"secondary"}):"";
  if(!teams&&!actions)return "";
  return '<details class="screen-controls"><summary>Commandes animateur</summary><div class="stack"><div class="stage-directory">'+teams+'</div>'+(actions?'<div class="buttons">'+actions+'</div>':"")+'</div></details>';
}

function signature(){
  if(!state)return "missing";
  if(hostView&&!state.host)return "host-gate";
  if(state.phase==="awards"&&state.ceremony&&view!=="control"){
    const {index,revealAt,award}=state.ceremony;
    return ["prize",state.id,index,revealAt,prizePending||!award].join("/");
  }
  if(view==="screen"){
    const round=state.round;
    if(["lobby","between"].includes(state.phase))return JSON.stringify([state.phase,state.settings.expectedTeams,state.teams]);
    const teams=state.teams.map(({online,...team})=>team);
    return round?JSON.stringify([state.phase,round.team,round.index,teams.map(team=>[team.id,team.released])]):
      JSON.stringify([state.phase,state.target,state.ceremony?.index,teams,state.phase==="rating"?null:state.ranking]);
  }
  if(view==="control"){
    const active=document.activeElement;
    if(active?.closest("#settings-form") && /^(INPUT|SELECT)$/.test(active.tagName))return renderKey;
    // Presence heartbeats increment the room revision even when nothing
    // shown in the control room has changed.
    return JSON.stringify([state.phase,state.settings,state.participants,state.round,state.ranking,
      state.musicPaused,state.teamErrors,state.teams.map(t=>[t.id,t.name,t.avatar,t.members,t.work,t.queued,t.musicHold,t.released,t.online])]);
  }
  if(view==="team"){
    const {online,story,...me}=state.me??{};
    // Keep the selected vote while a background track finishes.
    if(state.phase==="rating"&&me.id&&!me.released)return JSON.stringify(["vote",me.id,state.target,me.myScore]);
    if(state.phase==="question"&&state.round.team===me.id)return "mission/"+me.id+"/"+state.round.index;
    return JSON.stringify([state.phase,me,state.round?.index,state.round?.team,state.round?.winner,state.round?.mine,state.target,state.performanceId,state.ceremony?.index,state.ranking]);
  }
  return "home";
}

function render(){
  const key=signature();
  if(document.body.dataset.phase!==state.phase)document.body.dataset.phase=state.phase;
  const scene=[hostView&&state.host,Boolean(state.me),state.phase,state.round?.team,state.round?.index,state.target,state.ceremony?.index,view==="team"?state.me?.work:""].join("/");
  const sceneChanged=scene!==sceneKey;

  if(sceneChanged)pendingScore=null;
  sceneKey=scene;
  const badge=$("team-identity");
  const hideBadge=view!=="team"||!state.me||state.me.released;
  if(badge.hidden!==hideBadge)badge.hidden=hideBadge;
  if(!badge.hidden)setText(badge,state.me.name);
  if(key!==renderKey){
    const oldTeams=new Set([...el.querySelectorAll(".stage-team-card")].map(c=>c.dataset.id));
    renderKey=key;
    const controlsOpen=el.querySelector(".screen-controls")?.open;
    const scroller=stage?null:el.querySelector(".stage-teams,.rank-list,.playlist");
    const scrollTop=sceneChanged?0:scroller?.scrollTop;
    const content=hostView&&!state.host?hostGate():view==="screen"?screen()+screenControls():view==="control"?regulation():view==="team"?participant():home();
    el.innerHTML=content; // All participant-provided text is escaped before templating.
    if(controlsOpen&&el.querySelector(".screen-controls"))el.querySelector(".screen-controls").open=true;
    const nextScroll=el.querySelector(".stage-teams,.rank-list,.playlist");
    if(scrollTop&&nextScroll)nextScroll.scrollTop=scrollTop;
    if(sceneChanged&&window.scrollY>0)window.scrollTo(0,0);
    initializeWheel();
    if(view==="team"&&state.me){recoverWriting();syncBrief();}
    if(view==="team"||view==="screen")leadPlayer();
    for(const text of el.querySelectorAll('h1,.reveal,.tile strong,.rank-team,.stage-team-card strong,.wheel-segment span,.wheel-name,.table-line span'))text.dir="auto";
    const dialog=el.querySelector(".rate-dialog");
    if(dialog){
      dialog.addEventListener("cancel",event=>event.preventDefault());
      dialog.showModal();
      if(!sceneChanged)dialog.classList.add("without-entrance");
      else enterScene(dialog.querySelector(".rate-panel"),"rating");
    }else if(view!=="control"&&sceneChanged)enterScene(el.firstElementChild,el.querySelector(".song-ready")?"release":state.phase);
    if(!sceneChanged)for(const card of el.querySelectorAll(".stage-team-card"))if(!oldTeams.has(card.dataset.id))enterScene(card,"arrive");
    refreshSprites(document,sceneChanged);
    stage?.refresh(sceneChanged);
  }
  syncShow();
  const tally=$("rating-tally");
  if(tally){
    const score=String(state.ranking?.find(row=>row.id===state.target)?.count??0);
    if(tally.textContent!==score){
      tally.textContent=score;
      if(!quietConcert.matches){
        tally.animate([{scale:".76"},{scale:"1.25",color:"#fff3a9"},{scale:"1"}],{duration:380});
        el.animate([{translate:"0"},{translate:"-5px 1px"},{translate:"4px -2px"},{translate:"-2px 1px"},{translate:"1px 0"},{translate:"0"}],{duration:230});
      }
    }
  }
  updateVisualVotes();
  clock();
  if(view==="screen"){
    if(state.phase!=="show"&&player.open&&!activeTrack?.replay)closePlayer(true);
    if(state.phase==="show"&&state.target&&!player.open&&state.target!==suppressAutoTarget)openSelected(state.target);
  }
}
// Edits are scoped to the room + team. A live vote may replace a form,
// but a late response must never overwrite a newer line on the tablet.
let pendingStory,storyTimer;
const memoKey=(kind,me=state.me)=>"unisson:"+state.id+":"+me.id+":"+kind;
const rememberInput=(key,info)=>{try{sessionStorage.setItem(key,JSON.stringify(info));}catch{}};
function savedInput(key){
  try{return JSON.parse(sessionStorage.getItem(key));}catch{return null;}
}
function saveStory(field){
  const lines=savedInput(memoKey("mission"))??[...(state.me.story??["","",""])];
  lines[Number(field.dataset.part)]=field.value;
  rememberInput(memoKey("mission"),lines);
  pendingStory={item:{action:"mission",team:state.me.id,lines},status:$("story-status")};
  clearTimeout(storyTimer);
  storyTimer=setTimeout(sendStory,400);
  setText($("story-status"),"Sauvegarde…");
}
let writingStory=false;
async function sendStory(){
  if(writingStory||!pendingStory)return;
  // A save can finish after the host advances to a different question.
  const {item,status}=pendingStory;
  pendingStory=null;
  if(state.me?.id!==item.team)return;
  writingStory=true;
  try{
    await request("team",item);
    if(!pendingStory&&status.isConnected)setText(status,"Enregistré pour votre chanson");
  }catch{
    if(!pendingStory&&status.isConnected)setText(status,"Sauvegardé sur cette tablette");
  }finally{
    writingStory=false;
    if(pendingStory)sendStory();
  }
}
function storeWriting(form){
  if(!form||!state.me)return;
  rememberInput(memoKey(form.id),{saved:Object.fromEntries(new FormData(form)),
    base:JSON.stringify(form.id==="generate-form"?state.me.draft:state.me.brief)});
}
function recoverWriting(){
  const story=savedInput(memoKey("mission"))??state.me.story;
  if($("story")&&story)$("story").value=story[Number($("story").dataset.part)]||"";
  for(const id of ["write-form","generate-form"]){
    const form=$(id);
    if(!form)continue;
    const saved=savedInput(memoKey(id));
    if(saved&&saved.base===JSON.stringify(id==="generate-form"?state.me.draft:state.me.brief)){
      for(const [key,value] of Object.entries(saved.saved))if(form.elements[key])form.elements[key].value=value;
    }else if(story&&id==="write-form"&&!state.me.draft&&(!state.me.brief||state.me.brief.text===state.me.story?.filter(Boolean).join("\n"))){
      form.elements.text.value=story.filter(Boolean).join("\n");
    }
  }
}
let soundRoom,device,hits=0,confirmed=-1,posting=false,retryAfter=0;
function syncPad(){
  const id=state.warmup||state.id;
  if(soundRoom!==id){
    soundRoom=id;
    const last=savedInput("unisson:pad");
    device=last?.room===soundRoom?last.device:crypto.randomUUID();
    hits=last?.room===soundRoom?last.hits:0;
    confirmed=-1;
  }
  if(posting||confirmed>=hits||Date.now()<retryAfter)return;
  const payload={action:"soundcheck",room:state.id,warmup:state.warmup,pad:device,hits};
  rememberInput("unisson:pad",{room:soundRoom,device,hits});
  posting=true;
  request("team",payload).then(()=>{
    if(soundRoom===(payload.warmup||payload.room))confirmed=payload.hits;
  }).catch(()=>retryAfter=Date.now()+2000).finally(()=>{
    posting=false;
    if(confirmed<hits&&["closed","soundcheck"].includes(state.phase))syncPad();
  });
}
function paintPad(){
  if(!$("hits"))return;
  setText($("hits"),hits===4?"Vous êtes dans le rythme !":hits?"Encore "+(4-hits)+(hits===3?" frappe !":" frappes !"):"Tapez quatre fois en rythme");
  el.querySelector(".beat-pad").style.setProperty("--hits",hits);
}
function hitPad(control){
  if(state.phase!=="soundcheck")return;
  hits=Math.min(4,hits+1);
  if(!matchMedia("(prefers-reduced-motion: reduce)").matches)control.animate(
    [{scale:".91"},{scale:"1.05"},{scale:"1"}],{duration:245});
  paintPad();
  syncPad();
}
const reactionsPending=new Set();
async function react(control){
  const value=control.dataset.value;
  if(reactionsPending.has(value)||control.getAttribute("aria-pressed")==="true")return;
  reactionsPending.add(value);
  control.setAttribute("aria-pressed","true");
  try{await request("team",{action:"react",performanceId:state.performanceId,target:state.target,value});}
  catch{control.setAttribute("aria-pressed","false");notify("La réaction n’a pas été envoyée.");}
  finally{reactionsPending.delete(value);}
}
// A reveal has one clock. Polling, a late audio decode or a reconnect
// may join the roll in progress, but cannot restart it or show a name early.
let prizeKey="",prizePending=false,impactAt=0,prizeTimer,excerptTimer,excerpt,curtain,prizeRecording;
function stopExcerpt(){
  clearTimeout(excerptTimer);
  curtain?.abort();curtain=null;
  if(excerpt){excerpt.pause();URL.revokeObjectURL(excerpt.src);excerpt=null;}
}
function startDrums(){
  const place=state.ceremony.place;
  warmAudio();
  if(audioContext)void playPrizeAudio(audioContext,place,suspenseMs[place]+performance.now()-impactAt);
}
function syncPrizeClock(){
  if(view==="control")return;
  const c=state.ceremony;
  const key=c?[state.id,c.index,c.revealAt].join("/"):"";
  if(activeTrack?.replay&&(key!==prizeKey||!state.host||!c?.award?.ids.includes(activeTrack.team)))closePlayer(true);
  if(key===prizeKey)return;
  prizeKey=key;
  prizeRecording=null;
  clearTimeout(prizeTimer);
  stopExcerpt();
  stopPrizeAudio();
  prizePending=false;
  if(!c)return;
  if(view==="screen"&&effects&&audioContext)void preloadPrizeAudio(audioContext);
  if(!c.place||!c.revealAt)return;
  const left=Math.min(c.revealAt-state.time,suspenseMs[c.place]);
  if(left<=0)return;
  prizePending=true;
  impactAt=performance.now()+left;
  if(view==="screen"&&effects)startDrums();
  prizeTimer=setTimeout(()=>{
    if(prizeKey!==key)return;
    prizePending=false;
    if(!state.ceremony.award){
      // Only the authenticated stage received the prize ahead of the cue.
      refresh();
      return;
    }
    render();
    if(view!=="screen")return;
    const prize=state.ceremony.award;
    const winner=findTeam(prize.ids[0]);
    if(winner&&prize.ids.length===1){
      excerptTimer=setTimeout(()=>{
        if(prizeKey===key&&!document.hidden)void playEncore(winner);
      },[0,3600,2900,2400][prize.place]);
    }
  },left);
}
// Share the recording with the short automatic excerpt. Drop it at the next prize.
async function prizeAudio(team,signal){
  const key=bufferKey(state,team);
  if(prizeRecording?.key===key)return prizeRecording.blob;
  const response=await fetch("/api/live/audio/"+encodeURIComponent(team.id)+"/"+(team.selected??0),{headers:headers(),signal});
  if(!response.ok)throw Error("Piste introuvable");
  const blob=await response.blob();
  if(!blob.size||signal.aborted)throw Error("Piste indisponible");
  prizeRecording={key,blob};
  return blob;
}
async function listenPrize(control){
  const team=findTeam($("prize-team")?.value||control.dataset.team);
  if(view!=="screen"||!state.host||player.open||prizePending||!team?.tracks||team.released||
    !state.ceremony?.award?.ids.includes(team.id))return;
  warmAudio();
  stopExcerpt();
  stopPrizeAudio();
  const guard=curtain=new AbortController();
  const label=control.textContent;
  control.disabled=true;
  control.textContent="Chargement…";
  const timeout=setTimeout(()=>guard.abort(),15000);
  try{
    const blob=await prizeAudio(team,guard.signal);
    if(guard.signal.aborted||!state.host||!state.ceremony?.award?.ids.includes(team.id))return;
    const url=URL.createObjectURL(blob);
    previews.push(url);
    showPlayer(team,url,{replay:true});
  }catch{
    if(curtain===guard)notify("Impossible de charger la chanson. Réessayez.");
  }finally{
    clearTimeout(timeout);
    if(curtain===guard)curtain=null;
    control.disabled=false;
    control.textContent=label;
  }
}
async function playEncore(team){
  const guard=curtain=new AbortController();
  try{
    const blob=await prizeAudio(team,guard.signal);
    if(guard.signal.aborted)return;
    const track=excerpt=new Audio(URL.createObjectURL(blob));
    track.volume=Number($("volume").value);
    track.preload="auto";
    track.addEventListener("loadedmetadata",()=>{
      if(guard.signal.aborted)return;
      const {lines=[],cues=[]}=state.performance??{};
      const hook=lines.find((l,i)=>i>1&&lines.indexOf(l)!==i);
      const point=cues.find(c=>c.text&&hook&&c.text.includes(hook))?.start??19;
      track.currentTime=Math.max(0,Math.min(point,track.duration-8,52));
      track.play().catch(()=>{});
      const start=track.currentTime;
      track.ontimeupdate=()=>{
        const left=8-(track.currentTime-start);
        if(left<=0){track.pause();return;}
        if(left<1)track.volume=Math.max(0,Number($("volume").value)*left);
      };
    },{once:true});
  }catch{ /* A missing encore should never stop the ceremony. */ }
}
function syncShow(){
  const check=state.check;
  if(view==="team"&&["closed","soundcheck"].includes(state.phase)){syncPad();paintPad();}
  if($("pad-count"))setText($("pad-count"),(check?.devices??0)+" tablette"+(check?.devices===1?" connectée":"s connectées"));
  if($("energy")){
    const percent=check?.percent??0;
    const level=el.querySelector(".power-track");
    level.setAttribute("aria-valuenow",percent);
    level.firstChild.style.transform="scaleX("+(percent/100)+")";
    setText($("energy"),percent+" % · "+(percent===100?"Casablanca est prête !":(check?.active??0)+" en rythme"));
    el.querySelector(".sound-stage").dataset.full=String(percent===100);
  }
  if(view==="team"&&state.me){
    for(const btn of el.querySelectorAll(".reaction-key")){
      const key=btn.dataset.value;
      btn.setAttribute("aria-pressed",String(reactionsPending.has(key)||Boolean(state.myReactions?.includes(key))));
    }
  }
  if(state.phase==="awards"){
    document.body.dataset.gala=el.querySelector(".prize-roll")?"roll":el.querySelector(".prize-show")?"hit":"opening";
  }else if(document.body.dataset.gala)delete document.body.dataset.gala;
}

function headers(json=false){
  const result={};
  if(json)result["content-type"]="application/json";
  if(roomCode){result["x-live-host"]=roomCode;result["x-live-panel"]=view;}
  if(teamToken)result["x-live-team"]=teamToken;
  return result;
}
function accept(next){
  if(state?.id===next.id&&next.rev<state.rev)return;
  if(!syncReset(next,state))return;
  const previous=state;
  state=next;
  if(launchCheck.open)syncLaunchCheck();
  if(view==="team"&&player.open&&(!state.me||state.me.released||
    ["rating","awards","ranking"].includes(state.phase)||
    (state.phase==="show"&&state.target&&state.target!==previous?.target)))closePlayer(true);
  if(view==="screen"&&state.host){
    prepareConcert(state);
    ambience?.(state);
    if(state.phase==="show"&&previous?.performanceId===state.performanceId)pulseAudience(state.reactions??{});
  }

  skew=Number(next.time)-Date.now();
  if(previous?.phase!==next.phase||previous?.target!==next.target)schedulePolls();
  syncPrizeClock();
  if(previous && previous.id!==state.id){
    if(player.open)closePlayer(true);
    suppressAutoTarget=null;
    renderKey=sceneKey="";
    if(view==="team"&&!state.me){
      if(storage.getItem("imys-live-team")===teamToken)storage.removeItem("imys-live-team");
      teamToken="";
    }
  }
  if(previous&&previous.phase!==next.phase){
    if(next.phase==="reveal")playEffect("reveal");
    if(next.phase==="question"||next.phase==="rating")playEffect("open");
  }
  if(previous?.phase!==state.phase){
    primeScene(state.phase);
    if(view==="screen"&&effects&&audioContext&&state.phase==="rating")void preloadPrizeAudio(audioContext);
  }
  const shouldDissolve=previous&&previous.phase!==next.phase&&
    ["studio","between","rated"].includes(next.phase)&&view!=="control"&&!player.open&&
    document.startViewTransition&&!matchMedia("(prefers-reduced-motion: reduce)").matches;
  if(shouldDissolve){
    phaseDissolve?.skipTransition();
    const transition=document.startViewTransition(render);
    phaseDissolve=transition;
    transition.finished.catch(()=>{}).finally(()=>{if(phaseDissolve===transition)phaseDissolve=null;});
  }else render();
}
const primed=new Set();
function primeScene(phase){
  if(navigator.connection?.saveData||view==="control")return;
  const cues={closed:["dj-0.png"],lobby:["dj-1.png","dj-4.png","dj-5.png","dj-6.png","dj-7.png"],
    studio:["applause.webp","dj-3.png","dj-7.png",...(view==="screen"?["arena.webp"]:[])],
    show:["dj-2.png","music-awards.webp","console-vinyl.webp","dj-3.png","dj-4.png","applause.webp"]};
  for(const file of cues[phase]??[]){
    if(primed.has(file))continue;
    primed.add(file);
    const img=new Image(); img.fetchPriority="low"; img.src="/art/"+file;
  }
}
function refresh(){
  if(view==="home")return;
  // A sign-in or a change of team must never wait on the old identity.
  if(polling&&polling.code===roomCode&&polling.token===teamToken)return polling.task;
  const poll={code:roomCode,token:teamToken};
  polling=poll;
  poll.task=readState(poll);
  return poll.task;
}
async function readState(poll){
  try{
    const response=await fetch("/api/live/state",{headers:headers(),cache:"no-store",signal:AbortSignal.timeout(4000)});
    if(!response.ok)throw Error("La salle ne répond pas.");
    const next=await response.json();
    if(polling!==poll||poll.code!==roomCode||poll.token!==teamToken)return;
    accept(next);
    setText($("connection"),"Synchronisé");$("connection").classList.remove("down");
  }catch{
    if(polling!==poll)return;
    setText($("connection"),"Reconnexion…");$("connection").classList.add("down");
  }finally{if(polling===poll)polling=null;}
}
async function request(kind, data){
  const response=await fetch("/api/live/"+kind,{method:"POST",headers:headers(true),body:JSON.stringify(data),signal:AbortSignal.timeout(12_000)});
  const result=await response.json().catch(()=>({error:"La salle ne répond pas."}));
  if(!response.ok)throw Error(result.error||"Action indisponible.");
  if(kind==="join"){
    teamToken=result.token;
    storage.setItem("imys-live-team",teamToken);
    await refresh();
  }
  else accept(result);
}
async function act(kind, data){
  if(waiting)return false;
  waiting=true;
  if(data.action==="revealPrize")warmAudio();
  else playEffect("click");
  try{await request(kind,data);return true;}
  catch(error){notify(error.message);playEffect("tick");return false;}
  finally{waiting=false;}
}
// A live headcount can change while the host is deciding. Keep the dialog
// outside the refreshed board and revalidate the displayed numbers on submit.
const launchCheck=$("launch-check");
let launchIntent;
function syncLaunchCheck(){
  if(!state.host||state.phase!=="lobby"||state.id!==launchIntent?.id){
    launchCheck.close();
    return;
  }
  const stats=attendance();
  setText($("launch-question"),launchIntent.action==="draw"?"Lancer la roulette ?":"Tirage automatique ?");
  setText($("launch-count"),attendanceText(stats));
  setText($("launch-help"),stats.connected<minTeams?"Le jeu nécessite au moins deux équipes connectées.":
    stats.confirm?"Il manque encore "+stats.missing+" équipes. Les inscriptions fermeront au lancement.":
    "Les équipes sont au rendez-vous. Vous pouvez commencer.");
  const start=$("launch-anyway");
  start.disabled=stats.connected<minTeams;
  setText(start,stats.confirm?"Lancer quand même":"Lancer");
}
$("launch-wait").addEventListener("click",()=>launchCheck.close());
$("launch-anyway").addEventListener("click",()=>{
  if(waiting||!launchCheck.open||!launchIntent)return;
  const {connected,expected}=attendance();
  if(connected<minTeams)return;
  launchCheck.close();
  act("host",{action:launchIntent.action,confirm:true,connected,expectedTeams:expected});
});
function answer(value){
  return act("team",{action:"answer",round:state.round.team,index:state.round.index,value});
}
async function copyJoin(){
  const link=location.origin+"/jouer";
  try{await navigator.clipboard.writeText(link);notify("Lien tablettes copié.");}
  catch{notify(link);}
}
el.addEventListener("input",event=>{
  if(event.target.id==="story")saveStory(event.target);
  if(event.target.closest("#write-form,#generate-form"))storeWriting(event.target.form);
  if(event.target.name==="mode")syncBrief();
  if(event.target.name==="phrase")syncPhraseField(event.target);
});
el.addEventListener("click",async event=>{
  const control=event.target.closest("[data-action]");
  if(!control||control.disabled)return;
  if(control.dataset.action==="beat")return hitPad(control);
  if(control.dataset.action==="react")return react(control);
  if(waiting)return;
  const {action,team,value}=control.dataset;
  if((action==="draw"||action==="auto")&&view==="screen"&&state.phase==="lobby"){
    const stats=attendance();
    if(stats.connected<minTeams)return;
    if(!stats.confirm)return act("host",{action});
    launchIntent={action,id:state.id};
    syncLaunchCheck();
    launchCheck.showModal();
    return;
  }
  if(action==="resumeMusic"&&view==="control"){
    if(confirm("Le compte Kie a été rechargé ? La reprise enverra les demandes en attente et pourra consommer des crédits.")){
      return act("host",{action,confirm:true});
    }
    return;
  }
  if(action==="unlockMusic"){
    if(confirm("L’historique Kie confirme qu’aucune demande musicale n’a été créée ? Cette action autorise l’équipe à réessayer."))return act("host",{action,team,confirm:true});
    return;
  }
  if(action==="listenPrize")return listenPrize(control);
  if(action==="revealPrize")return act("host",{action,index:Number(value)});
  if(action==="closeVote"){
    const n=state.ranking?.find(t=>t.id===state.target)?.count||0;
    if(n<Math.ceil((teamActive().length-1)/2)&&!confirm("Moins de la moitié des équipes ont voté. Clore quand même ?"))return;
  }
  if(action==="awards"&&teamActive().some(t=>!state.ranking?.find(row=>row.id===t.id)?.count)&&!confirm("Certaines équipes n’ont pas encore de note. Démarrer la cérémonie quand même ?"))return;
  if(action==="show-brief"||action==="show-draft")return switchEditor(action==="show-draft");
  if(action==="copy")return copyJoin();
  if(action==="leave"){storage.removeItem("imys-live-team");teamToken="";return refresh();}
  if(action==="answer")return answer(value);
  if(action==="suggest"){
    const input=control.form.elements.phrase;
    input.value=control.textContent;
    syncPhraseField(input);
    playEffect("click");
    return;
  }
  if(action==="choose-score"){
    pendingScore=Number(value);
    el.querySelector(".score-mood").innerHTML=scoreMood(pendingScore);
    el.querySelector(".rate-dialog").classList.add("rated-mood");
    for(const option of el.querySelectorAll('[data-action="choose-score"]'))option.setAttribute("aria-pressed",String(option===control));
    const submit=el.querySelector('[data-action="submit-score"]');
    submit.disabled=false;
    submit.textContent="Valider "+pendingScore+" / 10";
    playEffect("click");
    return;
  }
  if(action==="submit-score"&&pendingScore!==null)return act("team",{action:"rate",target:state.target,value:pendingScore});
  if(action==="ready")return act("team",{action,ready:value==="true"});
  if(action==="revise"||action==="restore")return act("team",{action});
  if(action==="select")return act("team",{action,version:Number(value)});
  if(action==="preview")return preview(Number(value));
  if(action==="release"){
    const question="Libérer cette équipe ? Sa tablette ne pourra plus voter tant qu’elle reste libérée.";
    if(!window.confirm(question))return;
  }
  if(action==="play"){suppressAutoTarget=null;warmAudio();}
  await act("host",{action,team,seconds:Number(value),confirm:action==="release"});
});
el.addEventListener("submit",async event=>{
  event.preventDefault();
  if(waiting)return;
  const form=event.target;
  const data=new FormData(form);
  if(form.id==="host-form"){
    roomCode=String(data.get("code")).trim();
    await refresh();
    if(state?.host)storage.setItem("imys-live-host",roomCode);
    else notify("Code régie invalide.");
    return;
  }
  if(form.id==="join-form")return act("join",{name:data.get("name"),members:Number(data.get("members")),avatar:Number(data.get("avatar"))});
  if(form.id==="settings-form"){
    const expectedTeams=data.get("expectedTeams");
    const ok=await act("host",{action:"settings",expectedTeams:expectedTeams?Number(expectedTeams):null,seconds:Number(data.get("seconds"))});
    if(ok)notify("Réglages enregistrés.");
    return;
  }
  if(form.id==="phrase-form")return answer(data.get("phrase"));
  if(form.id==="write-form")return act("team",{action:"write",mode:data.get("mode"),text:data.get("text"),fusion:data.get("fusion"),local:event.submitter?.value==="local"});
  if(form.id==="generate-form")return act("team",{action:"generate",title:data.get("title"),verse:data.get("verse"),verse2:data.get("verse2"),chorus:data.get("chorus")});
});
el.addEventListener("focusout",event=>{if(event.target.id==="story")sendStory();if(view==="control")setTimeout(()=>state&&render(),25);});

function getAudioContext(){
  if(!audioContext||audioContext.state==="closed"){
    const Engine=globalThis.AudioContext??globalThis.webkitAudioContext;
    audioContext=new Engine();
  }
  return audioContext;
}
function warmAudio(){
  try{
    const context=getAudioContext();
    if(context.state!=="running")context.resume().catch(()=>{});
  }catch{}
}
function playEffect(kind){
  if(!effects)return;
  warmAudio();
  if(kind!=="tick"){
    const sound=soundClips[kind]??=new Audio("/live-sfx/"+kind+".mp3");
    sound.volume=kind==="click"?.21:.40;
    sound.currentTime=0;
    sound.play().catch(()=>playTone(kind));
    return;
  }
  playTone(kind);
}
function playTone(kind){
  if(!audioContext)return;
  const notes={tick:[[620,0,.09]],open:[[393,0,.13],[587,.065,.21]],reveal:[[392,0,.15],[494,.065,.19],[659,.13,.28],[784,.2,.37]]}[kind]||[[480,0,.08]];
  for(const [pitch,start,length] of notes){
    const osc=audioContext.createOscillator();
    const shape=audioContext.createGain();
    const at=audioContext.currentTime+start;
    osc.type=kind==="tick"?"sine":"triangle";
    osc.frequency.setValueAtTime(pitch,at);
    shape.gain.setValueAtTime(.001,at);
    shape.gain.exponentialRampToValueAtTime(.075,at+.017);
    shape.gain.exponentialRampToValueAtTime(.001,at+length);
    osc.connect(shape);shape.connect(audioContext.destination);
    osc.start(at);osc.stop(at+length);
  }
}
const quietConcert=matchMedia("(prefers-reduced-motion: reduce)");
function setUpVisualizer(){
  if(!musicNodes&&audioContext?.state==="running"){
    // Routing HTML audio through a suspended graph would silence a show
    // opened in a fresh tab. Keep native playback until the first gesture.
    try {
      const analyser=audioContext.createAnalyser();
      const gain=audioContext.createGain();
      analyser.fftSize=2048;
      analyser.maxDecibels=-9;
      analyser.smoothingTimeConstant=.36;
      audioContext.createMediaElementSource(audio).connect(analyser);
      analyser.connect(gain).connect(audioContext.destination);
      const hertz=audioContext.sampleRate/analyser.fftSize;
      musicNodes={
        analyser,gain,hertz,values:new Uint8Array(analyser.frequencyBinCount),
        bands:Array.from({length:31},(_,i)=>Math.round(60*Math.pow(160,i/30)/hertz))
      };
    }catch{}
  }
  if(!spectrum){
    spectrum=Array.from({length:31},()=>document.createElement("i"));
    $("visualizer").replaceChildren(...spectrum);
  }
}
function stopVisualizer(){
  cancelAnimationFrame(visualizerFrame);
  visualizerFrame=undefined;
  if(player.open&&spectrum)for(const bar of spectrum)bar.style.transform="scaleY(.11)";
}
function drawVisualizer(time){
  if(!player.open||audio.paused){stopVisualizer();return;}
  if(time-lastDraw>=1000/30-1){
    lastDraw=time;
    updatePosition();
    if(audio.paused)return;
    if(musicNodes&&spectrum&&!quietConcert.matches){
      const {analyser,values,hertz,bands}=musicNodes;
      analyser.getByteFrequencyData(values);
      if(activeTrack?.projected)pumpBass(values,hertz);
      spectrum.forEach((bar,i)=>{
        const scale="scaleY("+Math.max(.10,Math.round(values[bands[i]]/8)/32)+")";
        if(bar.style.transform!==scale)bar.style.transform=scale;
      });
    }
  }
  visualizerFrame=requestAnimationFrame(drawVisualizer);
}

// Numbered previews are authenticated with the host header. Keep the next
// two in RAM only, keyed to the session and selected recording. An in-flight
// fetch is shared if the host presses play before the download has finished.
const concertBuffer=new Map();
const bufferKey=(room,team)=>[room.id,team.id,team.selected,team.trackVersion].join("/");
function prepareConcert(room){
  if(activeTrack?.canVote){
    const team=room.teams.find(t=>t.id===activeTrack.team&&!t.released);
    if(!team||!room.host||room.phase!=="show"||room.target!==team.id||room.id!==activeTrack.room){
      closePlayer(true);
    }else{
      showTeamPoster($("player-poster"),{team});
    }
  }
  const ready=room.host&&["studio","show","rating","rated"].includes(room.phase)&&!navigator.connection?.saveData;
  const wanted=ready?room.teams.filter(team=>!team.heard&&!team.released&&team.id!==room.target&&
    team.tracks&&Number.isInteger(team.selected)).slice(0,2):[];
  const keys=new Set(wanted.map(team=>bufferKey(room,team)));
  // A currently playing song owns its Blob URL. Keep only a pending
  // transition to the host's selected track until openSelected takes over.
  if(ready&&room.target&&!player.open&&room.phase==="show"){
    const target=room.teams.find(team=>team.id===room.target);
    if(target)keys.add(bufferKey(room,target));
  }
  for(const [key,entry] of concertBuffer){
    if(!keys.has(key)){
      entry.controller.abort();
      concertBuffer.delete(key);
    }
  }
  for(const team of wanted){
    const key=bufferKey(room,team);
    if(concertBuffer.has(key))continue;
    const entry={controller:new AbortController()};
    const timeout=setTimeout(()=>entry.controller.abort(),12000);
    const path="/api/live/audio/"+encodeURIComponent(team.id)+"/"+team.selected;
    entry.pending=fetch(path,{headers:headers(),priority:"low",signal:entry.controller.signal})
      .then(response=>response.ok?response.blob():null)
      .then(blob=>entry.blob=blob?.size&&blob.size<=4000000?blob:null)
      .catch(()=>null).finally(()=>clearTimeout(timeout));
    concertBuffer.set(key,entry);
  }
}
function clearPreviews(){
  for(const url of previews)URL.revokeObjectURL(url);
  previews=[];
}
function playerNotice(text=""){
  const notice=player.querySelector(".player-notice");
  notice.textContent=text;
  notice.hidden=!text;
}
function playbackButton(text){
  const key=$("pause");
  key.textContent=text;
  key.title=text;
  key.setAttribute("aria-label",text);
}
async function showPlayer(team,url,{canVote=false,entry,replay=false}={}){
  const projected=view==="screen"&&(canVote||replay);
  const session=activeTrack={team:team.id,canVote,projected,replay,url,room:state.id,finished:false};
  player.classList.toggle("is-projected",projected);
  $("player-title").textContent=team.title||"Votre chanson";
  $("player-team").textContent=team.name;
  if(projected){
    const performance=team.id===state.target?state.performance:state.ceremony?.performances?.[team.id];
    startProjection(performance,SHOW_SECONDS,state.reactions);
    showTeamPoster($("player-poster"),{team});
  }else hideTeamPoster($("player-poster"));
  $("start-rating").hidden=!canVote;
  $("prize-return").hidden=!replay;
  $("start-rating").disabled=Boolean(state.ratingTargetDone);
  playbackButton("Lecture");
  playerNotice();
  if(!player.open){player.showModal();$("pause").focus({preventScroll:true});}
  warmAudio();
  setUpVisualizer();
  if(entry){
    session.controller=entry.controller;
    if(entry.blob===undefined){
      playerNotice("Chargement du morceau…");
      $("pause").disabled=true;
      await entry.pending;
      if(activeTrack!==session)return;
      $("pause").disabled=false;
      playerNotice();
    }
    if(entry.blob){
      url=URL.createObjectURL(entry.blob);
      previews.push(url);
    }
  }
  audio.src=url;
  updatePosition();
  audio.play().catch(error=>{
    if(!player.open||activeTrack!==session||error.name==="AbortError")return;
    const blocked=error.name==="NotAllowedError";
    playbackButton(blocked?"Lancer la chanson":"Réessayer");
    playerNotice(blocked?"Appuyez sur lecture pour démarrer.":"Lecture indisponible. Réessayez.");
  });
}
function openSelected(id){
  const team=findTeam(id);
  if(!team?.tracks)return;
  const key=bufferKey(state,team);
  const entry=concertBuffer.get(key);
  concertBuffer.delete(key);
  showPlayer(team,"/api/live/audio/"+id+"/selected",{canVote:true,entry});
}
let previewLoading=false;
async function preview(version){
  if(previewLoading)return;
  const me=state.me;
  const phase=state.phase, target=state.target;
  const track=me?.versions?.find(item=>item.index===version);
  if(!track)return;
  previewLoading=true;
  // Unlock Web Audio while the tablet tap is still a trusted gesture.
  warmAudio();
  try{
    const response=await fetch(track.url,{headers:headers(),signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw Error("Cette version est indisponible.");
    const blob=await response.blob();
    if(state.me?.id!==me.id||state.me.released||state.phase!==phase||state.target!==target)return;
    clearPreviews();
    const url=URL.createObjectURL(blob);
    previews.push(url);
    showPlayer(me,url);
  }catch(error){notify(error.message);}
  finally{previewLoading=false;}
}
function closePlayer(silent=false){
  if(activeTrack?.canVote)suppressAutoTarget=activeTrack.team;
  activeTrack?.controller?.abort();
  $("pause").disabled=false;
  player.classList.remove("is-playing");
  playerNotice();
  audio.pause();
  stopVisualizer();
  endProjection();
  hideTeamPoster($("player-poster"));
  if(document.fullscreenElement===player)document.exitFullscreen().catch(()=>{});
  audio.removeAttribute("src");
  audio.load();
  activeTrack=null;
  if(player.open)player.close();
  clearPreviews();
  if(!silent)playbackButton("Lecture");
}
const playbackEnd=()=>Number.isFinite(audio.duration)?Math.min(SHOW_SECONDS,audio.duration):SHOW_SECONDS;
function updatePosition(){
  const duration=playbackEnd();
  const t=Math.min(duration,audio.currentTime);
  if(musicNodes)musicNodes.gain.gain.value=Math.max(0,Math.min(1,(duration-t)/.85));
  if(activeTrack?.projected)updateProjection(t);
  if(activeTrack&&!activeTrack.finished&&audio.currentTime>=duration){
    if(activeTrack.replay)return closePlayer();
    activeTrack.finished=true;
    audio.pause();
    playbackButton("Rejouer");
  }
  const seek=$("seek");
  if(seek.max!==String(duration))seek.max=duration;
  if(Math.abs(seek.valueAsNumber-t)>=.05||(!t&&seek.valueAsNumber)){
    seek.value=t;
  }
  const pos=(Math.round(t/duration*1000)/10)+"%";
  if(seek.style.getPropertyValue("--pos")!==pos)seek.style.setProperty("--pos",pos);
  setText($("elapsed"),shortTime(t));
  setText($("duration"),shortTime(Math.ceil(duration)));
}
function seekTo(t){
  if(!activeTrack||$("pause").disabled)return;
  const point=Math.max(0,Math.min(playbackEnd(),t));
  if(activeTrack.replay&&point>=playbackEnd())return closePlayer();
  activeTrack.finished=point>=playbackEnd();
  audio.currentTime=point;
  if(activeTrack.finished){audio.pause();playbackButton("Rejouer");}
  else if(audio.paused)playbackButton("Lecture");
  updatePosition();
}
for(const event of ["loadedmetadata","durationchange","timeupdate","seeked"])audio.addEventListener(event,updatePosition);
audio.addEventListener("playing",()=>{
  if(visualizerFrame===undefined)visualizerFrame=requestAnimationFrame(drawVisualizer);
  setUpVisualizer();
  playerNotice();
  playbackButton("Pause");
  player.classList.add("is-playing");
  if(player.classList.contains("is-projected"))playProjection();
});
audio.addEventListener("pause",()=>{
  stopVisualizer();
  playbackButton(activeTrack?.finished?"Rejouer":"Lecture");
  player.classList.remove("is-playing");
  pauseProjection();
});
audio.addEventListener("ended",()=>{
  if(activeTrack?.replay)return closePlayer();
  playbackButton("Rejouer");pauseProjection();
});
audio.addEventListener("error",()=>{if(activeTrack&&audio.error)playerNotice("Piste indisponible. Appuyez sur lecture pour réessayer.");});
$("seek").addEventListener("input",event=>{seekTo(Number(event.target.value));});
$("volume").addEventListener("input",event=>{audio.volume=Number(event.target.value);event.target.style.setProperty("--pos",audio.volume*100+"%");});
player.addEventListener("cancel",event=>{event.preventDefault();closePlayer();});
player.addEventListener("click",async event=>{
  const control=event.target.closest("[data-control]")?.dataset.control;
  if(control==="close"||control==="podium")closePlayer();
  if(control==="pause"){
    warmAudio();
    if(audio.paused){
      if(activeTrack?.finished||audio.ended)seekTo(0);
      if(audio.error&&activeTrack)audio.src=activeTrack.url;
      audio.play().catch(()=>playerNotice("Lecture indisponible."));
    }else audio.pause();
  }
  if(control==="fullscreen"){
    try{
      if(document.fullscreenElement===player)await document.exitFullscreen();
      else await player.requestFullscreen();
    }catch{notify("Le plein écran est indisponible sur cet appareil.");}
  }
  if(control==="stop"){audio.pause();seekTo(0);playbackButton("Lecture");}
  if(control==="rewind")seekTo(audio.currentTime-10);
  if(control==="forward"&&Number.isFinite(audio.duration))seekTo(audio.currentTime+10);
  if(control==="vote"&&activeTrack?.canVote){
    audio.pause();
    if(await act("host",{action:"vote"})){
      if(player.open)closePlayer(true);
    }else if(player.open)playerNotice($("alert").textContent||"Vote indisponible.");
  }
});
$("full").addEventListener("click",async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
  catch{notify("Le plein écran est indisponible sur cet appareil.");}
});
function paintEffects(){
  soundButton.setAttribute("aria-pressed",String(effects));
  soundButton.title=effects?"Couper les bruitages":"Activer les bruitages";
  soundButton.setAttribute("aria-label",soundButton.title);
}
soundButton.addEventListener("click",()=>{
  effects=!effects;
  storage.setItem("unisson-fx",effects?"on":"off");
  paintEffects();
  if(effects){
    warmAudio();
    if(prizePending)startDrums();
    else playEffect("open");
  }else{
    stopPrizeAudio();
    for(const clip of Object.values(soundClips))clip.pause();
  }
});
soundButton.hidden=view!=="screen";
soundButton.textContent="FX";
soundButton.classList.add("audio-fx");
paintEffects();
$("full").hidden=view!=="screen";
document.body.dataset.view=view;
if(view!=="control")mountDisco($("mirror"));
const ambience=view==="screen"?setupAmbience({mount:$("stage-mix"),player,getContext:getAudioContext}):null;
let pollInterval;
function schedulePolls(){
  if(view==="home")return;
  clearInterval(pollInterval);
  const interactive=state?.phase==="rating"||state?.phase==="show"&&state.target;
  // Only the stage needs a fast feed of fresh reactions and votes.
  const delay=view==="screen"?(interactive?440:820):1200;
  pollInterval=setInterval(()=>{
    if(!hostView||state?.host||!state)refresh();
  },document.hidden?7200:delay);
}
if(view==="home"){
  el.innerHTML=home();
  enterScene(el.firstElementChild,"home");
  refreshSprites();
  $("connection").hidden=true;
}else{
  if(hostView&&!roomCode){el.innerHTML=hostGate();renderKey="host-gate";enterScene(el.firstElementChild,"gate");refreshSprites();stage?.refresh(true)}
  refresh();
  schedulePolls();
  setInterval(()=>state&&clock(),130);
  document.addEventListener("visibilitychange",()=>{
    schedulePolls();
    if(!document.hidden)refresh();
  });
}
