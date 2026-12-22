import {avatars,languages,maxTeams,maxMembers,maxParticipants,questions,safePhrases,styles} from "../public/live-data.mjs";
import {MIN_TRACK_SECONDS, TARGET_TRACK_SECONDS, fitsShow, hasEnoughLyrics, sourceLyrics} from "./lyrics.mjs";

export class InputError extends Error {}
const stateVersion=2;
const minimum=2;
const defaultSettings={participants:120,seconds:30};
const maxCreditJobs=2;
const now=()=>Date.now();
const randomUUID=()=>crypto.randomUUID();
const access=()=>Array.from(crypto.getRandomValues(new Uint8Array(24)),byte=>byte.toString(16).padStart(2,"0")).join("");
function randomInt(max) {
  const values=new Uint32Array(1);
  const limit=2**32-(2**32%max);
  do { crypto.getRandomValues(values); } while(values[0]>=limit);
  return values[0]%max;
}
const pick=values=>values[randomInt(values.length)];

export function newRoom() {
  return { version:stateVersion, id:randomUUID(), rev:0, phase:"closed", settings:{...defaultSettings}, teams:[], round:null, scores:{}, played:[], target:null, deadline:null, changed:now() };
}
export function createEngine(initial,{online=new Map(),music=false,writing=false}={}) {
  let room=initial;
  function save(){room.rev++;room.changed=now();}

// Upgrade a saved four-question room once. Never override a later host setting
// or replay an already completed question when an older client reconnects.
if (room.version === 1) {
  room.version = stateVersion;
  if (room.settings.seconds === 15) {
    room.settings.seconds = defaultSettings.seconds;
    if (room.phase === "question" && room.deadline) room.deadline += (defaultSettings.seconds - 15) * 1000;
  }
  for (const team of room.teams) {
    if (team.choices) delete team.choices.singer;
  }
  if (room.round) {
    delete room.round.singers;
    delete room.round.choices.singer;
    if (room.round.index >= questions.length) finishRound();
  }
  room.rev++;
}

function text(value, max, required = false) {
  if (typeof value !== "string") value = "";
  const clean = value.normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, char => char === "\n" ? "\n" : "").trim();
  if (clean.length > max || (required && !clean)) throw new InputError("Vérifie le texte saisi.");
  return clean;
}
const oneLine = (value, limit, required = false) => text(value, limit, required).replace(/\s+/gu, " ");

function number(value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) throw new InputError("Cette valeur est hors limites.");
  return value;
}
function teamBy(id) { return room.teams.find(team => team.id === id); }
function byToken(token) { return token && room.teams.find(team => team.token === token); }
function issue(message) { throw new InputError(message); }
function must(allowed, message="Cette action n’est pas disponible à cette étape.") { if (!allowed) issue(message); }
function activeTeams() { return room.teams.filter(team => !team.released); }
function participants() { return activeTeams().reduce((count,team)=>count+team.members,0); }
function participantLimit() {
  return Math.min(maxParticipants,room.settings.participants ?? Math.max(participants(),(room.settings.teams??12)*10));
}
function onlineTeam(team) { return now() - (online.get(team.id) || 0) < 14000; }
function pending() { return activeTeams().filter(team => !team.choices); }
function usableTracks(team) {
  if(team.revisionBackup)return [];
  return (team.tracks??[]).flatMap((track,index)=>track.duration>=MIN_TRACK_SECONDS?[{...track,index}]:[]);
}
function chosenTrack(team){return usableTracks(team).find(track=>track.index===team.selected)??usableTracks(team)[0];}
function readySongs() { return activeTeams().filter(team => usableTracks(team).length); }

function publicTeam(team) {
  const tracks=usableTracks(team);
  const work=team.work==="done"&&!tracks.length?"error":team.work;
  return { id:team.id, name:team.name, members:team.members, avatar:team.avatar, ready:team.ready, online:onlineTeam(team), released:team.released, work, assigned:Boolean(team.choices), tracks:tracks.length, selected:chosenTrack(team)?.index, title:team.draft?.title, heard:room.played.includes(team.id), progress:team.progress };
}

