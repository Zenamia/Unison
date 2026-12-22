import {createEngine,InputError,newRoom,pausedMusic} from "./room.mjs";
import {finishMusic,providerStatus,startProvider} from "./provider.mjs";
import {composeLyrics,MIN_TRACK_SECONDS} from "./lyrics.mjs";
import {posterDescriptor,requestPoster,changePosterOptions,selectedPoster,posterFiles} from "./poster-storage.mjs";
import {upcomingCovers} from "./cover.mjs";

const stylePolicy="default-src 'self'; img-src 'self' blob:; media-src 'self' blob:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const security={"x-content-type-options":"nosniff","referrer-policy":"no-referrer","content-security-policy":stylePolicy};
function json(data,status=200){
  return new Response(JSON.stringify(data),{status,headers:{...security,"content-type":"application/json; charset=utf-8","cache-control":"no-store"}});
}
const present=(room)=>new Map(room.teams.map(team=>[team.id,team.seenAt||0]));
// Share the raw read across simultaneous polls only. Each request still gets
// an isolated engine, authorization check and participant-specific response.
const rooms=new WeakMap();
function remember(slot,payload,revision){
  // A poll started before a successful write may finish afterwards.
  if(slot.snapshot&&slot.snapshot.revision>revision)return slot.snapshot;
  return slot.snapshot={data:JSON.stringify(payload),revision,at:Date.now()};
}
async function loadRoom(data,slot){
  for(let n=0;n<3;n++){
    const row=await data.readRoom();
    if(row)return remember(slot,row.payload,row.revision);
    await data.writeRoom(-1,newRoom());
  }
  throw new Error("RoomCouldNotBeCreated");
}
function roomRow(data,slot,cache){
  if(!cache)return loadRoom(data,slot);
  if(slot.snapshot&&Date.now()-slot.snapshot.at<550)return slot.snapshot;
  return slot.read??=loadRoom(data,slot).finally(()=>{slot.read=null;});
}
async function mutate(env,operation,cache=false){
  let slot=rooms.get(env.data);
  if(!slot){slot={};rooms.set(env.data,slot);}
  // Cold instances can still race even though warm ones coalesce writes.
  // Leave room for a burst from all 30 teams plus worker updates.
  const deadline=Date.now()+20000;
  for(let attempt=0;attempt<48;attempt++){
    const row=await roomRow(env.data,slot,cache&&attempt===0);
    const initial=JSON.parse(row.data);
    const version=initial.rev;
    const original=initial.id;
    const engine=createEngine(initial,{online:present(initial),music:Boolean(env.KIE_API_KEY),writing:Boolean(env.LYRIC_TOKEN)});
    const result=operation(engine);
    if(engine.room.rev===version&&engine.room.id===original)return {engine,result};
    const revision=await env.data.writeRoom(row.revision,engine.room);
    if(revision!==null){
      remember(slot,engine.room,revision);
      return {engine,result};
    }
    if(Date.now()>deadline)break;
    if(attempt>1)await new Promise(resolve=>setTimeout(resolve,10+Math.random()*80));
  }
  throw new InputError("La salle reçoit beaucoup d’actions. Réessaie.");
}
// Votes and joins can arrive together from the entire room. Collect only
// operations that validate before modifying the team. Seal the batch as
// soon as the read finishes, before the first optimistic write, so retries
// replay exactly the same operations against the latest room.
const collecting=new WeakMap();
async function submitTogether(env,operation){
  const data=env.data;
  let batch=collecting.get(data);
  if(!batch){
    batch={operations:[]};
    collecting.set(data,batch);
    const seal=()=>{if(collecting.get(data)===batch)collecting.delete(data);};
    batch.pending=mutate(env,engine=>{
      seal();
      return batch.operations.map(apply=>{
        try{return {value:apply(engine)};}
        catch(error){
          if(error instanceof InputError)return {error};
          throw error;
        }
      });
    }).finally(seal);
  }
  const index=batch.operations.push(operation)-1;
  const {engine,result}=await batch.pending;
  if(result[index].error)throw result[index].error;
  return {engine,result:result[index].value};
}
function heartbeat(env,id){
  return submitTogether(env,engine=>{
    const t=engine.teamBy(id);
    if(!t||t.released||Date.now()-(t.seenAt||0)<5500)return;
    t.seenAt=Date.now();
    engine.room.rev++;
  });
}
function expectJob(engine,id,stage){
  return engine.room.teams.find(team=>team.job?.id===id&&(!stage||team.job.stage===stage));
}
function failJob(engine,team,message,hold=false){
  team.work=team.job.type==="lyrics"&&team.draft?"draft":"error";
  team.error=message;
  if(hold)team.musicHold=true;
  team.progress=null;
  delete team.job;
  engine.advanceJobs();
  engine.save();
}
const unknownStart="Lancement non confirmé. La régie doit vérifier l’historique Kie avant toute nouvelle demande.";
const jobLifetime=580000;
function lease(engine,jobId){
  const team=expectJob(engine,jobId);
  if(!team||team.job.stage==="queued"||team.job.next>Date.now()||pausedMusic(engine.room,team.job))return;
  const job=team.job;
  if(job.stage==="starting"){
    const music=job.type==="music";
    failJob(engine,team,music?unknownStart:"La rédaction a expiré. Vos idées sont conservées.",music);
    return;
  }
  if(job.stage==="new"){
    // Start the timeout when leased, never while waiting behind other teams.
    job.created??=Date.now();
    job.stage="starting";
    job.next=Date.now()+(job.type==="lyrics"?34000:26000);
  }else if(job.stage==="poll"||job.stage==="checking"){
    // A poll or file download can be repeated without charging a new generation.
    job.stage="checking";
    job.next=Date.now()+46000;
  }else return;
  job.lease=crypto.randomUUID();
  engine.save();
  return {team,job:{...job},roomId:engine.room.id};
}
async function pump(env,jobId,follow=true){
  const started=Date.now();
  const {engine,result}=await submitTogether(env,e=>lease(e,jobId));
  if(!result)return;
  const {team,job,roomId}=result;
  const apply=async fn=>{
    const {engine:updated,result:done}=await submitTogether(env,current=>{
      if(current.room.id!==roomId)return;
      const active=expectJob(current,job.id,job.stage);
      if(!active||active.job.lease!==job.lease)return;
      fn(current,active);
      return !active.job;
    });
    // Kick off one newly promoted pair straight away when the request has
    // enough time left. Subsequent polls can also pick up this durable work.
    if(done&&follow&&job.type==="music"&&!updated.room.musicPaused&&Date.now()-started<12000){
      const next=updated.room.teams.map(t=>t.job)
        .filter(j=>j?.type==="music"&&j.stage==="new"&&j.next<=Date.now())
        .sort((a,b)=>a.ticket-b.ticket);
      await Promise.allSettled(next.map(j=>pump(env,j.id,false)));
    }
  };
  try{
    if(job.type==="lyrics"){
      let draft;
      try{draft=await composeLyrics(env,engine,team);}
      catch(error){throw new InputError(error.message);}
      await apply((current,active)=>{
        active.draft=draft;
        active.work="draft";
        active.error=null;
        active.progress=null;
        delete active.job;
        current.advanceJobs();
        current.save();
      });
      return;
    }
    if(job.stage==="starting"){
      const task=await startProvider(env,engine,team);
      if(typeof task.taskId!=="string"||!task.taskId)throw new InputError("La création n’a pas d’identifiant. Consulte l’historique Kie.ai.");
      await apply((current,active)=>{
        active.job.taskId=task.taskId;
        active.job.stage="poll";
        active.job.next=Date.now()+2800;
        active.progress="Votre morceau est en production…";
        current.save();
      });
      return;
    }
    const task=await providerStatus(env,job);
    if(task.state==="success"){
      const finished=await finishMusic(env,roomId,job,task);
      await apply((current,active)=>{
        active.tracks=finished;active.selected=0;active.work="done";
        delete active.revisionBackup;
        active.progress=null;
        delete active.job;
        current.advanceJobs();
        current.save();
      });
      return;
    }
    if(task.state==="fail")throw new InputError("La génération a échoué chez Kie.ai. Consulte le détail dans ton compte.");
    await apply((current,active)=>{
      if(Date.now()-job.created>jobLifetime){
        failJob(current,active,"Production non confirmée. La régie doit vérifier l’historique Kie.",true);
        return;
      }
      active.job.stage="poll";
      active.job.next=Date.now()+7000;
      if(task.state==="generating")active.progress="Suno compose et chante le morceau…";
      current.save();
    });
  }catch(error){
    await apply((current,active)=>{
      if(job.type==="music"&&error.insufficientCredits){
        // Preserve the batch and FIFO ticket until the host resumes. Tasks
        // already accepted must only be polled, never submitted a second time.
        current.room.musicPaused=true;
        const held=active.job;
        if(!held.taskId&&error.taskId)held.taskId=error.taskId;
        if(active.released&&!held.taskId){
          delete active.job;
          active.work="draft";
          active.progress=null;
        }else{
          held.stage=held.taskId?"poll":"new";
          held.pausedAt=Date.now();
          delete held.lease;
          if(!held.taskId)delete held.created;
        }
        current.save();
        return;
      }
      const expired=Date.now()-job.created>jobLifetime;
      if(job.stage==="checking"&&!expired&&(error.retryable||!(error instanceof InputError))){
        active.job.stage="poll";
        active.job.next=Date.now()+10000;
        current.save();
        return;
      }
      // Kie explicitly rejects a 429 without queuing a task. Never re-send
      // an ambiguous paid POST on a network failure or a missing task ID.
      if(job.stage==="starting"&&job.type==="music"){
        if(error.rateLimited&&!expired&&!active.released){
          active.job.stage="new";
          active.job.next=Date.now()+15000;
          current.save();
          return;
        }
        if(!error.rejected){
          failJob(current,active,unknownStart,true);
          return;
        }
      }
      const message=error instanceof InputError?error.message:"La génération ou le téléchargement a échoué.";
      failJob(current,active,message,job.stage==="checking"&&Boolean(error.retryable||!(error instanceof InputError)));
    });
  }
}
function upcoming(engine,ctx,env){
  if(!env.KIE_API_KEY&&!env.LYRIC_TOKEN)return;
  const ids=engine.room.teams.map(team=>team.job)
    .filter(job=>job&&job.stage!=="queued"&&job.next<=Date.now()&&!pausedMusic(engine.room,job))
    .sort((a,b)=>a.next-b.next||a.ticket-b.ticket)
    .slice(0,2).map(job=>job.id);
  if(ids.length)ctx.waitUntil(Promise.allSettled(ids.map(id=>pump(env,id))));
}

