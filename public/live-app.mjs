import {avatarPicker,avatarPortrait} from "./avatars.mjs";
import {setupAmbience} from "./ambience.mjs";
import {posterPanel,mountPosterPanel,savePendingPoster,showTeamPoster,hideTeamPoster} from "./poster.mjs";
import { languages, maxTeams, maxMembers, maxParticipants, phraseIdeas, scoreHigh, scoreLow, singers, styles } from "./live-data.mjs";

import {startProjection,updateProjection,playProjection,pauseProjection,endProjection} from "./projection.mjs";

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
let effects=false;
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
const waitingTeams = () => teamActive().filter(team=>!team.assigned);
const statusOf = team => ({waiting:"En attente",assigned:"Contraintes tirées",writing:"Écriture",draft:"Paroles à valider",generating:"En génération",done:"Morceau prêt",error:"À vérifier"})[team.work] || "En attente";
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
  return '<span class="timer" data-timer>15 s</span>';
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
const optionArt = {disco:14,rap:0,opera:2,chaabi:11,rock:1,pop:13,fr:0,ar:0,printer:7,coffee:12,astronaut:6,cat:4,security:14,commentary:0,wizard:5,alien:8,chef:10,clock:11,robot:7,penguin:2};
const artwork = (index, classes="") => '<span class="avatar-art '+classes+'" data-art="'+(index??0)+'" aria-hidden="true"></span>';
const robot = (pose="idle", classes="") =>
  '<span class="robot-character '+classes+'" aria-hidden="true"><span class="robot-sprite" data-pose="'+pose+'"></span></span>';
const levels = {waiting:8,assigned:22,writing:42,draft:62,generating:81,done:100,error:24};

function stageHeader(title,description,pose="idle"){
  return '<div class="stage-heading dj-headline"><div><h1>'+safe(title)+'</h1><p>'+safe(description)+'</p></div>'+robot(pose,pose==="dance"?"headline-dj dj-desk":"headline-dj")+'</div>';
}
function leadPlayer(){
  const surface=el.querySelector("section.surface");
  if(!surface||surface.querySelector(".robot-character")||surface.classList.contains("song-ready")||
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
    const status=registration?(team.ready?"Prête à jouer":"S’inscrit"):statusOf(team);
    const level=registration?(team.ready?100:22):(levels[team.work]??8);
    return '<article class="stage-team-card" data-id="'+safe(team.id)+'"><header>'+avatarPortrait(team.avatar)+'<strong>'+safe(team.name)+'</strong></header><progress value="'+level+'" max="100" aria-label="'+safe(status)+'"></progress><small>'+safe(status)+'</small></article>';
  }).join("")+'</div>';
}

