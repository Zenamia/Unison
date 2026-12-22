import {validJpeg} from "./poster-storage.mjs";

// Only a consented photo and static art direction leave the server. Names,
// lyrics, internal file paths and session tokens are never passed to the model.
// https://docs.kie.ai/market/google/nano-banana-edit
// https://docs.kie.ai/file-upload-api/quickstart
const jobs="https://api.kie.ai/api/v1/jobs/";
const upload="https://kieai.redpandaai.co/api/file-base64-upload";
const direction={
  rock:"A 1950s rockabilly recording session. Tailored black leather jackets, crimson bowling shirts, sculpted quiffs and rolled vintage curls. A single chrome ribbon microphone below the faces. Dramatic ruby gel rim light and warm tungsten on skin, silver halide grain.",
  rap:"A 1990s hip-hop crew photographed at blue hour on a Casablanca rooftop. Coordinated indigo denim, saffron windbreakers, expressive sneakers, braided and sculpted hair. Cinematic amber side light, architectural silhouettes and rich film grain.",
  disco:"An exuberant late 1970s disco band under a mirrored ball. Luminous emerald and magenta sequins, broad satin lapels, voluminous feathered hair, crisp jewel reflections, medium-format flash photography.",
  chaabi:"A contemporary Moroccan chaabi ensemble at a nighttime Casablanca riad concert. Rich emerald and coral coordinated stagewear with detailed gold embroidery, festival hairstyles, one bendir, amber lantern light and an out-of-focus cobalt zellige backdrop.",
  opera:"A theatrical opera company on a grand stage. Haute couture velvet evening gowns and tuxedos, dramatic sculpted hair, oxblood stage curtains, warm footlights, deep shadow, subtle gold ornament. Regal and playful.",
  pop:"An iconic 1980s synth-pop band portrait. Aqua satin bomber jackets, lilac outfits, carefully styled high-volume hair, theatrical pink rim lighting, diagonal bands of cyan light on a hazy dark soundstage, premium analog film.",
};
function prompt(style){
  return "Edit this real group photo as an original, high-end portrait 3:4 music album photograph. Keep EVERY person exactly once, with the same face, skin tone, age, expression, identity, relative order, glasses and any head covering. Do not add people. Change the stage costumes, hairstyle and setting only. "+direction[style]+
    " Do not copy any actual artist or record. Compose for a vertical frame, moving the group back if needed to include everyone. Faces must remain clear, unobstructed and inside the middle 60 percent of the image. Keep the bottom quarter dark and quiet for later typesetting. Full bleed, no typography, letters, logos, borders, watermarks or captions.";
}
function providerFile(value){
  const url=new URL(value);
  if(url.protocol!=="https:"||url.username||url.password||url.port||
     !/(^|\.)(aiquickdraw\.com|redpandaai\.co|kie\.ai)$/.test(url.hostname))
    throw new Error("CoverInvalidSource");
  return url.href;
}
async function request(env,url,body){
  const result=await fetch(url,{
    method:body?"POST":"GET",headers:{authorization:"Bearer "+env.KIE_API_KEY,"content-type":"application/json"},
    body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(8500),cache:"no-store",redirect:"error",
  });
  const json=await result.json();
  if(!result.ok||Number(json.code)!==200||!json.data||json.success===false)throw new Error("CoverProviderFailed");
  return json.data;
}
async function submit(env,source,style,stillAllowed){
  const original=await env.data.getPoster(source.file,source.size);
  if(!original)throw new Error("CoverNoOriginal");
  const bytes=Buffer.from(await new Response(original).arrayBuffer());
  if(!validJpeg(bytes)||bytes.length!==source.size)throw new Error("CoverInvalidOriginal");
  if(!await stillAllowed())return;
  const uploaded=await request(env,upload,{base64Data:"data:image/jpeg;base64,"+bytes.toString("base64"),
    uploadPath:"images",fileName:crypto.randomUUID()+".jpg"});
  if(!await stillAllowed())return;
  const task=await request(env,jobs+"createTask",{
    model:"google/nano-banana-edit",
    input:{prompt:prompt(style),image_urls:[providerFile(uploaded.downloadUrl)],aspect_ratio:"3:4",output_format:"jpeg"},
  });
  if(!task.taskId||typeof task.taskId!=="string")throw new Error("CoverUnconfirmed");
  return task.taskId;
}
async function receive(env,id,roomId){
  const data=await request(env,jobs+"recordInfo?"+new URLSearchParams({taskId:id}));
  if(data.state==="fail"||data.state==="failed")return {stage:"error"};
  if(data.state!=="success")return {stage:"poll",taskId:id,next:Date.now()+6500};
  const result=typeof data.resultJson==="string"?JSON.parse(data.resultJson):data.resultJson??data.response;
  const url=providerFile(result?.resultUrls?.[0]);
  const res=await fetch(url,{signal:AbortSignal.timeout(10000),cache:"no-store",redirect:"error"});
  const max=3_900_000;
  if(!res.ok||!res.body||Number(res.headers.get("content-length"))>max)return {stage:"error"};
  let size=0;
  const parts=[];
  for await(const chunk of res.body){
    size+=chunk.length;
    if(size>max)return {stage:"error"};
    parts.push(chunk);
  }
  const bytes=Buffer.concat(parts,size);
  if(!validJpeg(bytes,3072))return {stage:"error"};
  const version=crypto.randomUUID();
  const file=roomId+"/"+version+"-1.mp3";
  await env.data.putPoster(file,bytes);
  return {stage:"ready",file,size,version};
}

