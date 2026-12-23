import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import app from "../lib/server.mjs";
import {newRoom,createEngine} from "../lib/room.mjs";
import {finishMusic} from "../lib/provider.mjs";
import {inspectMp3} from "../lib/mp3.mjs";

// Real 48 kHz stage MP3, 24 ms per frame. No network or billing.
const loop=readFileSync(new URL("../public/stage-audio/unisson-groove.mp3",import.meta.url));
const frames=loop.subarray(loop.indexOf("Info")-36+336);
const audio=Buffer.concat([frames,frames]);
const clip=seconds=>audio.subarray(0,Math.round(seconds/.024)*336);
const phrase="C’est la dernière version, promis !";
const input={action:"generate",title:"Vendredi",verse:"Franky retrouve son vieux dossier",verse2:"",chorus:""};
const complete={
  title:"Le retour du dossier",
  verse1:[input.verse,"Le vestiaire sent encore le café","Un post-it collé sur sa chemise","Lui rappelle qu’il faut tout signer","Les crampons dépassent de la valise"],
  verse2:["Le stagiaire envoie le bon fichier","Les collègues ont déjà pris le train","Mais en ouvrant son sac au guichet","Franky trouve un mot de son voisin","Il fallait tout envoyer pour demain"],
  chorus:[phrase,"Le fichier revient chaque vendredi","Dans sa poche il a pris un taxi"],
};
function studio(){
  const room=newRoom();
  room.phase="studio";
  room.teams=[0,1].map(i=>({
    id:crypto.randomUUID(),token:"private-"+i,name:"Franky "+i,work:"draft",ready:true,avatar:i,members:2,
    choices:{style:"rap",language:"fr",phrase},story:["Le vestiaire du vendredi"],
    writingContext:"Un dossier oublié",draft:{title:"Un soir",verse:["Franky","Au bureau"],split:1,chorus:[phrase]},
  }));
  return room;
}

test("One validation completes sparse edits, preserves the hook and delivers even two short takes on the tablet and stage",async t=>{
  let revision=0,room=studio(),writes=0,track;
  const sent=[],briefs=[],pending=[];
  const env={LYRIC_TOKEN:"local",KIE_API_KEY:"local",LIVE_HOST_CODE:"host",data:{
    async readRoom(){return {revision,payload:structuredClone(room)};},
    async writeRoom(base,payload){if(base!==revision)return null; room=structuredClone(payload);return ++revision;},
    async putTrack(file,bytes){writes++;track=bytes;},
    async getTrack(file,start,length){return track.subarray(start,start+length);},
  }};
  const initial=room.teams[0];
  initial.error="Le morceau dure moins de 60 secondes. Vos paroles sont sauvegardées.";
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    const path=new URL(url);
    if(path.hostname==="ai-gateway.vercel.sh"){
      briefs.push(JSON.parse(JSON.parse(options.body).messages[1].content));
      return Response.json({choices:[{message:{content:JSON.stringify(complete)}}]});
    }
    if(path.hostname==="cdn1.suno.ai")return new Response(clip(Number(path.pathname.slice(1))));
    assert.equal(path.hostname,"api.kie.ai");
    if(options.method==="POST"){
      sent.push(JSON.parse(options.body));
      return Response.json({code:200,data:{taskId:"one-paid-task"}});
    }
    return Response.json({code:200,data:{state:"success",response:{data:[48,59.976].map(n=>({
      duration:72,audio_url:"https://cdn1.suno.ai/"+n,
    }))}}});
  });
  const origin="https://localhost/api/live/";
  async function call(path,body,host=false){
    const response=await app.fetch(new Request(origin+path,{
      method:body?"POST":"GET",headers:{"content-type":"application/json",...(host?{"x-live-host":"host"}:{"x-live-team":initial.token})},
      body:body?JSON.stringify(body):undefined,
    }),env,{waitUntil:p=>pending.push(p)});
    assert.equal(response.status,200,path);
    return path.startsWith("audio/")?Buffer.from(await response.arrayBuffer()):response.json();
  }
  async function drain(){while(pending.length)await Promise.all(pending.splice(0));}
  let time=Date.now();
  t.mock.method(Date,"now",()=>time);
  await Promise.all([call("team",input),call("team",input)]);
  await drain();
  assert.equal(briefs.length,1);
  assert.equal(briefs[0].versionÀCompléter.verse1[0],input.verse);
  assert.equal(briefs[0].souvenirs[0],initial.story[0]);
  assert.equal(briefs[0].brief,initial.writingContext);
  assert.equal(sent.length,1);
  assert.equal(sent[0].input.title,input.title);
  assert.ok(sent[0].input.lyrics.includes(complete.verse2.at(-1)));
  assert.equal(sent[0].input.lyrics.split(phrase).length,3);
  time+=5000;
  await call("state");
  await drain();
  const {me}=await call("state");
  assert.equal(me.work,"done");
  assert.equal(me.error,null);
  assert.equal(me.versions[0].duration,59.976);
  assert.equal(writes,1);
  assert.ok((await call("audio/"+initial.id+"/0")).equals(clip(59.976)));
  await call("host",{action:"show"},true);
  const stage=await call("host",{action:"play",team:initial.id},true);
  assert.equal(stage.performance.vocalSeconds,59.976);
  assert.ok(stage.performance.lines.includes(phrase));
  assert.ok((await call("audio/"+initial.id+"/selected")).equals(clip(59.976)));
  assert.equal(sent.length,1);
});

test("A full take wins without editing and a corrupt file never substitutes for music",async t=>{
  const tracks=[clip(55),clip(61)];
  let stored;
  t.mock.method(globalThis,"fetch",async url=>new Response(tracks[Number(new URL(url).pathname.slice(1))]));
  const finish=()=>finishMusic({data:{async putTrack(file,bytes){stored=bytes;}}},"room",{id:"job"},
    {response:{data:tracks.map((_,i)=>({audio_url:"https://cdn1.suno.ai/"+i}))}});
  const [track]=await finish();
  assert.equal(track.duration,inspectMp3(tracks[1]).duration);
  assert.ok(tracks[1].equals(stored));
  stored=null;
  tracks.fill(Buffer.from("broken"));
  await assert.rejects(finish);
  assert.equal(stored,null);
});

test("A long writing task keeps its place and releasing the team cancels the pending paid step",()=>{
  const room=studio();
  const game=createEngine(room,{writing:true,music:true});
  const [first,other]=room.teams;
  game.handleTeam("generate",first,input);
  game.handleTeam("generate",other,{...input,verse:complete.verse1.join("\n"),verse2:complete.verse2.join("\n"),chorus:complete.chorus.join("\n")});
  assert.equal(other.job.stage,"queued");
  first.job.stage="starting";
  game.hostAction("release",{team:first.id,confirm:true});
  game.finishLyrics(first,first.draft);
  assert.equal(first.job,undefined);
  assert.equal(other.job.stage,"new");
});