function listTeam(team,extra=""){
  return '<div class="tile '+(!team.online?"offline ":"")+(team.released?"released":"")+'">'+avatarPortrait(team.avatar)+'<div><strong>'+safe(team.name)+'</strong><small>'+safe(team.members)+" "+(team.members===1?"personne":"personnes")+" · "+safe(team.released?"Libérée":extra||statusOf(team))+'</small></div></div>';
}
function choicesFor(team){
  const ids=team?.choices;
  if(!ids)return "";
  return '<div class="chips">'+chip(styles.find(s=>s.id===ids.style)?.label||ids.style,"assigned")+chip(languages.find(s=>s.id===ids.language)?.label||ids.language,"assigned")+chip(singers.find(s=>s.id===ids.singer)?.label||ids.singer,"assigned")+chip(ids.phrase,"assigned")+'</div>';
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
function lobby(){
  const teams=teamActive();
  const count=teams.filter(t=>t.ready).length;
  const actions=button("Lancer la roulette","draw",{disabled:teams.length<2 || count!==teams.length})+
    button("Tirage automatique","auto",{kind:"secondary",disabled:teams.length<2});
  return '<section class="stage-board lobby-board">'+stageHeader("À vous de jouer !",count+' équipe'+(count<=1?" prête":"s prêtes")+' · '+state.participants+' / '+state.settings.participants+' participants',"appear")+teamCards(teams,true)+'<div class="stage-dock"><div class="join-sign"><img src="/live-qr.png?origin='+encodeURIComponent(location.origin)+'" width="120" height="120" alt="QR code pour rejoindre sur une tablette"><div class="link-box"><output dir="ltr">'+safe(location.origin+"/jouer")+'</output>'+button("Copier le lien tablettes","copy",{kind:"secondary"})+'</div></div><div class="buttons">'+actions+'</div></div></section>';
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
  if(teamActive().length<2)return display("Une équipe manque à l’appel","Réintégrez une équipe depuis les commandes animateur pour reprendre la partie.");
  if(!count)return display("Tout le monde est passé","Chaque équipe a ses quatre contraintes.",button("Passer au studio","auto"));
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
  const label="Question "+(round.index+1)+" sur 4 · "+target.name;
  const revealing=state.phase==="reveal";
  return '<section class="surface on-air-question"><p class="eyebrow">'+safe(label)+'</p><div class="question-head"><h1>'+safe(round.title)+'</h1>'+(!revealing?readyNode():robot("cheer","robot-result"))+'</div>'+
    (!revealing?timerBar():"")+
    (!revealing&&round.key==="phrase"?'<p class="phrase-guide">Sur vos tablettes, choisissez ou écrivez une phrase. Une réponse sera tirée au sort.</p>':"")+
    '<div id="visual-votes" class="'+(round.options?"chart":"bubbles")+'"></div><div id="winning-choice" hidden></div>'+
    '<div class="buttons">'+(revealing?button(round.index===3?"Valider et continuer":"Question suivante","next",{disabled:!round.options}):'<p class="muted" id="vote-progress"></p>')+'</div></section>';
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
    setText(progress,round.total+" réponse"+(round.total===1?"":"s")+" sur "+voters+" équipe"+(voters===1?"":"s"));
  }
}
function ranking(){
  const rows=state.ranking||[];
  return '<section class="surface podium"><p class="eyebrow">Palmarès</p><h1>Le vote de la salle</h1><div class="rank-list">'+(rows.length?rows.map((row,i)=>'<article class="score-card"><strong>'+(row.average===null?"—":i+1)+'</strong><div><strong class="rank-team">'+avatarPortrait(row.avatar)+safe(row.name)+'</strong><p class="muted">'+row.count+' vote'+(row.count===1?"":"s")+'</p></div><strong class="rank-value">'+(row.average===null?"—":row.average+" / 10")+'</strong></article>').join(""):"<p>Aucun morceau classé.</p>")+'</div>'+(hostView?'<div class="buttons">'+button("Revenir à la playlist","reopenShow",{kind:"secondary"})+'</div>':"")+'</section>';
}
function show(){
  const songs=teamActive().filter(team=>team.tracks);
  const target=findTeam(state.target);
  const row=state.ranking?.find(t=>t.id===state.target);
  const status=state.phase==="rating"?-1:state.phase==="rated"?1:0;
  return '<section class="surface listening"><p class="eyebrow">Place aux chansons</p><div class="question-head"><h1>'+(status===-1?"À vous de voter":status===1?"Vote terminé":"La playlist du live")+'</h1>'+'</div>'+(target?'<p class="lede">'+safe(target.name)+'</p>':"")+
    (status===-1?'<div class="rating-meter"><strong id="rating-tally">'+(row?.count||0)+'</strong><span>votes reçus</span>'+robot("dance","robot-tally")+'</div>':"")+
    '<div class="playlist buttons">'+songs.map(team=>'<button class="tile '+(team.id===state.target?"active":"")+'" data-action="play" data-team="'+team.id+'" '+(status===-1?"disabled":"")+'>'+avatarPortrait(team.avatar)+ '<div><strong>'+safe(team.name)+'</strong><small>'+safe(team.title||"Écouter")+(team.heard?" · déjà lancée":"")+'</small></div></button>').join("")+'</div>'+
    '<div class="buttons">'+(status===-1?button("Clore le vote","closeVote",{kind:"secondary"}):button("Ouvrir le vote","vote",{disabled:!target||state.ratingTargetDone||status===1})+button("Afficher le palmarès","ranking",{kind:"secondary"}))+'</div></section>';
}
function screen(){
  switch(state.phase){
    case "closed":return intro(true);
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
  return '<section class="surface wait compact signup"><p class="eyebrow">Inscriptions</p><h1>Votre groupe</h1><form id="join-form" class="stack"><label>Nom de l’équipe<input dir="auto" name="name" required maxlength="36" placeholder="Les micros ouverts"></label><label>Nombre de participants<input type="number" name="members" min="1" max="'+maxMembers+'" value="4" required inputmode="numeric"></label>'+avatarPicker()+posterPanel({intake:true})+'<div class="buttons"><button class="primary" type="submit">On est prêts</button></div></form></section>';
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
  if(state.phase==="reveal"){
    const choice=round.options?.find(option=>option.id===round.winner)?.label??round.winner;
    return '<section class="surface wait compact"><p class="eyebrow">'+safe("Question "+(round.index+1)+" sur 4")+'</p><h1>'+safe(target.name)+'</h1><p class="reveal">'+safe(choice)+'</p><p class="lede">Le grand écran lance la suite.</p></section>';
  }
  if (target.id===me.id) return '<section class="surface wait compact"><p class="eyebrow">Vous êtes à l’affiche</p><div class="question-head"><h1>Le public décide.</h1>'+readyNode()+'</div>'+timerBar()+'<p class="lede">'+safe(round.title)+'</p></section>';
  const votes = round.mine
    ? '<p class="reveal">Vote reçu</p>'+(round.key==="phrase"?'<p class="lede" dir="auto">'+safe(round.mine)+'</p>':"")
    : round.options
    ? '<div class="option-grid">'+round.options.map(option=>'<button type="button" class="choice" data-action="answer" data-value="'+option.id+'">'+artwork(optionArt[option.id])+safe(option.label)+'</button>').join("")+'</div>'
    : phraseForm(me,round);
  return '<section class="surface wait compact on-air-question"><p class="eyebrow">'+safe("Pour "+target.name+" · "+(round.index+1)+"/4")+'</p><div class="question-head"><h1>'+safe(round.title)+'</h1>'+readyNode()+'</div>'+timerBar()+
    votes+'</section>';
}
// Keep the team's original brief and the validated lyrics separate. Switching
// editors never unmounts a field and the screen title has no click target.
function studioBill(me){
  const {style,language,singer,phrase}=me.choices;
  const values=[styles.find(s=>s.id===style)?.label||style,languages.find(s=>s.id===language)?.label||language,
    singers.find(s=>s.id===singer)?.label||singer];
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
    '<div class="ticket-title"><p class="eyebrow">Les paroles</p><h2 tabindex="-1">Écrivez votre tube</h2></div>'+
    '<fieldset class="studio-mode"><legend>Point de départ</legend>'+
    '<label><input type="radio" name="mode" value="keywords" '+(!lyrics?'checked':'')+'><span>Nos idées</span></label>'+
    '<label><input type="radio" name="mode" value="lyrics" '+(lyrics?'checked':'')+'><span>Nos paroles</span></label></fieldset>'+
    '<label class="studio-copy"><span class="idea-prompt">Une anecdote, des mots-clés…</span>'+
    '<span class="song-prompt">Vos paroles, même incomplètes</span>'+
    '<textarea name="text" rows="4" dir="auto" required maxlength="900" placeholder="Vendredi, on a retrouvé le badge de Samir dans la boîte à gâteaux…">'+safe(brief.text)+'</textarea></label>'+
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
    const versions=me.versions.map((version,i)=>{
      const label=version.lyricsCheck==="checked"?"Paroles concordantes":"Paroles à vérifier";
      return '<article class="version-card"><div><strong>Version '+(i+1)+'</strong><small>'+label+'</small></div><div class="buttons">'+
        button("Écouter · "+shortTime(Math.min(SHOW_SECONDS,version.duration)),"preview",{kind:"secondary",value:version.index})+
        button(me.selected===version.index?"Version choisie":"Choisir",{value:version.index,disabled:me.selected===version.index})+'</div></article>';
    }).join("");
    const release='<div class="release-cover">'+robot("idle","release-robot dj-desk")+'</div>';
    const attribution='<div class="release-title"><p class="eyebrow">'+safe(me.name)+'</p><h1>'+safe(me.title||"Votre chanson")+'</h1>'+choicesFor(me)+'</div>';
    return '<section class="surface wait compact song-ready"><div class="release-header">'+release+attribution+'</div><p class="lede">Quelle version passe sur scène ?</p><div class="version-list">'+versions+'</div><div class="buttons">'+button("Retravailler la chanson","revise",{kind:"secondary"})+'</div></section>';
  }
  const oldError=me.error?.includes("rédaction est indisponible");
  const warning=me.error?'<div class="studio-notice" role="alert">'+safe(oldError&&me.brief?.text?
    "La dernière tentative a échoué. Vos idées sont ici, vous pouvez relancer la rédaction.":me.error)+'</div>':"";
  const draft=me.draft;
  const split=draft?.split??Math.ceil((draft?.verse.length??0)/2);
  const edit=draft?'<form class="stack" id="generate-form">'+
    '<div class="ticket-title"><p class="eyebrow">Avant la mise en musique</p><h2 tabindex="-1">Validez les paroles</h2></div>'+
    '<label>Titre<input required dir="auto" name="title" maxlength="75" value="'+safe(draft.title)+'"></label>'+
    '<label>Couplet 1<textarea dir="auto" required name="verse" rows="4">'+safe(draft.verse.slice(0,split).join("\n"))+'</textarea></label>'+
    '<label>Refrain<textarea dir="auto" required name="chorus" rows="3">'+safe(draft.chorus.join("\n"))+'</textarea></label>'+
    '<label>Couplet 2<textarea dir="auto" required name="verse2" rows="4">'+safe(draft.verse.slice(split).join("\n"))+'</textarea></label>'+
    '<div class="ticket-foot"><button class="primary" type="submit">Valider et générer la chanson</button>'+
    '<button type="button" class="studio-return" data-action="show-brief">Revoir nos idées</button></div></form>':"";
  const restore=me.revising?'<div class="buttons">'+button("Garder les versions précédentes","restore",{kind:"secondary"})+'</div>':"";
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
    (received?'<p class="confirmed-score" role="status">'+safe(me.myScore)+'<small> / 10</small></p><p>Votre note est enregistrée.</p>':
    '<div class="score-grid">'+Array.from({length:11},(_,value)=>'<button type="button" class="score-button" data-action="choose-score" data-value="'+value+'" aria-label="'+value+' sur 10" aria-pressed="false">'+value+'</button>').join("")+'</div><div class="score-labels"><span>0 · '+scoreLow+'</span><span>10 · '+scoreHigh+'</span></div><div class="buttons">'+button("Valider ma note","submit-score",{disabled:true})+'</div>')+
    '</div></dialog>';
}
function participant(){
  const me=state.me;
  if(!me)return registration();
  if(me.released)return display("Équipe libérée","L’animateur peut réintégrer cette tablette. Garde cette page ouverte.",button("Quitter cette équipe","leave",{kind:"secondary"}));
  if(state.phase==="lobby")return display(me.name,me.members+" participant"+(me.members===1?"":"s")+". Attendez le tirage sur le grand écran.",button(me.ready?"Passer en préparation":"On est prêts","ready",{kind:"secondary",value:!me.ready}),me.ready?"Équipe prête":"En préparation");
  if(state.phase==="question"||state.phase==="reveal")return voteQuestion(me);
  if(state.phase==="studio")return studio(me);
  if(state.phase==="rating")return rating(me);
  if(state.phase==="ranking")return ranking();
  if(state.phase==="show"||state.phase==="rated"){
    const target=findTeam(state.target);
    return display(target?.name||"Les chansons arrivent",state.phase==="rated"?"Le vote est clos. Attendez la chanson suivante.":"Écoutez sur le grand écran. Le vote apparaîtra ici quand l’animateur l’ouvrira.","","Écoute du live");
  }
  return display("Regardez le grand écran",state.phase==="spotlight"?"La roulette désigne la prochaine équipe.":"La prochaine équipe va être tirée.","",me.name);
}