function revealQuestion() {
  const round = room.round;
  const question = questions[round.index];
  const ballots = Object.values(round.answers);
  if (question.id === "phrase") {
    round.winner = ballots.length ? pick(ballots) : pick(safePhrases[round.choices.language || "fr"]);
  } else {
    const options = question.options;
    const counts = options.map(option => ballots.filter(optionId => optionId === option.id).length);
    const best = Math.max(...counts);
    round.winner = pick(options.filter((option, i) => counts[i] === best)).id;
  }
  round.choices[question.id] = round.winner;
  room.phase = "reveal";
  room.deadline = null;
  save();
}
function tick() {
  if (room.phase==="question"&&room.deadline&&now()>=room.deadline) revealQuestion();
}
function scoreRows() {
  return readySongs().map(team => {
    const votes = Object.values(room.scores[team.id] || {});
    return {id:team.id,name:team.name,avatar:team.avatar,count:votes.length,average:votes.length ? Math.round(100 * votes.reduce((a,b) => a+b,0) / votes.length)/100 : null};
  }).sort((a,b) => (b.average ?? -1) - (a.average ?? -1) || b.count-a.count || a.name.localeCompare(b.name));
}

function stateFor(host, team) {
  // The sign-up page only needs to detect a new room and open registration.
  // A released tablet keeps polling to see when the host reinstates it.
  if (!host && (!team || team.released)) {
    const state = {id:room.id, rev:room.rev, phase:room.phase, time:now(), teams:[], host:false};
    if (team) state.me = {released:true};
    return state;
  }
  const round = room.round;
  const result = { id:room.id, rev:room.rev, phase:room.phase, time:now(), settings:{participants:participantLimit(),seconds:room.settings.seconds}, participants:participants(), deadline:room.phase==="question"?room.deadline:null, changed:room.changed, teams:room.teams.map(publicTeam), target:room.target, played:room.played, host, ratingTargetDone:Boolean(room.target && Object.hasOwn(room.scores,room.target)) };
  if (round) {
    const question = questions[round.index];
    const votes = Object.values(round.answers);
    const options = question.options?.map(({id,label,icon}) => ({id,label,icon,total:votes.filter(value=>value===id).length}));
    result.round = {
      team:round.team, index:round.index, title:question.title, key:question.id, options,
      winner:round.winner, choices:round.choices, total:votes.length,
      messages:host && question.id === "phrase" ? Object.entries(round.answers).map(([id, value]) => ({ id, value })) : [],
      mine:team && round.answers[team.id],
    };
  }
  if (team) {
    result.me = { ...publicTeam(team), choices:team.choices, draft:team.draft, revising:Boolean(team.revisionBackup), error:team.error??(team.work==="done"&&!usableTracks(team).length?"La version précédente dure moins de 60 secondes. Génère une nouvelle version.":null), myScore:room.target && room.scores[room.target]?.[team.id], versions:usableTracks(team).map(track=>({index:track.index,url:"/api/live/audio/"+team.id+"/"+track.index,duration:track.duration,lyricsCheck:track.lyricsCheck})) };
  }
  if (team && room.phase==="studio" && team.writingContext) {
    // The brief is private to its author, even if a previous job has failed.
    result.me.brief={text:team.writingContext, mode:team.writingMode??"keywords", fusion:team.writingFusion??""};
  }
  if (host || room.phase === "ranking") result.ranking = scoreRows();
  if (host) {
    result.teamErrors = Object.fromEntries(room.teams.filter(t=>t.error).map(t=>[t.id,t.error]));
    result.music = music;
    result.writing = writing;
    const current=room.target&&teamBy(room.target);
    const track=current&&chosenTrack(current);
    if (track&&current.draft) result.performance={lines:performanceLines(current.draft),cues:track.cues??[]};
  }
  return result;
}

function finishRound() {
  const selected = teamBy(room.round.team);
  if (selected) { selected.choices = room.round.choices; selected.work = "assigned"; }
  room.round = null;
  room.deadline = null;
  room.phase = pending().length ? "between" : "studio";
}

function openQuestion() {
  room.round.answers = {};
  room.round.winner = null;
  room.phase = "question";
  room.deadline = now() + room.settings.seconds * 1000;
  save();
}

function autoAssign(team) {
  const language = pick(languages).id;
  team.choices = { style:pick(styles).id, phrase:pick(safePhrases[language]), language };
  team.work = "assigned";
}