async function requestBody(request){
  if(!request.headers.get("content-type")?.startsWith("application/json"))throw new InputError("Format de requête invalide.");
  if(!request.body)throw new InputError("La requête est vide.");
  const chunks=[];
  let size=0;
  for await(const chunk of request.body){
    size+=chunk.byteLength;
    if(size>24000)throw new InputError("La requête est trop longue.");
    chunks.push(chunk);
  }
  const bytes=new Uint8Array(size);
  let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try{
    const result=JSON.parse(new TextDecoder().decode(bytes));
    if(!result||Array.isArray(result)||typeof result!=="object")throw Error();
    return result;
  }catch{throw new InputError("Le JSON est invalide.");}
}
async function audio(request,env,engine,host,team,match){
  const target=engine.teamBy(match[1]);
  // Native audio requests do not carry the host header. Only the current
  // projection uses that route; numbered studio previews require credentials.
  const selected=match[2]==="selected";
  const allowed=selected
    ? engine.room.phase==="show"&&engine.room.target===match[1]
    : host||team?.id===match[1];
  if(!allowed||!target||target.released)return json({error:"Piste indisponible."},404);
  const track=selected?engine.chosenTrack(target):target.tracks?.[Number(match[2])];
  if(!track||!(track.duration>=MIN_TRACK_SECONDS))return json({error:"Piste indisponible."},404);
  const total=track.size;
  if(!Number.isInteger(total)||total<1||total>4000000)return json({error:"Piste invalide."},404);
  const range=/^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range")||"");
  let start=0,end=total-1;
  if(range&&(range[1]||range[2])){
    if(range[1]){start=Number(range[1]);if(range[2])end=Math.min(end,Number(range[2]));}
    else start=Math.max(0,total-Number(range[2]));
  }
  const headers={...security,"content-type":"audio/mpeg","accept-ranges":"bytes","cache-control":"private, no-store"};
  if(start>end||start>=total)return new Response(null,{status:416,headers:{...headers,"content-range":"bytes */"+total}});
  headers["content-length"]=String(end-start+1);
  if(range)headers["content-range"]="bytes "+start+"-"+end+"/"+total;
  if(request.method==="HEAD")return new Response(null,{status:range?206:200,headers});
  const media=await env.data.getTrack(track.file,start,end-start+1);
  return media?new Response(media,{status:range?206:200,headers}):json({error:"Piste indisponible."},404);
}
function stateResponse(engine,host,team){
  const state=engine.stateFor(host,team);
  if(state.me&&!team.released)state.me.poster=posterDescriptor(team,true);
  if(host){
    state.teamPosters=Object.fromEntries(engine.room.teams
      .filter(item=>!item.released&&item.poster?.show)
      .map(item=>[item.id,posterDescriptor(item)]));
  }
  return json(state);
}