function regulation(){
  const teams=state.teams;
  const total=teams.filter(t=>t.online&&!t.released).length;
  const statuses={closed:"Fermée",lobby:"Inscriptions",between:"Entre deux équipes",spotlight:"Roulette",question:"Question ouverte",reveal:"Choix révélé",studio:"Studio",show:"Playlist",rating:"Vote final ouvert",rated:"Vote final clos",ranking:"Palmarès"};
  const ballots=state.round?.key==="phrase"&&state.phase==="question"?state.round.messages.map(item=>'<div class="table-line"><span>'+safe(item.value)+'</span></div>').join(""):"";
  return '<div class="regie-grid"><section class="surface compact"><p class="eyebrow">Régie</p><h1>Le direct</h1><div class="chips">'+chip(statuses[state.phase]||state.phase)+chip(total+" tablette(s) en ligne","assigned")+chip(state.participants+" participant(s)")+'</div>'+
    (state.deadline?'<div class="buttons">'+readyNode()+'</div>'+timerBar():"")+
    '<div class="stack"><p class="muted">L’animateur pilote les étapes depuis le grand écran.</p><a class="secondary" href="/ecran" target="_blank" rel="noopener">Accéder au grand écran</a></div></section>'+
    '<section class="surface"><h2>Réglages de salle</h2><form id="settings-form" class="stack"><label>Nombre maximal de participants<input name="participants" type="number" value="'+state.settings.participants+'" min="2" max="'+maxParticipants+'" required></label><label>Secondes par question<input name="seconds" type="number" value="'+state.settings.seconds+'" min="5" max="90" required></label><div class="buttons"><button class="primary" type="submit">Enregistrer</button></div></form></section>'+
    '<section class="surface"><h2>Équipes et avancement</h2><div class="stack">'+(teams.map(team=>listTeam(team)).join("")||'<p class="muted">Aucune équipe inscrite.</p>')+'</div></section>'+
    '<section class="surface"><h2>Votes</h2><div class="stack">'+(state.round?'<p><strong>'+safe(state.round.title)+'</strong> · '+state.round.total+' réponse(s)</p>':"")+
    (state.round?.options?.map(option=>'<div class="table-line"><span>'+safe(option.icon+" "+option.label)+'</span><strong>'+option.total+'</strong></div>').join("")||"")+ballots+
    ((state.ranking||[]).map(row=>'<div class="table-line"><span>'+safe(row.name)+' · '+row.count+' vote(s)</span><strong>'+(row.average===null?"—":row.average+'/10')+'</strong></div>').join(""))+'</div></section></div>';
}

