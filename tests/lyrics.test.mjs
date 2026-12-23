import assert from "node:assert/strict";
import {test} from "node:test";
import {composeLyrics} from "../lib/lyrics.mjs";
import {createEngine,newRoom} from "../lib/room.mjs";
import app from "../lib/server.mjs";

const french = {
  title:"Le badge à la cannelle",
  verse1:[
    "Mardi matin devant la porte",
    "Lina retourne son grand sac vert",
    "Je dors parmi les cornes de gazelle",
    "Dans une boîte en fer",
  ],
  verse2:[
    "Toute la compta attend dehors",
    "Un parfum de cannelle me trahit",
    "Lina présente la boîte au lecteur",
    "Et la porte applaudit",
  ],
  chorus:["Les chaises font les chœurs","Bip bip, ouvrez aux gourmands","La cannelle retient son souffle","Et la serrure bat des dents"],
};
const arabic = {
  title:"بطاقة في علبة الحلوى",
  verse1:[
    "صباح الثلاثاء في قلب الرباط",
    "لينا تفتش في حقيبتها الخضراء",
    "وأنا بطاقة ضاعت بين الحلوى",
    "أنام في علبة كعب الغزال",
  ],
  verse2:[
    "انتظر فريق الحسابات عند الباب",
    "وفضحتني رائحة القرفة في الحال",
    "رفعت لينا العلبة نحو القارئ",
    "ففتح الباب قبل أول لقمة",
  ],
  chorus:["حتى القهوة ترقص","افتح يا باب لعشاق الحلوى","أول لقمة من نصيب الحارس","والباقي لكل من انتظر معنا"],
};

function studio(song,writing=true){
  const room=newRoom();
  room.phase="studio";
  const team={
    id:crypto.randomUUID(),token:"local-tablet",name:"Les Dinos",members:4,avatar:1,
    work:"assigned",ready:true,seenAt:Date.now(),
    choices:{language:song===arabic?"ar":"fr",style:"chaabi",phrase:song.chorus[0]},
  };
  room.teams.push(team);
  return {engine:createEngine(room,{writing,music:true}),team,room};
}

const reply=song=>Response.json({choices:[{message:{content:JSON.stringify(song)}}]});
const input={mode:"keywords",text:"À Rabat, Lina a oublié son badge dans la boîte de cornes de gazelle.",fusion:"rock"};
function approval(draft){
  return {title:draft.title,verse:draft.verse.slice(0,draft.split).join("\n"),
    verse2:draft.verse.slice(draft.split).join("\n"),chorus:draft.chorus.join("\n")};
}

test("Live writing retries a forbidden model and queues no music before explicit approval",async t=>{
  t.mock.method(console,"warn",()=>{});
  const calls=[];
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    calls.push({url:String(url),body:JSON.parse(options.body)});
    if(calls.length===1)return Response.json({error:{message:"Model unavailable on this plan"}},{status:403});
    return reply(french);
  });
  let {room,team}=studio(french);
  let revision=0;
  const pending=[];
  const env={LYRIC_TOKEN:"local",KIE_API_KEY:"local",data:{
    async readRoom(){return {revision,payload:room}},
    async writeRoom(base,next){assert.equal(base,revision);room=next;return ++revision},
  }};
  const response=await app.fetch(new Request("http://localhost/api/live/team",{
    method:"POST",headers:{"content-type":"application/json","x-live-team":team.token},
    body:JSON.stringify({action:"write",...input}),
  }),env,{waitUntil:job=>pending.push(job)});
  assert.equal(response.status,200);
  assert.equal((await response.json()).me.work,"writing");
  await Promise.all(pending);
  assert.equal(calls.length,2);
  assert.notEqual(calls[0].body.model,calls[1].body.model);
  for(const {url,body} of calls){
    assert.equal(new URL(url).hostname,"ai-gateway.vercel.sh");
    assert.equal("interprète" in JSON.parse(body.messages[1].content),false);
    const prompt=body.messages.map(m=>m.content).join(" ");
    for(const detail of [input.text,team.choices.phrase,team.name,"Chaâbi de fête","Français"]){
      assert.ok(prompt.includes(detail),detail);
    }
  }
  const live=createEngine(room,{writing:true,music:true});
  const current=live.byToken(team.token);
  assert.equal(current.job,undefined);
  const {me}=live.stateFor(false,current);
  assert.equal(me.work,"draft");
  assert.equal(me.draft.title,french.title);
  assert.equal(me.draft.fusion,input.fusion);
  assert.deepEqual(me.draft.verse,[...french.verse1,...french.verse2]);
  assert.deepEqual(me.draft.chorus,french.chorus);
  const approved=approval(me.draft);
  approved.title="Bip bip à Rabat";
  approved.verse2=approved.verse2.replace("la porte applaudit","la porte nous sourit");
  live.handleTeam("generate",current,approved);
  assert.equal(current.job.type,"music");
  const request=current.job.request;
  assert.equal(request.title,approved.title);
  assert.doesNotMatch(request.style,/personified|undefined/);
  assert.match(request.style,/Moroccan chaabi/);
  assert.match(request.style,/arena rock/);
  assert.equal(request.lyrics,[
    "[Verse 1]",approved.verse,"","[Chorus]",approved.chorus,"",
    "[Verse 2]",approved.verse2,"","[Final Chorus]",approved.chorus,
  ].join("\n"));
});