function hostAction(action, body, panel="screen") {
  if(panel==="control")must(action==="settings"||action==="reset","Les étapes du jeu se pilotent sur le grand écran.");
  switch (action) {
    case "settings": {
      const capacity=number(body.participants,minimum,maxParticipants);
      must(capacity>=participants(),"La capacité est inférieure au nombre de participants déjà inscrits.");
      room.settings={participants:capacity,seconds:number(body.seconds,5,90)};
      break;
    }
    case "open": must(room.phase === "closed"); room.phase = "lobby"; break;
    case "reset": {
      must(body.confirm === true,"Confirme la remise à zéro.");
      must(body.roomId===room.id,"La salle a déjà été réinitialisée. Actualise la page pour rejoindre la nouvelle partie.");
      const settings={participants:participantLimit(),seconds:room.settings.seconds};
      room = {...newRoom(),settings};
      online.clear();
      break;
    }
    case "draw": {
      must(["lobby","between"].includes(room.phase));
      must(activeTeams().length >= minimum,"Inscris au moins deux équipes.");
      must(activeTeams().every(team=>team.ready),"Toutes les équipes inscrites doivent être prêtes.");
      must(pending().length,"Toutes les équipes ont déjà leurs contraintes.");
      const selected = pick(pending());
      room.round = {team:selected.id,index:0,answers:{},winner:null,choices:{}};
      room.phase = "spotlight";
      break;
    }
    case "next": {
      if (room.phase === "spotlight") return openQuestion();
      must(room.phase === "reveal", "Attends la fin du vote avant de passer à la question suivante.");
      if (room.round.index < questions.length-1) {
        room.round.index++;
        return openQuestion();
      }
      finishRound();
      break;
    }
    case "auto": {
      must(["lobby","between","spotlight"].includes(room.phase));
      must(activeTeams().length >= minimum,"Inscris au moins deux équipes.");
      for (const team of pending()) autoAssign(team);
      room.round = null;
      room.phase = "studio";
      break;
    }
    case "extend": {
      must(room.phase==="question"&&room.deadline);
      room.deadline += number(body.seconds,5,30)*1000;
      break;
    }
    case "closeQuestion": must(room.phase === "question"); return revealQuestion();
    case "hidePhrase": must(room.phase === "question" && questions[room.round.index].id === "phrase"); delete room.round.answers[body.team]; break;
    case "release": {
      const team = teamBy(body.team);
      must(team && !team.released,"Cette équipe est déjà libérée.");
      must(body.confirm === true,"Confirme la libération de l’équipe.");
      team.released = true;
      if (room.round?.team === team.id) {
        room.round = null;
        room.deadline = null;
        room.phase = pending().length ? "between" : "studio";
      } else if (room.round) delete room.round.answers[team.id];
      if (room.target === team.id) {
        room.target = null;
        room.deadline = null;
        room.phase = "show";
      }
      break;
    }
    case "returnTeam": {
      const team = teamBy(body.team);
      must(team?.released,"Cette équipe est déjà active.");
      must(activeTeams().length<maxTeams&&participants()+team.members<=participantLimit(),"La salle est complète.");
      team.released = false;
      if (["studio","show","rated","rating","ranking"].includes(room.phase)&&!team.choices) autoAssign(team);
      break;
    }
    case "show": must(["studio","show","rated"].includes(room.phase) && readySongs().length,"Attends au moins une chanson prête."); room.phase = "show"; room.target = null; break;
    case "play": {
      must(["show","rated"].includes(room.phase));
      const team = teamBy(body.team);
      must(team&&!team.released&&usableTracks(team).length,"Cette chanson n’est pas prête.");
      room.phase = "show"; room.target = team.id;
      if (!room.played.includes(team.id)) room.played.push(team.id);
      break;
    }
    case "vote": {
      must(room.phase==="show" && room.target,"Sélectionne une chanson à écouter.");
      must(!Object.hasOwn(room.scores,room.target),"Cette chanson a déjà été soumise au vote.");
      room.scores[room.target] = {};
      room.phase = "rating"; room.deadline = null;
      break;
    }
    case "closeVote": must(room.phase === "rating"); room.phase = "rated"; room.deadline = null; break;
    case "ranking": must(["show","rated"].includes(room.phase)); room.phase = "ranking"; room.deadline = null; break;
    case "reopenShow": must(room.phase === "ranking"); room.phase = "show"; room.target = null; break;
    default: issue("Action de régie inconnue.");
  }
  save();
}

function join(body) {
  must(room.phase==="lobby","Les inscriptions ne sont pas ouvertes.");
  const members=number(body.members,1,maxMembers);
  must(activeTeams().length<maxTeams,"Les "+maxTeams+" places d’équipe sont déjà prises.");
  must(participants()+members<=participantLimit(),"La salle n’a pas assez de places pour cette équipe.");
  const name = oneLine(body.name,36,true);
  must(!activeTeams().some(team=>team.name.toLocaleLowerCase()===name.toLocaleLowerCase()),"Ce nom est déjà utilisé.");
  const avatar=number(body.avatar,0,avatars.length-1);
  const team={id:randomUUID(),token:access(),name,avatar,members,ready:true,released:false,work:"waiting"};
  room.teams.push(team);
  online.set(team.id,now());
  save();
  return team.token;
}

