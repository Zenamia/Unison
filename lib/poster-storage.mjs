import {InputError} from "./room.mjs";

export const POSTER_LIMIT = 240000;

// Keep the original private when the team projects its edited portrait.
export function selectedPoster(photo) {
  return photo.useCover && photo.cover?.stage==="ready" ? photo.cover : photo;
}

export function posterFiles(photo) {
  return [photo?.file,photo?.cover?.file].filter(Boolean);
}

export function posterDescriptor(team,owner=false) {
  const photo=team?.poster;
  if (!photo) return undefined;
  const selected=selectedPoster(photo);
  const descriptor={version:selected.version,show:photo.show,style:team.choices?.style,ai:selected!==photo};
  if(owner){
    const phase=photo.cover?.stage;
    descriptor.cover=phase==="ready"||phase==="error"||phase==="queued" ? phase :
      phase ? "generating" : team.coverStarted ? "used" : "off";
  }
  return descriptor;
}

export function changePosterOptions(team,options){
  const photo=team.poster;
  if(!photo)throw new InputError("Ajoute une photo avant de choisir la projection.");
  if(!options||options.version!==selectedPoster(photo).version)
    throw new InputError("La pochette a changé. Vérifiez son aperçu.");
  if(typeof options.show==="boolean"){
    photo.show=options.show;
  }else if(typeof options.useCover==="boolean"&&photo.cover?.stage==="ready"){
    // Switching artwork requires a fresh preview and opt-in.
    if(photo.useCover!==options.useCover)photo.show=false;
    photo.useCover=options.useCover;
  }else if(typeof options.ai==="boolean"){
    if(options.ai){
      if(!photo.cover){
        if(team.coverStarted)throw new InputError("La création IA de cette équipe a déjà été lancée.");
        photo.cover={stage:"queued"};
      }
    }else{
      if(photo.useCover)photo.show=false;
      photo.useCover=false;
      const retired=photo.cover?.file;
      delete photo.cover;
      return retired?[retired]:[];
    }
  }else throw new InputError("Choisis une option de pochette.");
  return [];
}

export async function requestPoster(request) {
  if (request.headers.get("content-type")!=="image/jpeg"||!request.body) {
    throw new InputError("Choisis une photo JPEG.");
  }
  const chunks=[];
  let size=0;
  for await (const chunk of request.body) {
    size+=chunk.byteLength;
    if(size>POSTER_LIMIT)throw new InputError("Cette photo est trop volumineuse.");
    chunks.push(chunk);
  }
  const bytes=new Uint8Array(size);
  let offset=0;
  for(const chunk of chunks){
    bytes.set(chunk,offset);
    offset+=chunk.byteLength;
  }
  if (!validJpeg(bytes)) throw new InputError("Cette photo est illisible.");
  return bytes;
}

export function validJpeg(bytes,limit=1600) {
  if(bytes.length<12||bytes[0]!==255||bytes[1]!==216||
      bytes.at(-2)!==255||bytes.at(-1)!==217)return false;
  for(let marker=2;marker+8<bytes.length;){
    if(bytes[marker++]!==255)return false;
    while(bytes[marker]===255)marker++;
    const type=bytes[marker++];
    const length=bytes[marker]*256+bytes[marker+1];
    if(length<2||marker+length>=bytes.length)return false;
    // The browser writes baseline or progressive JPEG. Restrict dimensions before storing.
    if(type===192||type===194){
      const height=bytes[marker+3]*256+bytes[marker+4];
      const width=bytes[marker+5]*256+bytes[marker+6];
      return length>=8&&width>0&&height>0&&width<=limit&&height<=limit;
    }
    marker+=length;
  }
  return false;
}
