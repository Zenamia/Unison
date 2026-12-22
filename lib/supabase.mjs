import {deflateRawSync,inflateRawSync} from "node:zlib";

// A long concert can exceed the edge store’s 300,000-character ceiling
// through cue sheets, drafts, 870 ballots and thousands of reactions.
// Leave existing small room snapshots unchanged and compress large ones.
function pack(room) {
  const text=JSON.stringify(room);
  if(text.length<180000)return room;
  return {format:"unisson-deflate-1",bytes:deflateRawSync(text,{level:3}).toString("base64")};
}
function unpack(room) {
  if(room?.format!=="unisson-deflate-1")return room;
  return JSON.parse(inflateRawSync(Buffer.from(room.bytes,"base64"),{maxOutputLength:4_000_000}).toString());
}

export function createDataStore(url, token) {
  if (!url || !token) throw new Error("SupabaseConfigurationMissing");
  const endpoint = new URL("/functions/v1/unisson-data", url);
  if (endpoint.protocol !== "https:" || !/^[a-z0-9]+\.supabase\.co$/.test(endpoint.hostname) ||
      endpoint.port || endpoint.username || endpoint.password) {
    throw new Error("SupabaseOriginInvalid");
  }
  async function call(operation, values = {}) {
    return fetch(endpoint, {
      method:"POST",
      headers:{"content-type":"application/json","x-unisson-data-token":token},
      body:JSON.stringify({op:operation,...values}),
      redirect:"error",
      cache:"no-store",
      signal:AbortSignal.timeout(16000),
    });
  }
  async function jsonCall(operation, values) {
    const response=await call(operation,values);
    if(!response.ok)throw new Error("SupabaseDataHTTP"+response.status);
    return response.json();
  }
  async function putMedia(path,bytes) {
    await jsonCall(2,{path,base64:Buffer.from(bytes).toString("base64")});
  }
  async function getMedia(path,start,length) {
    const response=await call(3,{path,start,length});
    if(response.status===404)return null;
    if(!response.ok)throw new Error("SupabaseAudioHTTP"+response.status);
    return response.body;
  }
  // The existing private binary store accepts only its legacy track-key format.
  // Poster objects have independent random identifiers and are served by the poster route.
  return {
    async readRoom(){const {room}=await jsonCall(0);return room?{...room,payload:unpack(room.payload)}:room;},
    async writeRoom(revision,payload){return (await jsonCall(1,{revision,payload:pack(payload)})).revision;},
    putTrack:putMedia,
    getTrack:getMedia,
    putPoster:putMedia,
    getPoster(path,size){return getMedia(path,0,size);},
    erasePoster(path){return putMedia(path,Uint8Array.of(0));},
  };
}
