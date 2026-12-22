import {MIN_TRACK_SECONDS} from "./lyrics.mjs";

const mpeg1=[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320];
const other=[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160];
const audioHosts=new Set(["tempfile.aiquickdraw.com","musicfile.kie.ai","cdn1.suno.ai","cdn2.suno.ai"]);

function frame(bytes,offset){
  if(bytes[offset]!==255 || (bytes[offset+1]&224)!==224 || ((bytes[offset+1]>>1)&3)!==1)return;
  const version=(bytes[offset+1]>>3)&3;
  const rateIndex=(bytes[offset+2]>>2)&3;
  if(version===1 || rateIndex===3)return;
  const kbps=(version===3?mpeg1:other)[bytes[offset+2]>>4];
  if(!kbps)return;
  const hz=[44100,48000,32000][rateIndex]/(version===3?1:version===2?2:4);
  const size=Math.floor((version===3?144000:72000)*kbps/hz)+((bytes[offset+2]>>1)&1);
  if(offset+size>bytes.length)return;
  return {size,seconds:(version===3?1152:576)/hz,version};
}

function includesTag(bytes,start){
  for(let i=start+4;i<start+52&&i+3<bytes.length;i++){
    const tag=String.fromCharCode(...bytes.subarray(i,i+4));
    if(tag==="Xing"||tag==="Info"||tag==="VBRI")return true;
  }
  return false;
}

export class ShortTrackError extends Error {}

export function inspectMp3(bytes){
  const hasId=bytes[0]===73&&bytes[1]===68&&bytes[2]===51;
  const skip=hasId?10+((bytes[6]&127)<<21)+((bytes[7]&127)<<14)+((bytes[8]&127)<<7)+(bytes[9]&127):0;
  let offset=skip;
  let first;
  while(offset<Math.min(bytes.length-8,skip+8192)){
    first=frame(bytes,offset);
    if(first&&frame(bytes,offset+first.size))break;
    offset++;
  }
  if(!first||!frame(bytes,offset+first.size))throw new Error("Le fichier renvoyé n’est pas un MP3 lisible.");
  // The seek table, when present, is metadata and should not inflate the measured duration.
  if(includesTag(bytes,offset))offset+=first.size;
  let duration=0;
  let count=0;
  for(;;){
    const next=frame(bytes,offset);
    if(!next)break;
    duration+=next.seconds;
    offset+=next.size;
    count++;
  }
  if(count<3 || duration<=0)throw new Error("La durée de la chanson n’a pas pu être vérifiée.");
  if(duration<MIN_TRACK_SECONDS)throw new ShortTrackError("La piste dure moins de 60 secondes.");
  return {bytes,duration};
}

export async function fetchTrack(track,fetcher=fetch){
  const url=new URL(track.audio_url);
  if(url.protocol!=="https:"||url.port||url.username||url.password||!audioHosts.has(url.hostname))throw new Error("Hébergeur audio non pris en charge.");
  const response=await fetcher(url,{redirect:"error",signal:AbortSignal.timeout(15000)});
  if(!response.ok||!response.body)throw new Error("Impossible de récupérer le MP3.");
  const parts=[];
  let length=0;
  for await(const chunk of response.body){
    length+=chunk.byteLength;
    if(length>4000000)throw new Error("Le MP3 est trop volumineux.");
    parts.push(chunk);
  }
  const bytes=new Uint8Array(length);
  let offset=0;
  for(const part of parts){bytes.set(part,offset);offset+=part.byteLength;}
  return inspectMp3(bytes);
}
