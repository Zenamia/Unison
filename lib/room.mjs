import {soundCheck, reactionKeys, applause, trophies} from "./show.mjs";
import {avatars,languages,launchStatus,minTeams,maxTeams,maxMembers,maxParticipants,questions,safePhrases,styles,suspenseMs} from "../public/live-data.mjs";
import {SHOW_SECONDS, TARGET_TRACK_SECONDS, needsWriting, sourceLyrics} from "./lyrics.mjs";

export class InputError extends Error {}
export const creditError="Le compte Kie.ai n’a pas assez de crédits.";
export const musicMessages={
  generating:"Votre chanson prend vie…",
  mismatch:"Les paroles chantées diffèrent du texte validé. Vos paroles sont sauvegardées.",
};
// Active rooms can still contain old provider-specific status messages.
// Only translate system feedback, never a title, team name or lyric.
const isOldShortTake=message=>/moins de 60 secondes/i.test(message);
function musicFeedback(message){
  if(isOldShortTake(message))return "Votre brouillon est conservé. Unisson enrichira les paroles à la prochaine validation.";
  if(!message||!/\bsuno\b/i.test(message))return message;
  if(message.includes("compose et chante"))return musicMessages.generating;
  if(message.includes("paroles validées"))return musicMessages.mismatch;
  return "La production musicale a rencontré un problème. Prévenez la régie.";
}
export function pausedMusic(room,job){
  return Boolean(room.musicPaused&&job?.type==="music"&&
    (job.stage==="queued"||job.stage==="new"||job.pausedAt!=null));
}
const stateVersion=2;
const defaultSettings={expectedTeams:null,seconds:30};
const maxCreditJobs=2;
const maxWriters=8;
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
// Old rooms stored a headcount limit. Never interpret it as an expected
// group count. The next settings save or reset will drop that old field.
function settingsForRoom() {
  return {expectedTeams:room.settings.expectedTeams??null,seconds:room.settings.seconds};
}
function onlineTeam(team,at=now()) { return at - (online.get(team.id) || 0) < 14000; }
function launchRoster(body){
  // Check again inside the room transaction, with the same timestamp for
  // the attendance check and the draw. Never trust a browser's count alone.
  const at=now();
  const teams=activeTeams().map(team=>({id:team.id,online:onlineTeam(team,at),assigned:Boolean(team.choices)}));
  const status=launchStatus(teams,room.settings.expectedTeams);
  must(status.connected>=minTeams,"Il faut au moins deux équipes connectées pour lancer la roulette.");
  if(room.phase==="lobby"&&status.confirm){
    must(body.confirm===true&&body.connected===status.connected&&body.expectedTeams===status.expected,
      "Seules "+status.connected+" équipes sur "+status.expected+" sont connectées. Confirme le lancement.");
  }
  return teams.filter(t=>t.online&&!t.assigned).map(t=>t.id);
}
function pending() { return activeTeams().filter(team => !team.choices); }
function usableTracks(team) {
  if(team.revisionBackup)return [];
  return (team.tracks??[]).flatMap((track,index)=>Number.isFinite(track.duration)&&track.duration>0?[{...track,index}]:[]);
}
function chosenTrack(team){return usableTracks(team).find(track=>track.index===team.selected)??usableTracks(team)[0];}
function readySongs() { return activeTeams().filter(team => usableTracks(team).length); }

function publicTeam(team) {
  const tracks=usableTracks(team);
  const work=team.work==="done"&&!tracks.length?"error":team.work;
  const paused=pausedMusic(room,team.job);
  return { id:team.id, name:team.name, members:team.members, avatar:team.avatar, ready:team.ready, online:onlineTeam(team), released:team.released, work, assigned:Boolean(team.choices), tracks:tracks.length, selected:chosenTrack(team)?.index, trackVersion:chosenTrack(team)?.size, title:team.draft?.title, heard:room.played.includes(team.id),
    progress:paused?"Votre demande est enregistrée. La production est en pause. Vous n’avez rien à relancer.":musicFeedback(team.progress),
    queued:paused||team.job?.stage==="queued", musicHold:Boolean(team.musicHold) };
}