function retirePosters(ctx,env,files){
  if(files.length)ctx.waitUntil(Promise.allSettled(files.map(file=>env.data.erasePoster(file))));
}

async function readPoster(request,env,host,token,id){
  const {engine}=await mutate(env,()=>null);
  const target=engine.teamBy(id);
  const owner=engine.byToken(token);
  if(!target?.poster||target.released||(owner?.id!==id&&!(host&&target.poster.show))){
    return json({error:"Cette photo est indisponible."},404);
  }
  const {file,size,version}=selectedPoster(target.poster);
  const expected=new URL(request.url).searchParams.get("version");
  if(expected&&expected!==version)return json({error:"Pochette remplacée."},404);
  const headers={...security,"content-type":"image/jpeg","content-length":String(size),"cache-control":"private, no-store"};
  if(request.method==="HEAD")return new Response(null,{headers});
  const media=await env.data.getPoster(file,size);
  return media?new Response(media,{headers}):json({error:"Cette photo est indisponible."},404);
}

async function changePoster(request,env,ctx,token){
  const {engine:initial}=await mutate(env,()=>null);
  const owner=initial.byToken(token);
  if(!owner||owner.released)return json({error:"Cette tablette n’est pas associée à une équipe active."},403);
  const roomId=initial.room.id;
  const method=request.method;
  let next;
  if(method==="POST"){
    const bytes=await requestPoster(request);
    const version=crypto.randomUUID();
    const file=roomId+"/"+version+"-0.mp3";
    await env.data.putPoster(file,bytes);
    next={file,version,size:bytes.byteLength,show:false};
  }
  const options=method==="PATCH"?await requestBody(request):null;
  try{
    const {engine,result:retired}=await mutate(env,current=>{
      const active=current.byToken(token);
      if(current.room.id!==roomId||!active||active.released)throw new InputError("Cette équipe n’est plus active.");
      const previous=active.poster;
      let files=posterFiles(previous);
      if(method==="PATCH"){
        if(options?.ai&&!env.KIE_API_KEY)throw new InputError("La création IA de pochette est indisponible.");
        files=changePosterOptions(active,options);
      }else if(next){
        if(!active.coverStarted&&request.headers.get("x-unisson-cover")==="requested")next.cover={stage:env.KIE_API_KEY?"queued":"error"};
        active.poster=next;
      }else{
        delete active.poster;
      }
      current.save();
      return files;
    });
    if(retired.length)retirePosters(ctx,env,retired);
    return stateResponse(engine,false,engine.byToken(token));
  }catch(error){
    if(next)retirePosters(ctx,env,[next.file]);
    throw error;
  }
}