// The persisted starting lease is acquired BEFORE a billable call. A crashed
// request never starts again. Only reads of already accepted tasks may retry.
function candidate(room){
  const now=Date.now();
  const teams=room.teams.filter(team=>!team.released&&team.poster?.cover);
  const active=teams.filter(team=>["starting","poll","checking"].includes(team.poster.cover.stage));
  const due=active.find(team=>team.poster.cover.next<=now);
  if(due)return due;
  if(active.length>=4||room.nextCoverAt>now)return;
  return teams.find(team=>team.poster.cover.stage==="queued"&&Object.hasOwn(direction,team.choices?.style));
}
async function processCover(env,mutate,roomId,version){
  const {result}=await mutate(env,current=>{
    if(current.room.id!==roomId)return;
    const team=candidate(current.room);
    if(!team||team.poster.version!==version)return;
    const {poster}=team;
    const cover=poster.cover;
    const now=Date.now();
    if(cover.stage==="starting"||now-cover.created>540000||(cover.stage==="queued"&&team.coverStarted)){
      poster.cover={stage:"error"};
      current.save();
      return;
    }
    const starting=cover.stage==="queued";
    if(starting){
      team.coverStarted=true;
      current.room.nextCoverAt=now+1200;
      cover.created=now;
    }
    cover.stage=starting?"starting":"checking";
    cover.next=now+55000;
    cover.lease=crypto.randomUUID();
    current.save();
    return {source:poster,style:team.choices.style,id:team.id,lease:cover.lease,taskId:cover.taskId};
  });
  if(!result)return;
  const {source,style,id,lease,taskId}=result;
  function owns(engine){
    const team=engine.teamBy(id);
    return engine.room.id===roomId&&team?.poster?.version===version&&team.poster.cover?.lease===lease&&team;
  }
  const allowed=async()=> (await mutate(env,current=>{
    const owner=owns(current);
    return Boolean(owner&&!owner.released);
  })).result;
  let update;
  try{
    if(!taskId){
      const task=await submit(env,source,style,allowed);
      update=task?{stage:"poll",taskId:task,next:Date.now()+4000}:{stage:"error"};
    }else update=await receive(env,taskId,roomId);
  }catch{
    const errors=(source.cover.errors||0)+1;
    update=taskId&&errors<4?{stage:"poll",taskId,next:Date.now()+10000,errors}:{stage:"error"};
  }
  const committed=await mutate(env,current=>{
    const team=owns(current);
    if(!team||team.released)return false;
    const photo=team.poster;
    if(update.stage==="poll")update.created=photo.cover.created;
    photo.cover=update;
    // Keep an approved original visible. A new AI portrait always needs
    // its own approval; select it privately only when nothing is projected.
    if(update.stage==="ready"&&!photo.show)photo.useCover=true;
    current.save();
    return true;
  });
  if(!committed.result&&update.file)await env.data.erasePoster(update.file);
}

const running=new WeakMap();
export function upcomingCovers(engine,ctx,env,mutate){
  if(!env.KIE_API_KEY)return;
  const target=candidate(engine.room);
  if(!target)return;
  const {version}=target.poster;
  const active=running.get(env.data)??new Set();
  if(active.has(version))return;
  active.add(version);
  running.set(env.data,active);
  ctx.waitUntil(processCover(env,mutate,engine.room.id,version)
    .catch(()=>console.error("Cover scheduling failed"))
    .finally(()=>active.delete(version)));
}