function revealQuestion() {
  const round = room.round;
  const question = questions[round.index];
  const ballots = Object.values(round.answers);
  if (question.id === "phrase") {
    const winner=ballots.length?pick(Object.entries(round.answers)):null;
    round.winner=winner?.[1]??pick(safePhrases[round.choices.language || "fr"]);
    if(winner)teamBy(round.team).lyricPartner=winner[0];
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
    if (room.phase==="soundcheck")state.check=soundCheck(room);
    if(room.warmup&&["closed","soundcheck"].includes(room.phase))state.warmup=room.warmup;
    return state;
  }
  const round = room.round;
  const result = { id:room.id, rev:room.rev, phase:room.phase, time:now(), settings:settingsForRoom(), participants:participants(), deadline:room.phase==="question"?room.deadline:null, changed:room.changed, teams:room.teams.map(publicTeam), target:room.target, played:room.played, host, ratingTargetDone:Boolean(room.target && Object.hasOwn(room.scores,room.target)) };
  if (room.phase==="soundcheck"||room.phase==="closed"){
    result.check=soundCheck(room);result.warmup=room.warmup;
  }
  if (room.phase==="show"&&room.target) {
    result.performanceId=room.performanceId;
    if(host)result.reactions=applause(room,room.target);
    if(team)result.myReactions=room.audience?.[room.target]?.[team.id]??[];
  }
  if(room.phase==="awards"){
    const award=room.awards[room.ceremonyIndex];
    const revealAt=room.revealAt??0;
    const pending=result.time<revealAt;
    // The stage can schedule the result to the audio sample. Tablets only
    // receive the winners after the deadline, even when reconnecting.
    result.ceremony={index:room.ceremonyIndex,total:room.awards.length,place:award?.place,revealAt};
    if(!pending||host)result.ceremony.award=award;
    if(pending&&!host){result.target=null;result.ratingTargetDone=false;}
    if(host)result.ceremony.next=room.awards[room.ceremonyIndex+1]?.label;
  }
  if(room.phase==="ranking")result.distinctions=room.distinctions??[];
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
    if(room.phase==="spotlight"&&round.pool)result.round.pool=round.pool;
  }
  if (team) {
    result.me = { ...publicTeam(team), choices:team.choices, draft:team.draft, revising:Boolean(team.revisionBackup), error:isOldShortTake(team.error)?null:musicFeedback(team.error)??(team.work==="done"&&!usableTracks(team).length?"Aucune piste disponible. Vos paroles sont conservées.":null), myScore:room.target && room.scores[room.target]?.[team.id], versions:usableTracks(team).map(track=>({index:track.index,url:"/api/live/audio/"+team.id+"/"+track.index,duration:track.duration,lyricsCheck:track.lyricsCheck})) };
    // Only the host needs to see billing, access and provider diagnostics.
    if(/\bKie\b/i.test(team.error))result.me.error="Vos paroles sont enregistrées. Attendez le signal de la régie avant de relancer la chanson.";
  }
  if(team&&team.story){
    result.me.story=team.story;
    if(!team.writingContext)result.me.brief={text:team.story.filter(Boolean).join("\n"),mode:"keywords"};
  }
  if (team && studioOpen(team) && team.writingContext) {
    // The brief is private to its author, even if a previous job has failed.
    result.me.brief={text:team.writingContext, mode:team.writingMode??"keywords", fusion:team.writingFusion??""};
  }
  if (host || room.phase === "ranking") result.ranking = scoreRows();
  if (host) {
    result.teamErrors = Object.fromEntries(room.teams.filter(t=>t.error).map(t=>[t.id,musicFeedback(t.error)]));
    result.music = music;
    result.musicPaused = Boolean(room.musicPaused);
    result.writing = writing;
    // The podium can replay each tied team's own lyrics without changing the room target.
    for(const id of result.ceremony?.award?.ids??(room.target?[room.target]:[])){
      const current=teamBy(id);
      const track=current&&chosenTrack(current);
      if(!track||!current.draft)continue;
      const performance={lines:performanceLines(current.draft),cues:track.cues??[]};
      if(track.duration<SHOW_SECONDS)performance.vocalSeconds=track.duration;
      if(id===room.target)result.performance=performance;
      else (result.ceremony.performances??={})[id]=performance;
    }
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
  if(panel==="control")must(["settings","reset","unlockMusic","resumeMusic"].includes(action),"Les étapes du jeu se pilotent sur le grand écran.");
  switch (action) {
    case "settings": {
      const expected=body.expectedTeams===undefined?room.settings.expectedTeams:body.expectedTeams;
      room.settings={
        expectedTeams:expected==null?null:number(expected,minTeams,maxTeams),
        seconds:number(body.seconds,5,90),
      };
      break;
    }
    case "welcome":
      must(room.phase==="lobby");
      room.warmup=randomUUID();
      room.phase="closed";
      break;
    case "startSound":
      must(room.phase==="closed");
      room.goal=Math.max(1,Object.keys(room.pads??{}).length)*4;
      room.phase="soundcheck";break;
    case "open":
      must(["closed","soundcheck"].includes(room.phase));
      delete room.pads;delete room.goal;
      room.phase="lobby";break;
    case "reset": {
      must(body.confirm === true,"Confirme la remise à zéro.");
      must(body.roomId===room.id,"La salle a déjà été réinitialisée. Actualise la page pour rejoindre la nouvelle partie.");
      const settings=settingsForRoom();
      room = {...newRoom(),settings};
      online.clear();
      break;
    }
    case "draw": {
      must(["lobby","between"].includes(room.phase));
      const pool=launchRoster(body);
      must(pool.length,"Aucune équipe connectée ne reste à tirer. Attendez une reconnexion ou utilisez le tirage automatique.");
      room.round = {team:pick(pool),pool,index:0,answers:{},winner:null,choices:{}};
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
      if(room.phase==="lobby")launchRoster(body);
      else must(activeTeams().length>=minTeams,"Inscris au moins deux équipes.");
      // Once the game has begun, the host can finish assigning constraints
      // even when the only remaining tablets have temporarily lost signal.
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
    case "resumeMusic": {
      must(panel==="control"&&room.musicPaused&&body.confirm===true,"Confirme la reprise depuis la régie.");
      for(const {job} of room.teams){
        if(!pausedMusic(room,job)||job.pausedAt==null)continue;
        // Exclude the manual pause from the deadline of an accepted task.
        if(job.created!=null)job.created+=Math.max(0,now()-job.pausedAt);
        delete job.pausedAt;
        job.next=now();
      }
      delete room.musicPaused;
      advanceJobs();
      break;
    }
    case "unlockMusic": {
      const team=teamBy(body.team);
      must(team?.musicHold&&!team.job&&body.confirm===true,"Vérifie d’abord l’historique de génération.");
      delete team.musicHold;
      team.error=null;
      team.work=team.draft?"draft":"assigned";
      break;
    }
    case "release": {
      const team = teamBy(body.team);
      must(team && !team.released,"Cette équipe est déjà libérée.");
      must(body.confirm === true,"Confirme la libération de l’équipe.");
      team.released = true;
      // Cancel unsubmitted work. A paid request already sent must keep its
      // place until settled, even if the team leaves and returns meanwhile.
      if(team.job && ["queued","new"].includes(team.job.stage)){
        delete team.job;
        team.progress=null;
        team.work=team.draft?"draft":"assigned";
        advanceJobs();
      }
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
      must(activeTeams().length<maxTeams,"La salle est complète.");
      team.released = false;
      if (["studio","show","rated","rating","ranking"].includes(room.phase)&&!team.choices) autoAssign(team);
      break;
    }
    case "show": must(["studio","show","rated"].includes(room.phase) && readySongs().length,"Attends au moins une chanson prête."); room.phase = "show"; room.target = null; break;
    case "play": {
      must(["show","rated"].includes(room.phase));
      const team = teamBy(body.team);
      must(team&&!team.released&&usableTracks(team).length,"Cette chanson n’est pas prête.");
      room.phase = "show"; room.target = team.id; room.performanceId=randomUUID();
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
    case "awards": {
      must(["show","rated"].includes(room.phase));
      const results=trophies(room,scoreRows());
      room.awards=results.filter(item=>item.place);
      room.distinctions=results.filter(item=>item.key);
      room.revealAt=0;
      room.ceremonyIndex=-1;
      room.phase=room.awards.length?"awards":"ranking";
      room.target=null;
      break;
    }
    case "revealPrize":
      must(room.phase==="awards"&&body.index===room.ceremonyIndex);
      must(!room.revealAt||now()>=room.revealAt,"La révélation est en cours.");
      if(++room.ceremonyIndex>=room.awards.length)room.phase="ranking";
      else {
        const award=room.awards[room.ceremonyIndex];
        room.target=award.ids[0];
        room.revealAt=now()+(suspenseMs[award.place]??0);
      }
      break;
    case "ranking": must(["show","rated"].includes(room.phase)); room.phase = "ranking"; room.deadline = null; break;
    case "reopenShow": must(["ranking","awards"].includes(room.phase)); room.phase = "show"; room.target = null; break;
    default: issue("Action de régie inconnue.");
  }
  save();
}

function join(body) {
  must(room.phase==="lobby","Les inscriptions ne sont pas ouvertes.");
  const members=number(body.members,1,maxMembers);
  must(activeTeams().length<maxTeams,"Les "+maxTeams+" places d’équipe sont déjà prises.");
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
  return text(value,900).split("\n").map(line=>line.trim()).filter(Boolean);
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
    style:[settings.style.sound,extra&&extra.id!==settings.style.id?"with touches of "+extra.sound:"",settings.language.sound,"punchy original song, "+TARGET_TRACK_SECONDS+" seconds, lead vocal clearly intelligible and upfront from the first beat, no spoken introduction, custom lyrics must be sung verbatim in the specified language and order, no ad-libs or extra lyrics, perform both verses and the chorus without skipping lines, pace the verses and both choruses across one full minute, sing the final hook at the one-minute mark, then resolve naturally"].filter(Boolean).join(", "),
    lyrics:["[Verse 1]\n"+draft.verse.slice(0,draft.split).join("\n"),"[Chorus]\n"+refrain,"[Verse 2]\n"+draft.verse.slice(draft.split).join("\n"),"[Final Chorus]\n"+refrain].join("\n\n"),
  };
}
function studioOpen(team){
  return ["studio","show","rating","rated"].includes(room.phase) &&
    team.id!==room.target && !room.played.includes(team.id) && !Object.hasOwn(room.scores,team.id);
}

// Each approval gets the room's monotonically increasing revision, even
// when 30 writes share the same millisecond and database transaction.
// Promote in the same transaction that enqueues, releases or finishes a job.
function advanceJobs(){
  const jobs=room.teams.filter(team=>team.job);
  for(const type of ["music","lyrics"]){
    if(type==="music"&&room.musicPaused)continue;
    const items=jobs.filter(team=>team.job.type===type);
    const active=items.filter(team=>team.job.stage!=="queued");
    // A completed half of a pair does not open a slot in that batch.
    if(type==="music"&&active.some(team=>team.job.paired))continue;
    const capacity=type==="music"?maxCreditJobs:maxWriters;
    // Completion after approval reserves the original place in the music FIFO.
    const firstWritingTicket=type==="music"?Math.min(Infinity,...jobs
      .filter(t=>!t.released&&t.job.type==="lyrics"&&t.job.input?.approved)
      .map(t=>t.job.ticket)):Infinity;
    const pending=items.filter(team=>team.job.stage==="queued"&&!team.released&&team.job.ticket<firstWritingTicket)
      .sort((a,b)=>a.job.ticket-b.job.ticket);
    for(const team of pending.slice(0,Math.max(0,capacity-active.length))){
      const job=team.job;
      if(type==="music"){
        const draft=team.draft;
        job.request=arrangement(team,draft);
        job.expectedLyrics={verse1:draft.verse.slice(0,draft.split),verse2:draft.verse.slice(draft.split),chorus:draft.chorus,phrase:team.choices.phrase};
      }
      job.stage="new";
      job.next=now();
      active.push(team);
    }
    if(type==="music"&&active.length>=capacity)for(const team of active)team.job.paired=true;
  }
}
function queueMusic(team,draft,ticket){
  team.draft=draft;
  team.work="generating";
  team.error=null;
  team.progress="Demande enregistrée. On s’occupe de votre chanson.";
  team.job={id:randomUUID(),type:"music",stage:"queued",ticket};
  advanceJobs();
}
function queueLyrics(team,input){
  team.work="writing";
  team.error=null;
  team.progress=input.approved?"On complète vos paroles avant la mise en musique…":"Rédaction de votre chanson…";
  team.job={id:randomUUID(),type:"lyrics",stage:"queued",ticket:room.rev,input};
  advanceJobs();
}
function finishLyrics(team,draft){
  const {input,ticket}=team.job;
  // Only the final explicit approval can start a paid production. A preview
  // always stays editable, even if the writing service supplied every line.
  if(input.approved&&!team.released&&studioOpen(team)){
    queueMusic(team,draft,ticket);
  }else{
    team.draft=draft;
    team.work="draft";
    team.error=null;
    team.progress=null;
    delete team.job;
    advanceJobs();
  }
  save();
}

function handleTeam(action, team, body) {
  if(action==="soundcheck"){
    must(body.room===room.id&&body.warmup===room.warmup&&["closed","soundcheck"].includes(room.phase));
    must(typeof body.pad==="string"&&/^[0-9a-f-]{36}$/.test(body.pad));
    const count=number(body.hits,0,4);
    must(!count||room.phase==="soundcheck");
    const previous=room.pads?.[body.pad];
    if(previous>=count)return;
    must(previous!==undefined||Object.keys(room.pads??{}).length<maxParticipants);
    (room.pads??={})[body.pad]=count;
    return save();
  }
  must(team&&!team.released,"Cette tablette n’est pas associée à une équipe active.");
  if(action==="mission"){
    must(team.id===room.round?.team||team.choices&&!team.writingContext);
    must(body.team===team.id&&Array.isArray(body.lines)&&body.lines.length===3);
    const lines=body.lines.map(line=>oneLine(line,240));
    team.story=lines;
  }else if(action==="react"){
    must(room.phase==="show"&&room.target&&room.performanceId&&room.target===body.target&&room.performanceId===body.performanceId);
    must(team.id!==room.target&&reactionKeys.includes(body.value));
    const byTeam=((room.audience??={})[room.target]??={});
    const reactions=(byTeam[team.id]??=[]);
    if(reactions.includes(body.value))return;
    reactions.push(body.value);
  }else if (action==="answer") {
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
    must(studioOpen(team)&&team.work==="done"&&usableTracks(team).length,"Une chanson déjà diffusée ne peut plus être modifiée.");
    team.revisionBackup={draft:team.draft,context:team.writingContext,mode:team.writingMode,fusion:team.writingFusion};
    team.work="draft";
    team.error=null;
  } else if (action==="restore") {
    must(studioOpen(team)&&team.revisionBackup&&!team.job,"Attends la fin de la rédaction ou de la génération.");
    team.draft=team.revisionBackup.draft;
    team.writingContext=team.revisionBackup.context;
    team.writingMode=team.revisionBackup.mode;
    team.writingFusion=team.revisionBackup.fusion;
    team.work="done";
    team.error=null;
    delete team.revisionBackup;
  } else if (action==="write") {
    must(team.choices&&studioOpen(team),"Le studio n’est pas ouvert pour cette chanson.");
    must(!["generating","writing"].includes(team.work)&&!usableTracks(team).length,"Une création est déjà en cours ou prête.");
    const input={text:text(body.text,900)||team.story?.filter(Boolean).join("\n")||"",mode:body.mode==="lyrics"?"lyrics":"keywords",fusion:oneLine(body.fusion,80)};
    must(!team.musicHold,"La régie vérifie déjà cette demande. Vos paroles sont conservées.");
    if (input.mode==="lyrics"){
      const written=sourceLyrics(input.text);
      if (written.verse.length&&written.chorus.length&&
          !needsWriting(written,team.choices.style)&&
          written.chorus.some(line=>line.includes(team.choices.phrase))){
        team.draft=normalizeDraft(team,team.name,written.verse,written.chorus,input.fusion);
        team.work="draft";
      }else queueLyrics(team,input);
    }else queueLyrics(team,input);
    team.error=null;
    team.writingContext=input.text;
    team.writingMode=input.mode;
    team.writingFusion=input.fusion;
  } else if (action==="generate") {
    // A double click / lost POST response acknowledges the existing job.
    if(team.job?.type==="music"||team.job?.input?.edited||usableTracks(team).length)return;
    must(team.choices&&studioOpen(team),"Le studio n’est pas ouvert pour cette chanson.");
    must(!team.musicHold,"La régie vérifie déjà cette demande. Vos paroles sont conservées.");
    must(team.draft&&!team.job,"Valide le brouillon avant de lancer la chanson.");
    must(music,"La production musicale est indisponible. Prévenez la régie.");
    const verse1=lyricLines(body.verse);
    const verse2=lyricLines(body.verse2);
    const chorus=lyricLines(body.chorus);
    const verse=[...verse1,...verse2];
    const split=body.verse2===undefined&&team.draft.split<verse.length?team.draft.split:verse1.length;
    const draft={title:oneLine(body.title,75)||team.draft.title||team.name,verse,split,chorus,fusion:team.draft.fusion};
    const missingHook=!chorus.some(line=>line.includes(team.choices.phrase));
    if(missingHook||isOldShortTake(team.error)||needsWriting(draft,team.choices.style)){
      queueLyrics(team,{text:team.writingContext??"",mode:"lyrics",fusion:draft.fusion,edited:draft,approved:true});
    }else{
      queueMusic(team,normalizeDraft(team,draft.title,verse,chorus,draft.fusion,split),room.rev);
    }
  } else if (action==="select") {
    must(studioOpen(team)&&usableTracks(team).some(track=>track.index===body.version),"Cette version ne peut pas être sélectionnée.");
    team.selected=body.version;
  } else issue("Action tablette inconnue.");
  save();
}

return { get room(){return room;}, save,tick,byToken,teamBy,stateFor,hostAction,join,handleTeam,choices,normalizeDraft,chosenTrack,advanceJobs,finishLyrics };
}
