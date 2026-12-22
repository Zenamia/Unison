import {InputError} from "./room.mjs";

export const POSTER_LIMIT = 240000;

export function posterDescriptor(team) {
  const photo=team?.poster;
  if (!photo) return undefined;
  return {version:photo.version,show:photo.show,style:team.choices?.style};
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

function validJpeg(bytes) {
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
      return length>=8&&width>0&&height>0&&width<=1600&&height<=1600;
    }
    marker+=length;
  }
  return false;
}