function choices(team) {
  return {
    style:styles.find(option=>option.id===team.choices.style),
    language:languages.find(option=>option.id===team.choices.language),
    phrase:team.choices.phrase,
  };
}
function lyricLines(value) {
  return text(value,900,true).split("\n").map(line=>line.trim()).filter(Boolean);
}
function normalizeDraft(team, title, verse, chorus, fusion, split) {
  if (!Array.isArray(verse) || !Array.isArray(chorus)) issue("Il faut un couplet et un refrain.");
  const validate = lines => lines.map(line=>oneLine(line,130,true));
  const cleanVerse = validate(verse);
  const cleanChorus = validate(chorus);
  must(cleanVerse.length>=1 && cleanVerse.length<=12 && cleanChorus.length>=1 && cleanChorus.length<=8,"Prévois jusqu’à 12 lignes de couplet et 8 lignes de refrain.");
  const settings=choices(team);
  must(cleanChorus.some(line=>line.includes(settings.phrase)),"Garde exactement le mot ou la phrase imposée dans le refrain.");
  must([...cleanVerse,...cleanChorus].join(" ").split(/\s+/u).length<=260,"Limite le couplet et le refrain à 260 mots au total.");
  must([...cleanVerse,...cleanChorus].every(line=>!/[[\]{}]/u.test(line)),"Les indications scéniques doivent rester hors des paroles.");
  return { title:oneLine(title,75,true),verse:cleanVerse,chorus:cleanChorus,fusion:oneLine(fusion,80),split:Number.isInteger(split)&&split>0&&split<verse.length?split:Math.ceil(verse.length/2) };
}
function performanceLines(draft) {
  const split=draft.split??Math.ceil(draft.verse.length/2);
  return [...draft.verse.slice(0,split),...draft.chorus,...draft.verse.slice(split),...draft.chorus];
}
function arrangement(team,draft) {
  const settings=choices(team);
  const extra=styles.find(option=>option.id===draft.fusion);
  const refrain=draft.chorus.join("\n");
  return {
    title:draft.title,
    style:[settings.style.sound,extra&&extra.id!==settings.style.id?"with touches of "+extra.sound:"",settings.language.sound,"punchy original song, "+TARGET_TRACK_SECONDS+" seconds, lead vocal clearly intelligible and upfront from the first beat, no spoken introduction, custom lyrics must be sung verbatim in the specified language and order, no ad-libs or extra lyrics, perform both verses and the chorus without skipping lines, final chorus finishes before 58 seconds, then play a clean instrumental outro to reach the requested length"].filter(Boolean).join(", "),
    lyrics:["[Verse 1]\n"+draft.verse.slice(0,draft.split).join("\n"),"[Chorus]\n"+refrain,"[Verse 2]\n"+draft.verse.slice(draft.split).join("\n"),"[Final Chorus]\n"+refrain].join("\n\n"),
  };
}
function queueLyrics(team,input){
  must(writing,"La rédaction assistée est indisponible. Saisis des paroles complètes ou réessaie.");
  must(activeTeams().filter(item=>item.work==="writing").length<8,"Plusieurs brouillons sont en cours. Réessaie dans un instant.");
  team.work="writing";
  team.error=null;
  team.progress="Rédaction de votre chanson…";
  team.job={id:randomUUID(),type:"lyrics",stage:"new",input,next:now(),created:now()};
}