function screenControls(){
  if(state.phase==="closed")return "";
  const teams=state.teams.map(team=>'<div class="table-line"><span>'+safe(team.name)+'</span>'+button(team.released?"Réintégrer":"Libérer",team.released?"returnTeam":"release",{kind:"secondary",team:team.id})+'</div>').join("");
  const actions=state.phase==="question"?button("Prolonger de 5 s","extend",{kind:"secondary",value:5})+button("Révéler maintenant","closeQuestion",{kind:"secondary"}):"";
  if(!teams&&!actions)return "";
  return '<details class="screen-controls"><summary>Commandes animateur</summary><div class="stack"><div class="stage-directory">'+teams+'</div>'+(actions?'<div class="buttons">'+actions+'</div>':"")+'</div></details>';
}

function signature(){
  if(!state)return "missing";
  if(hostView&&!state.host)return "host-gate";
  if(view==="screen"){
    const round=state.round;
    const teams=state.teams.map(({online,...team})=>team);
    return round?JSON.stringify([state.phase,round.team,round.index,teams.map(team=>[team.id,team.released])]):
      JSON.stringify([state.phase,state.settings.participants,state.target,teams,state.phase==="rating"?null:state.ranking]);
  }
  if(view==="control"){
    const active=document.activeElement;
    if(active?.closest("#settings-form") && /^(INPUT|SELECT)$/.test(active.tagName))return renderKey;
    // Presence heartbeats increment the room revision even when nothing
    // shown in the control room has changed.
    return JSON.stringify([state.phase,state.settings,state.participants,state.round,state.ranking,
      state.teams.map(t=>[t.id,t.name,t.avatar,t.members,t.work,t.released,t.online])]);
  }
  if(view==="team"){
    const {online,...me}=state.me??{};
    return JSON.stringify([state.phase,me,state.round?.index,state.round?.team,state.round?.winner,state.round?.mine,state.target,state.ranking]);
  }
  return "home";
}

