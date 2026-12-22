import {fetchTrack,ShortTrackError} from "./mp3.mjs";
import {inspectSungLyrics} from "./sung-lyrics.mjs";
import {InputError} from "./room.mjs";
import {SHOW_SECONDS,TARGET_TRACK_SECONDS} from "./lyrics.mjs";
const endpoint="https://api.kie.ai/api/v1/jobs";
class KieError extends InputError{
  constructor(message,retryable=false){super(message);this.retryable=retryable;}
}
async function call(env,path,payload){
  let response,result;
  try{
    response=await fetch(endpoint+path,{
      method:payload?"POST":"GET",
      headers:{authorization:"Bearer "+env.KIE_API_KEY,"content-type":"application/json"},
      body:payload?JSON.stringify(payload):undefined,
      signal:AbortSignal.timeout(13000),
      redirect:"error"
    });
    result=await response.json();
  }catch{throw new KieError("Kie.ai ne répond pas.",true);}
  const code=Number(result.code)||response.status;
  if(code===401||code===403)throw new KieError("Kie.ai a refusé la clé ou l’accès au modèle.");
  if(code===402)throw new KieError("Le compte Kie.ai n’a pas assez de crédits.");
  if(code===422||code===400)throw new KieError("Kie.ai a refusé ces données.");
  if(code===429||code===455||code>=500)throw new KieError("Kie.ai est momentanément indisponible.",true);
  if(!response.ok||code!==200||!result.data)throw new KieError("Réponse Kie.ai incomplète.");
  return result.data;
}
export function startProvider(env,_engine,team){
  const {job}=team;
  const payload={model:"ai-music-api/generate",input:{model:"V6_1",custom_mode:true,instrumental:false,...job.request,duration:TARGET_TRACK_SECONDS}};
  return call(env,"/createTask",payload);
}
export function providerStatus(env,job){
  return call(env,"/recordInfo?"+new URLSearchParams({taskId:job.taskId}));
}
function getObject(task){
  if(task.response && typeof task.response==="object")return task.response;
  if(task.resultJson && typeof task.resultJson==="object")return task.resultJson;
  try{return JSON.parse(task.resultJson);}catch{return {};}
}
export function lyricCues(data){
  const words=data?.alignedWords??data?.aligned_words;
  if(!Array.isArray(words))return [];
  const lines=[];
  let row;
  for(const word of words){
    if(!word||typeof word!=="object")continue;
    const start=Number(word.startS??word.start_s);
    const end=Number(word.endS??word.end_s);
    if(word.success===false||!Number.isFinite(start)||!Number.isFinite(end)||start<0||start>=SHOW_SECONDS||end<=start)continue;
    if(typeof word.word!=="string")continue;
    const text=word.word.replace(/\[[^\]]*\]/gu,"").trim();
    if(!text)continue;
    if(!row||row.text.length+text.length>48||end-row.start>4.6||start-row.end>.85||/^\s*\n/u.test(word.word)){
      row={start,end,text};
      lines.push(row);
    }else{
      row.text+=" "+text;
      row.end=end;
    }
  }
  return lines.map(row=>({...row,end:Math.min(row.end,SHOW_SECONDS)}));
}
async function timedLyrics(env,job,track){
  const id=track.id??track.audio_id??track.audioId;
  if(!job.taskId||typeof id!=="string")return [];
  try{
    const result=await call(env,"/createTask",{model:"ai-music-api/timeStamped-lyrics",input:{task_id:job.taskId,audio_id:id}});
    return Number(result.code)===200?lyricCues(result.data):[];
  }catch{return [];}
}
class LyricsMismatchError extends Error {}

export async function finishMusic(env,roomId,job,task){
  const data=getObject(task)?.data;
  const tracks=Array.isArray(data)?data.filter(track=>typeof track?.audio_url==="string"&&track.audio_url).slice(0,2):[];
  const uploads=await Promise.allSettled(tracks.map(async(track,i)=>{
    const [audio,cues]=await Promise.all([fetchTrack(track),timedLyrics(env,job,track)]);
    const lyricsCheck=inspectSungLyrics(job.expectedLyrics,cues);
    if(lyricsCheck==="mismatch")throw new LyricsMismatchError();
    const file=roomId+"/"+job.id+"-"+i+".mp3";
    await env.data.putTrack(file,audio.bytes);
    return {file,duration:audio.duration,size:audio.bytes.byteLength,cues,lyricsCheck};
  }));
  const accepted=uploads.filter(r=>r.status==="fulfilled").map(r=>r.value);
  accepted.sort((a,b)=>Number(b.lyricsCheck==="checked")-Number(a.lyricsCheck==="checked"));
  if(!accepted.length&&uploads.some(r=>r.status==="rejected"&&r.reason instanceof LyricsMismatchError)){
    throw new InputError("Les versions Suno s’écartent des paroles validées. Les paroles sont conservées pour une nouvelle génération.");
  }
  if(!accepted.length&&uploads.some(r=>r.status==="rejected"&&r.reason instanceof ShortTrackError)) {
    throw new InputError("Suno a renvoyé des versions de moins de 60 secondes. Les paroles sont conservées pour une nouvelle génération.");
  }
  if(!accepted.length)throw new InputError("Aucun MP3 valide d’au moins une minute n’a été reçu.");
  return accepted;
}
