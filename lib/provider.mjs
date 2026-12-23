import {fetchTrack} from "./mp3.mjs";
import {inspectSungLyrics} from "./sung-lyrics.mjs";
import {creditError,InputError,musicMessages} from "./room.mjs";
import {SHOW_SECONDS,TARGET_TRACK_SECONDS} from "./lyrics.mjs";
const endpoint="https://api.kie.ai/api/v1/jobs";
class KieError extends InputError{
  constructor(message,code=0){
    super(message);
    this.rejected=[400,401,402,403,422,429].includes(code);
    this.rateLimited=code===429;
    this.retryable=!this.rejected||this.rateLimited;
  }
}
async function call(env,path,payload,timeout=13000){
  let response,result;
  try{
    response=await fetch(endpoint+path,{
      method:payload?"POST":"GET",
      headers:{authorization:"Bearer "+env.KIE_API_KEY,"content-type":"application/json"},
      body:payload?JSON.stringify(payload):undefined,
      signal:AbortSignal.timeout(timeout),
      redirect:"error"
    });
    result=await response.json().catch(()=>null);
  }catch{throw new KieError("Kie.ai ne répond pas.");}
  const code=response.ok?Number(result?.code)||response.status:response.status;
  if(code===401||code===403)throw new KieError("Kie.ai a refusé la clé ou l’accès au modèle.",code);
  if(code===402){
    const error=new KieError(creditError,code);
    error.insufficientCredits=true;
    // Even an unexpected acknowledgement must prevent a second paid POST.
    if(typeof result?.data?.taskId==="string")error.taskId=result.data.taskId;
    throw error;
  }
  if(code===422||code===400)throw new KieError("Kie.ai a refusé ces données.",code);
  if(code===429||code===455||code>=500)throw new KieError("Kie.ai est momentanément indisponible.",code);
  if(!response.ok||code!==200||!result?.data)throw new KieError("Réponse Kie.ai incomplète.",code);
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
async function timedLyrics(env,job,track,timeout){
  const id=track.id??track.audio_id??track.audioId;
  if(!job.taskId||typeof id!=="string")return [];
  try{
    const result=await call(env,"/createTask",{model:"ai-music-api/timeStamped-lyrics",input:{task_id:job.taskId,audio_id:id}},timeout);
    return lyricCues(result.data??result);
  }catch{return [];}
}

export async function finishMusic(env,roomId,job,task){
  const data=getObject(task)?.data;
  const tracks=Array.isArray(data)?data.filter(t=>typeof (t?.audio_url??t?.audioUrl)==="string").slice(0,2):[];
  const deadline=Date.now()+15000;
  const downloads=await Promise.allSettled(tracks.map(track=>fetchTrack(track)));
  const takes=downloads.flatMap((result,i)=>result.status==="fulfilled"?[{source:result.value,track:tracks[i]}]:[]);
  // A minute is a performance target, never a reason to discard a real
  // recording. Prefer a complete take, then the longest natural alternate.
  takes.sort((a,b)=>Math.min(b.source.duration,SHOW_SECONDS)-Math.min(a.source.duration,SHOW_SECONDS));
  let best,mismatch=false;
  for(const {source,track} of takes){
    if(best?.source.duration>=SHOW_SECONDS&&source.duration<SHOW_SECONDS)break;
    const timeout=Math.min(13000,deadline-Date.now());
    const cues=timeout>0?await timedLyrics(env,job,track,timeout):[];
    const lyricsCheck=inspectSungLyrics(job.expectedLyrics,cues);
    if(lyricsCheck==="mismatch"){mismatch=true;continue;}
    if(!best||lyricsCheck==="checked")best={source,cues,lyricsCheck};
    if(lyricsCheck==="checked")break;
  }
  if(best){
    const {source,cues,lyricsCheck}=best;
    const file=roomId+"/"+job.id+"-0.mp3";
    await env.data.putTrack(file,source.bytes);
    return [{file,duration:source.duration,size:source.bytes.byteLength,cues,lyricsCheck}];
  }
  if(mismatch)throw new InputError(musicMessages.mismatch);
  // A temporary CDN failure can be polled again under the same paid task ID.
  throw new Error("Aucun MP3 disponible pour cette production.");
}