function render(){
  const key=signature();
  if(document.body.dataset.phase!==state.phase)document.body.dataset.phase=state.phase;
  const scene=[hostView&&state.host,Boolean(state.me),state.phase,state.round?.team,state.round?.index,state.target,view==="team"?state.me?.work:""].join("/");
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
    if(view==="team"&&state.me&&state.phase==="studio")syncBrief();
    if(view==="team"||view==="screen")leadPlayer();
    if(view==="team"&&!state.me?.released&&(state.phase==="lobby"||state.phase==="studio"&&state.me)){
      if(state.me)el.querySelector("section.surface")?.insertAdjacentHTML("beforeend",posterPanel({photo:state.me.poster}));
      mountPosterPanel(el,{team:state.me,headers,onState:accept});
    }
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
  const tally=$("rating-tally");
  if(tally){
    const score=String(state.ranking?.find(row=>row.id===state.target)?.count??0);
    if(tally.textContent!==score){
      tally.textContent=score;
      if(!matchMedia("(prefers-reduced-motion: reduce)").matches)tally.animate([{scale:".78"},{scale:"1.2"},{scale:"1"}],{duration:390});
    }
  }
  updateVisualVotes();
  clock();
  if(view==="screen"){
    if(state.phase!=="show"&&player.open)closePlayer(true);
    if(state.phase==="show"&&state.target&&!player.open&&state.target!==suppressAutoTarget)openSelected(state.target);
  }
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
  skew=Number(next.time)-Date.now();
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
    await savePendingPoster(headers).catch(()=>notify("L’équipe est inscrite. La photo n’a pas pu être enregistrée."));
    await refresh();
  }
  else accept(result);
}
async function act(kind, data){
  if(waiting)return false;
  waiting=true;
  playEffect("click");
  try{await request(kind,data);return true;}
  catch(error){notify(error.message);playEffect("tick");return false;}
  finally{waiting=false;}
}
function answer(value){
  return act("team",{action:"answer",round:state.round.team,index:state.round.index,value});
}
async function copyJoin(){
  const link=location.origin+"/jouer";
  try{await navigator.clipboard.writeText(link);notify("Lien tablettes copié.");}
  catch{notify(link);}
}
el.addEventListener("input",event=>{
  if(event.target.name==="mode")syncBrief();
  if(event.target.name==="phrase")syncPhraseField(event.target);
});
el.addEventListener("click",async event=>{
  const control=event.target.closest("[data-action]");
  if(!control||control.disabled||waiting)return;
  const {action,team,value}=control.dataset;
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
  if(form.id==="settings-form")return act("host",{action:"settings",participants:Number(data.get("participants")),seconds:Number(data.get("seconds"))});
  if(form.id==="phrase-form")return answer(data.get("phrase"));
  if(form.id==="write-form")return act("team",{action:"write",mode:data.get("mode"),text:data.get("text"),fusion:data.get("fusion"),local:event.submitter?.value==="local"});
  if(form.id==="generate-form")return act("team",{action:"generate",title:data.get("title"),verse:data.get("verse"),verse2:data.get("verse2"),chorus:data.get("chorus")});
});
el.addEventListener("focusout",()=>{if(view==="control")setTimeout(()=>state&&render(),25);});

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
function setUpVisualizer(){
  if(!musicNodes){
    warmAudio();
    if(!audioContext)return;
    try {
      const analyser=audioContext.createAnalyser();
      const gain=audioContext.createGain();
      analyser.fftSize=128;
      analyser.smoothingTimeConstant=.76;
      audioContext.createMediaElementSource(audio).connect(analyser);
      analyser.connect(gain).connect(audioContext.destination);
      musicNodes={analyser,gain,values:new Uint8Array(analyser.frequencyBinCount)};
    }catch{}
  }
  if(!spectrum){
    const bars=Array.from({length:31},(_,index)=>{
      const light=document.createElement("i");
      light.style.backgroundPosition=(index/30*100)+"% center";
      return light;
    });
    $("visualizer").replaceChildren(...bars);
    spectrum=bars;
  }
}

