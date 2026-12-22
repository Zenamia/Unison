import {waitUntil} from "@vercel/functions";
import {getVercelOidcToken} from "@vercel/oidc";
import app from "../lib/server.mjs";
import {createDataStore} from "../lib/supabase.mjs";

// One immutable storage client per warm instance. Request credentials and
// participant-specific state stay in the fetch handler.
let data;
export default {
  async fetch(request){
    try {
      data??=createDataStore(process.env.SUPABASE_URL,process.env.UNISSON_DATA_TOKEN);
    } catch {
      return Response.json({error:"Le stockage Supabase est momentanément indisponible."},{status:503});
    }
    const lyricToken=process.env.AI_GATEWAY_API_KEY||await getVercelOidcToken().catch(()=>null);
    return app.fetch(request,{
      LYRIC_TOKEN:lyricToken,
      LIVE_HOST_CODE:process.env.LIVE_HOST_CODE,
      KIE_API_KEY:process.env.KIE_API_KEY,
      data,
    },{waitUntil});
  }
};