async function handle(request,env,ctx){
  const url=new URL(request.url);
  const mapped=url.searchParams.get("__route");
  const path=mapped ? "/api/live/"+mapped.replace(/^\/+/, "") : url.pathname;
  if(!path.startsWith("/api/live/"))return json({error:"Page inconnue."},404);
  const host=Boolean(env.LIVE_HOST_CODE)&&request.headers.get("x-live-host")===env.LIVE_HOST_CODE;
  const token=request.headers.get("x-live-team");
  const readState=path==="/api/live/state"&&request.method==="GET";
  const match=/^\/api\/live\/audio\/([a-f0-9-]{36})\/([01]|selected)$/.exec(path);
  const posterMatch=/^\/api\/live\/poster\/([a-f0-9-]{36})$/.exec(path);
  const posterWrite=path==="/api/live/poster"&&["POST","PATCH","DELETE"].includes(request.method);
  if(!readState&&!match&&!posterMatch&&!posterWrite&&request.method!=="POST")return json({error:"Page inconnue."},404);
  if(["POST","PATCH","DELETE"].includes(request.method)&&request.headers.get("sec-fetch-site")==="cross-site"){
    return json({error:"Origine non autorisée."},403);
  }
  if(path==="/api/live/host"&&!host)return json({error:"Code régie invalide ou absent."},403);
  try{
    if(posterMatch&&["GET","HEAD"].includes(request.method))return readPoster(request,env,host,token,posterMatch[1]);
    if(posterWrite)return await changePoster(request,env,ctx,token);
    const body=request.method==="POST"?await requestBody(request):null;
    const submit=path==="/api/live/join"||
      (path==="/api/live/team"&&["ready","answer","rate","react","mission","soundcheck","write","generate"].includes(body.action))?submitTogether:mutate;
    const {engine,result}=await submit(env,current=>{
      current.tick();
      if(readState||match)return null;
      if(path==="/api/live/join"){
        const created=current.join(body);
        current.byToken(created).seenAt=Date.now();
        return created;
      }
      if(path==="/api/live/host"){
        const retired=body.action==="reset"?current.room.teams.flatMap(item=>posterFiles(item.poster)):null;
        current.hostAction(body.action,body,request.headers.get("x-live-panel")??"screen");
        return retired;
      }
      if(path==="/api/live/team"){current.handleTeam(body.action,current.byToken(token),body);return null;}
      throw new InputError("Action inconnue.");
    },readState);
    const team=engine.byToken(token);
    if(readState&&team&&!team.released&&Date.now()-(team.seenAt||0)>=5500)ctx.waitUntil(heartbeat(env,team.id));
    if(path==="/api/live/join"){
      return json({token:result},201);
    }
    if(match&&(request.method==="GET"||request.method==="HEAD"))return audio(request,env,engine,host,team,match);
    upcoming(engine,ctx,env);
    if(host||team&&!team.released)upcomingCovers(engine,ctx,env,mutate);
    if(path==="/api/live/host"&&Array.isArray(result))retirePosters(ctx,env,result);
    return stateResponse(engine,host,team);
  }catch(error){
    if(error instanceof InputError)return json({error:error.message},400);
    throw error;
  }
}
export default {async fetch(request,env,ctx){
  try{return await handle(request,env,ctx);}
  catch(error){
    const detail=String(error?.message||"");
    const cause=/^Supabase(?:ConfigurationMissing|OriginInvalid|DataHTTP\d+|AudioHTTP\d+)$/.test(detail)
      ? detail : error?.constructor?.name||"unexpected";
    console.error("Live:",cause);
    return json({error:"La salle est momentanément indisponible."},503);
  }
}};