test("Expanding a short Arabic draft keeps the edited title, sections and exact Arabic refrain",async t=>{
  const mock=t.mock.method(globalThis,"fetch",async()=>reply(arabic));
  const {engine,team}=studio(arabic);
  team.draft=engine.normalizeDraft(team,"الرباط",arabic.verse1,arabic.chorus,"rock");
  team.work="draft";
  const title="الثلاثاء في الرباط";
  engine.handleTeam("generate",team,{title,verse:arabic.verse1[0],verse2:arabic.verse2[0],chorus:arabic.chorus[0]});
  assert.equal(team.job.type,"lyrics");
  const draft=await composeLyrics({LYRIC_TOKEN:"local"},engine,team);
  assert.equal(mock.mock.callCount(),1);
  assert.equal(draft.title,title);
  assert.equal(draft.fusion,"rock");
  assert.deepEqual(draft.verse.slice(0,draft.split),arabic.verse1);
  assert.deepEqual(draft.verse.slice(draft.split),arabic.verse2);
  assert.deepEqual(draft.chorus,arabic.chorus);
  assert.equal(team.job.type,"lyrics");
});

test("A wrong-language answer is retried, keeping the audience's French phrase in an Arabic song",async t=>{
  t.mock.method(console,"warn",()=>{});
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>reply(++calls===1?french:arabic));
  const {engine,team}=studio(arabic);
  team.choices.phrase=french.chorus[0];
  engine.handleTeam("write",team,input);
  const draft=await composeLyrics({LYRIC_TOKEN:"local"},engine,team);
  assert.equal(calls,2);
  assert.deepEqual(draft.verse,[...arabic.verse1,...arabic.verse2]);
  assert.equal(draft.chorus.filter(line=>line===team.choices.phrase).length,1);
  assert.equal(team.job.type,"lyrics");
});

test("Complete lyrics can be reviewed offline and a changed hook is restored before music",t=>{
  const mock=t.mock.method(globalThis,"fetch",async()=>{throw Error("Unexpected network call")});
  const {engine,team}=studio(french,false);
  const text=["Couplet 1",...french.verse1,"Refrain",...french.chorus,"Couplet 2",...french.verse2].join("\n");
  engine.handleTeam("write",team,{text,mode:"lyrics",fusion:"rock"});
  assert.equal(team.work,"draft");
  assert.equal(team.job,undefined);
  assert.deepEqual(team.draft.verse,[...french.verse1,...french.verse2]);
  assert.deepEqual(team.draft.chorus,french.chorus);
  const approved=approval(team.draft);
  const edit=structuredClone(team);
  engine.handleTeam("generate",edit,{...approved,chorus:approved.chorus.replace("chaises","tables")});
  assert.equal(edit.job.type,"lyrics");
  assert.equal(edit.job.input.approved,true);
  engine.handleTeam("generate",team,approved);
  assert.equal(team.job.type,"music");
  assert.equal(mock.mock.callCount(),0);
});

test("A failed writing service falls back to a private, editable draft",async t=>{
  t.mock.method(console,"warn",()=>{});
  t.mock.method(globalThis,"fetch",async()=>new Response(null,{status:403}));
  const {room,team}=studio(french);
  const other={...team,id:crypto.randomUUID(),name:"Deuxième",token:"another-tablet"};
  room.teams.push(other);
  let saved=room,revision=0;
  const pending=[];
  const env={LYRIC_TOKEN:"test",data:{
    async readRoom(){return {revision,payload:saved}},
    async writeRoom(before,payload){assert.equal(before,revision);saved=payload;return ++revision},
  }};
  const result=await app.fetch(new Request("http://localhost/api/live/team",{
    method:"POST",headers:{"content-type":"application/json","x-live-team":team.token},
    body:JSON.stringify({action:"write",...input,mode:"lyrics"}),
  }),env,{waitUntil:job=>pending.push(job)});
  assert.equal(result.status,200);
  await Promise.all(pending);
  const restored=createEngine(saved);
  const owner=restored.stateFor(false,restored.byToken(team.token)).me;
  assert.equal(owner.work,"draft");
  assert.ok(owner.draft.chorus.includes(team.choices.phrase));
  assert.deepEqual(owner.brief,{...input,mode:"lyrics"});
  const states=[restored.stateFor(true,null),restored.stateFor(false,null),restored.stateFor(false,restored.byToken(other.token))];
  for(const state of states)assert.equal(JSON.stringify(state).includes(input.text),false);
});