function handleTeam(action, team, body) {
  must(team&&!team.released,"Cette tablette n’est pas associée à une équipe active.");
  if (action==="answer") {
    must(room.phase==="question" && now()<room.deadline && room.round.team!==team.id,"Le vote est fermé ou concerne ton équipe.");
    must(body.index===room.round.index && body.round===room.round.team,"Cette question a changé.");
    must(!Object.hasOwn(room.round.answers,team.id),"Ton vote a déjà été reçu.");
    const question=questions[room.round.index];
    let value=body.value;
    if (question.id==="phrase") {
      value=oneLine(value,72,true);
      must(!/[[\]{}]|(?:https?:|www\.)/iu.test(value),"Entre uniquement un mot ou une phrase à chanter.");
    } else must(question.options.some(option=>option.id===value),"Choix non reconnu.");
    room.round.answers[team.id]=value;
  } else if (action==="rate") {
    must(room.phase==="rating"&&room.target!==team.id&&body.target===room.target,"Ce vote est fermé ou concerne ton équipe.");
    must(!Object.hasOwn(room.scores[room.target],team.id),"Ton vote a déjà été reçu.");
    room.scores[room.target][team.id]=number(body.value,0,10);
  } else if (action==="ready") {
    must(room.phase==="lobby");
    team.ready=body.ready===true;
  } else if (action==="revise") {
    must(room.phase==="studio"&&team.work==="done"&&usableTracks(team).length,"Cette chanson peut être retravaillée uniquement au studio.");
    team.revisionBackup={draft:team.draft,context:team.writingContext,mode:team.writingMode,fusion:team.writingFusion};
    team.work="draft";
    team.error=null;
  } else if (action==="restore") {
    must(room.phase==="studio"&&team.revisionBackup&&!team.job,"Attends la fin de la rédaction ou de la génération.");
    team.draft=team.revisionBackup.draft;
    team.writingContext=team.revisionBackup.context;
    team.writingMode=team.revisionBackup.mode;
    team.writingFusion=team.revisionBackup.fusion;
    team.work="done";
    team.error=null;
    delete team.revisionBackup;
  } else if (action==="write") {
    must(team.choices&&room.phase==="studio","Le studio n’est pas encore ouvert.");
    must(!["generating","writing"].includes(team.work)&&!usableTracks(team).length,"Une création est déjà en cours ou prête.");
    const input={text:text(body.text,900,true),mode:body.mode==="lyrics"?"lyrics":"keywords",fusion:oneLine(body.fusion,80)};
    team.error=null;
    team.writingContext=input.text;
    team.writingMode=input.mode;
    team.writingFusion=input.fusion;
    if (input.mode==="lyrics"){
      const written=sourceLyrics(input.text);
      if (written.verse.length&&written.chorus.length&&
          (body.local===true||hasEnoughLyrics(written.verse,written.chorus))&&
          written.chorus.some(line=>line.includes(team.choices.phrase))){
        team.draft=normalizeDraft(team,team.name,written.verse,written.chorus,input.fusion);
        team.work="draft";
      }else queueLyrics(team,input);
    }else queueLyrics(team,input);
  } else if (action==="generate") {
    must(team.choices&&room.phase==="studio","Le studio n’est pas ouvert.");
    must(team.draft&&!["generating","writing"].includes(team.work)&&!usableTracks(team).length,"Valide le brouillon avant de lancer la chanson.");
    const verse1=lyricLines(body.verse);
    const verse2=body.verse2===undefined?null:lyricLines(body.verse2);
    const draft={title:oneLine(body.title,75,true),verse:verse2?[...verse1,...verse2]:verse1,chorus:lyricLines(body.chorus),fusion:team.draft.fusion};
    if(!hasEnoughLyrics(draft.verse,draft.chorus)||!fitsShow(draft.verse,draft.chorus)){
      queueLyrics(team,{text:team.writingContext??"",mode:"lyrics",fusion:draft.fusion,edited:draft});
      save();
      return;
    }
    must(activeTeams().filter(item=>item.work==="generating").length<maxCreditJobs,"Deux chansons sont déjà en génération. Réessaie dans un instant.");
    must(music,"La clé Kie.ai doit être configurée côté serveur.");
    const approved=normalizeDraft(team,draft.title,draft.verse,draft.chorus,draft.fusion,verse2?verse1.length:team.draft.split);
    team.draft=approved;
    team.work="generating";team.error=null;team.progress="Envoi des paroles…";
    team.job={
      id:randomUUID(),type:"music",stage:"new",request:arrangement(team,approved),
      expectedLyrics:{verse1:approved.verse.slice(0,approved.split),verse2:approved.verse.slice(approved.split),chorus:approved.chorus,phrase:team.choices.phrase},
      next:now(),created:now(),
    };
  } else if (action==="select") {
    must(room.phase==="studio"&&usableTracks(team).some(track=>track.index===body.version),"Cette version ne peut pas être sélectionnée.");
    team.selected=body.version;
  } else issue("Action tablette inconnue.");
  save();
}

return { get room(){return room;}, save,tick,byToken,teamBy,stateFor,hostAction,join,handleTeam,choices,normalizeDraft,chosenTrack };
}