function stopVisualizer(){
  cancelAnimationFrame(visualizerFrame);
  visualizerFrame=undefined;
  if(player.open&&spectrum)for(const bar of spectrum)bar.style.transform="scaleY(.11)";
}
function drawVisualizer(time){
  if(!player.open||audio.paused){stopVisualizer();return;}
  // Track the audio deadline at native frame rate, but sample the spectrum
  // at most 30 times per second, even on high refresh rate tablets.
  updatePosition();
  if(time-lastDraw>=1000/30-1&&musicNodes&&spectrum){
    lastDraw=time;
    musicNodes.analyser.getByteFrequencyData(musicNodes.values);
    spectrum.forEach((bar,i)=>{
      const power=musicNodes.values[Math.floor(i*.9)];
      const scale="scaleY("+Math.max(.12,power/255)+")";
      if(bar.style.transform!==scale)bar.style.transform=scale;
    });
  }
  visualizerFrame=requestAnimationFrame(drawVisualizer);
}

function clearPreviews(){
  for(const url of previews)URL.revokeObjectURL(url);
  previews=[];
}
function showPlayer(team,url,canVote){
  activeTrack={team:team.id,canVote,url,finished:false};
  const projected=view==="screen"&&canVote;
  player.classList.toggle("is-projected",projected);
  player.querySelector(".projection-mascot .robot-sprite").dataset.pose=projected?"dance":"idle";
  if(projected){
    startProjection(state.performance);
    showTeamPoster($("player-poster"),{team,poster:state.teamPosters?.[team.id],headers});
  }else hideTeamPoster($("player-poster"));
  $("player-title").textContent=team.title||"Votre chanson";
  $("player-team").textContent=team.name;
  $("start-rating").hidden=!canVote;
  $("start-rating").disabled=Boolean(state.ratingTargetDone);
  audio.src=url;
  $("pause").textContent="Lecture";
  if(!player.open){player.showModal();$("pause").focus({preventScroll:true});}
  refreshSprites(player);
  setUpVisualizer();
  warmAudio();
  audio.play().catch(error=>{
    if(!player.open||activeTrack?.url!==url||error.name==="AbortError")return;
    $("pause").textContent=error.name==="NotAllowedError"?"Lancer la chanson":"Réessayer";
  });
}
function openSelected(id){
  const team=findTeam(id);
  if(!team?.tracks)return;
  showPlayer(team,"/api/live/audio/"+id+"/selected",true);
}
async function preview(version){
  const me=state.me;
  const track=me?.versions?.find(item=>item.index===version);
  if(!track)return;
  // Unlock Web Audio while the tablet tap is still a trusted gesture.
  warmAudio();
  try{
    const response=await fetch(track.url,{headers:headers(),signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw Error("Cette version est indisponible.");
    clearPreviews();
    const url=URL.createObjectURL(await response.blob());
    if(state.me?.id!==me.id){ URL.revokeObjectURL(url); return; }
    previews.push(url);
    showPlayer(me,url,false);
  }catch(error){notify(error.message);}
}
function closePlayer(silent=false){
  if(activeTrack?.canVote)suppressAutoTarget=activeTrack.team;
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
  if(!silent)$("pause").textContent="Lecture";
}
const playbackEnd=()=>Number.isFinite(audio.duration)?Math.min(SHOW_SECONDS,audio.duration):SHOW_SECONDS;
function updatePosition(){
  const duration=playbackEnd();
  const t=Math.min(duration,audio.currentTime);
  if(musicNodes)musicNodes.gain.gain.value=Math.max(0,Math.min(1,(duration-t)/.85));
  if(player.classList.contains("is-projected"))updateProjection(t);
  if(activeTrack&&!activeTrack.finished&&audio.currentTime>=duration){
    activeTrack.finished=true;
    audio.pause();
    $("pause").textContent="Rejouer";
  }
  const seek=$("seek");
  if(seek.max!==String(duration))seek.max=duration;
  if(Math.abs(seek.valueAsNumber-t)>=.05)seek.value=t;
  setText($("elapsed"),shortTime(t));
  setText($("duration"),shortTime(Math.ceil(duration)));
}
function seekTo(t){
  if(!activeTrack)return;
  const point=Math.max(0,Math.min(playbackEnd(),t));
  activeTrack.finished=point>=playbackEnd();
  audio.currentTime=point;
  if(activeTrack.finished){audio.pause();$("pause").textContent="Rejouer";}
  updatePosition();
}
for(const event of ["loadedmetadata","durationchange","timeupdate","seeked"])audio.addEventListener(event,updatePosition);
audio.addEventListener("playing",()=>{
  if(visualizerFrame===undefined)visualizerFrame=requestAnimationFrame(drawVisualizer);
  $("pause").textContent="Pause";
  player.classList.add("is-playing");
  player.querySelector(".projection-mascot .robot-sprite").dataset.pose="dance";
  if(player.classList.contains("is-projected"))playProjection();
});
audio.addEventListener("pause",()=>{
  stopVisualizer();
  $("pause").textContent=activeTrack?.finished?"Rejouer":"Lecture";
  player.classList.remove("is-playing");
  player.querySelector(".projection-mascot .robot-sprite").dataset.pose="idle";
  pauseProjection();
});
audio.addEventListener("ended",()=>{$("pause").textContent="Rejouer";pauseProjection();});
audio.addEventListener("error",()=>{if(activeTrack&&audio.error)notify("Le lecteur n’a pas pu charger le MP3.");});
$("seek").addEventListener("input",event=>{seekTo(Number(event.target.value));});
$("volume").addEventListener("input",event=>{audio.volume=Number(event.target.value);});
player.addEventListener("cancel",event=>{event.preventDefault();closePlayer();});
player.addEventListener("click",async event=>{
  const control=event.target.closest("[data-control]")?.dataset.control;
  if(control==="close")closePlayer();
  if(control==="pause"){
    warmAudio();
    if(audio.paused){
      if(activeTrack?.finished||audio.ended)seekTo(0);
      audio.play().catch(()=>notify("Lecture indisponible."));
    }else audio.pause();
  }
  if(control==="fullscreen"){
    try{
      if(document.fullscreenElement===player)await document.exitFullscreen();
      else await player.requestFullscreen();
    }catch{notify("Le plein écran est indisponible sur cet appareil.");}
  }
  if(control==="stop"){audio.pause();seekTo(0);}
  if(control==="rewind")seekTo(audio.currentTime-10);
  if(control==="forward"&&Number.isFinite(audio.duration))seekTo(audio.currentTime+10);
  if(control==="vote"){
    audio.pause();
    if(await act("host",{action:"vote"}))closePlayer(true);
  }
});
$("full").addEventListener("click",async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
  catch{notify("Le plein écran est indisponible sur cet appareil.");}
});
soundButton.addEventListener("click",()=>{
  effects=!effects;
  soundButton.setAttribute("aria-pressed",String(effects));
  soundButton.title=effects?"Couper les bruitages":"Activer les bruitages";
  soundButton.setAttribute("aria-label",soundButton.title);
  if(effects){warmAudio();playEffect("open");}
  else for(const clip of Object.values(soundClips))clip.pause();
});
soundButton.hidden=view!=="screen";
soundButton.textContent="FX";
soundButton.classList.add("audio-fx");
soundButton.title="Activer les bruitages";
soundButton.setAttribute("aria-label",soundButton.title);
$("full").hidden=view!=="screen";
document.body.dataset.view=view;
if(view!=="control")mountDisco($("mirror"));
if(view==="screen")setupAmbience({mount:$("stage-mix"),player,getContext:getAudioContext});
if(view==="home"){
  el.innerHTML=home();
  enterScene(el.firstElementChild,"home");
  refreshSprites();
  $("connection").hidden=true;
}else{
  if(hostView&&!roomCode){el.innerHTML=hostGate();renderKey="host-gate";enterScene(el.firstElementChild,"gate");refreshSprites();stage?.refresh(true)}
  refresh();
  let interval;
  function schedulePolls(){
    clearInterval(interval);
    // A background tab still signals presence within the 14-second timeout.
    interval=setInterval(()=>{
      if(!hostView||state?.host||!state)refresh();
    },document.hidden?7200:1200);
  }
  schedulePolls();
  setInterval(()=>state&&clock(),130);
  document.addEventListener("visibilitychange",()=>{
    schedulePolls();
    if(!document.hidden)refresh();
  });
}
