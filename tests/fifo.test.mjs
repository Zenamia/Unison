import assert from "node:assert/strict";
import {test} from "node:test";
import app from "../lib/server.mjs";
import {createEngine,newRoom} from "../lib/room.mjs";

const verse=[
  "Ce matin la porte reste fermée",
  "Notre train attend encore en gare",
  "On tapote le badge de Lina",
  "Une boîte se cache au fond",
  "Une corne de gazelle apparaît",
  "Les gourmands se mettent à chanter",
  "Enfin le portillon se décide",
  "Les voyageurs applaudissent dans le couloir",
];
const chorus=["Le badge à la cannelle","Ouvrez la porte aux gourmands","La boîte revient en dansant","Et le parfum nous rappelle"];
function approval(i){
  return {action:"generate",title:"Titre "+i,verse:verse.slice(0,4).join("\n"),verse2:verse.slice(4).join("\n"),chorus:chorus.join("\n")};
}
function studio(count){
  const room=newRoom();
  room.phase="studio";
  room.teams=Array.from({length:count},(_,i)=>({
    id:crypto.randomUUID(),name:"Équipe "+i,token:"local-"+i,members:1,avatar:i,
    work:"draft",ready:true,seenAt:Date.now(),choices:{style:"pop",language:"fr",phrase:chorus[0]},
    draft:{title:"Titre "+i,verse,chorus,split:4},writingContext:"Idée "+i,
  }));
  return room;
}

// Syntactically valid MPEG-1 layer III frames at 32 kHz and 32 kbps.
const clip=new Uint8Array(1700*144);
for(let i=0;i<clip.length;i+=144)clip.set([255,251,24,0],i);

function live(t,count,options={}){
  let time=Date.now();
  t.mock.method(Date,"now",()=>time);
  let room=studio(count),revision=0;
  const sent=[],stored=[],workers=[],completed=new Set();
  const fake=data=>Response.json({code:200,data});
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    const path=new URL(url);
    if(path.hostname==="cdn1.suno.ai")return new Response(clip);
    assert.equal(path.hostname,"api.kie.ai");
    if(init.method==="POST"){
      const {model,input}=JSON.parse(init.body);
      if(model==="ai-music-api/timeStamped-lyrics"){
        const alignedWords=[...verse.slice(0,4),...chorus,...verse.slice(4)].map((word,i)=>({word,startS:5*i,endS:5*i+3}));
        return fake(input.audio_id==="verified"?{alignedWords}:{});
      }
      assert.equal(model,"ai-music-api/generate");
      const index=Number(input.title.split(" ")[1]);
      sent.push(index);
      return options.start?.(index,sent)??fake({taskId:String(index)});
    }
    const id=Number(path.searchParams.get("taskId"));
    const response=options.poll?.(id);
    if(response)return response;
    if(options.fail===id)return fake({state:"fail"});
    if(!completed.has(id))return fake({state:"generating"});
    const tracks=options.twoTakes?[{id:"other"},{id:"verified"}]:[{}];
    return fake({state:"success",response:{data:tracks.map(track=>({...track,audio_url:"https://cdn1.suno.ai/fixture.mp3"}))}});
  });
  const data={
    async readRoom(){return {revision,payload:structuredClone(room)};},
    async writeRoom(base,next){
      if(base!==revision)return null;
      assert.ok(JSON.stringify(next).length<=300000);
      room=structuredClone(next);
      return ++revision;
    },
    async putTrack(path){stored.push(path);},
  };
  async function request(body,i,store=data,panel="screen"){
    const headers={"content-type":"application/json",...(i===undefined?{"x-live-host":"test"}:{"x-live-team":"local-"+i})};
    if(i===undefined)headers["x-live-panel"]=panel;
    const path=body?(i===undefined?"host":"team"):"state";
    const result=await app.fetch(new Request("http://localhost/api/live/"+path,{
      method:body?"POST":"GET",headers,body:JSON.stringify(body),
    }),{KIE_API_KEY:"local",LIVE_HOST_CODE:"test",data:store},{waitUntil:task=>workers.push(task)});
    return {status:result.status,state:await result.json()};
  }
  async function drain(){
    while(workers.length)await Promise.all(workers.splice(0));
  }
  async function tick(seconds=10){
    time+=seconds*1000;
    const result=await request(undefined);
    await drain();
    assert.equal(result.status,200);
  }
  return {get room(){return room;},sent,stored,completed,request,drain,tick,
    resume:(confirm=true)=>request({action:"resumeMusic",confirm},undefined,data,"control"),
    approve:(i,cold=false)=>request(approval(i),i,cold?{...data}:data)};
}

test("generation shows neutral progress and reserves provider diagnostics for the host",async t=>{
  const f=live(t,2,{fail:1});
  await Promise.all([f.approve(0),f.approve(1)]);
  await f.drain();
  await f.tick();
  assert.equal(f.room.teams[0].progress,"Votre chanson prend vie…");
  const player=(await f.request(undefined,0)).state;
  assert.equal(player.me.progress,"Votre chanson prend vie…");
  const other=(await f.request(undefined,1)).state;
  assert.match(other.me.error,/régie/);
  assert.doesNotMatch(JSON.stringify([player,other]),/Suno|Kie/i);
  const host=(await f.request()).state;
  assert.match(host.teamErrors[other.me.id],/Kie/);
  assert.equal(f.room.teams[1].lastMusicAttempt.taskId,"1");
  assert.doesNotMatch(JSON.stringify([host,player,other]),/lastMusicAttempt|taskId/);
});

test("a saved room keeps its songs and translates only legacy provider feedback",()=>{
  const room=studio(3);
  const [active,short,mismatch]=room.teams;
  active.progress="Suno compose et chante le morceau…";
  active.draft.title="Suno mon ami";
  short.error="Suno a renvoyé des versions de moins de 60 secondes. Les paroles sont conservées pour une nouvelle génération.";
  mismatch.error="Les versions Suno s’écartent des paroles validées. Les paroles sont conservées pour une nouvelle génération.";
  const engine=createEngine(room);
  const host=engine.stateFor(true);
  assert.equal(host.teams[0].progress,"Votre chanson prend vie…");
  assert.equal(engine.stateFor(false,active).me.draft.title,"Suno mon ami");
  for(const [team,reason] of [[short,/enrichira/],[mismatch,/diffèrent/]]){
    const player=engine.stateFor(false,team);
    if(team===short)assert.equal(player.me.error,null);
    else assert.equal(player.me.error,host.teamErrors[team.id]);
    assert.match(host.teamErrors[team.id],reason);
    assert.doesNotMatch(player.me.error??"",/Suno/i);
    assert.equal(player.teams[0].progress,"Votre chanson prend vie…");
  }
});

test("30 simultaneous approvals persist in submission order, dispatch in pairs and survive slow generations",async t=>{
  const f=live(t,30);
  const order=Array.from({length:30},(_,i)=>29-i);
  const results=await Promise.all([...order,29,28,0].map(i=>f.approve(i)));
  await f.drain();
  assert.ok(results.every(({status,state})=>status===200&&state.me.work==="generating"&&!state.me.error));
  assert.equal(results[2].state.me.queued,true);
  assert.deepEqual(f.sent,order.slice(0,2));
  assert.equal(f.room.teams.filter(team=>team.job?.stage==="queued").length,28);
  for(let i=0;i<30;i+=2){
    // The second team finishes first. A third may not occupy its slot.
    f.completed.add(order[i+1]);
    await f.tick(60);
    assert.equal(f.room.teams[order[i+1]].work,"done");
    assert.deepEqual(f.sent,order.slice(0,i+2));
    f.completed.add(order[i]);
    await f.tick(60);
    assert.deepEqual(f.sent,order.slice(0,i+4));
  }
  assert.equal(f.stored.length,30);
  assert.ok(f.room.teams.every(team=>team.work==="done"&&!team.job&&team.tracks.length===1));
  assert.equal((await f.approve(29)).status,200);
  await f.drain();
  assert.equal(f.sent.length,30);
});

test("30 cold instances and duplicate approvals share two durable music leases",async t=>{
  const f=live(t,30);
  const results=await Promise.all(Array.from({length:34},(_,i)=>f.approve(i%30,true)));
  await f.drain();
  assert.ok(results.every(r=>r.status===200));
  assert.equal(f.sent.length,2);
  assert.equal(new Set(f.sent).size,2);
  assert.equal(f.room.teams.filter(team=>team.job.stage==="queued").length,28);
  assert.equal(f.room.teams.filter(team=>team.job.stage==="poll").length,2);
});

test("a missing paid acknowledgement requires a host check and does not block the queue",async t=>{
  const f=live(t,4,{start:i=>{if(i===0)throw Error("lost connection");},fail:1});
  await Promise.all([0,1,2,3].map(i=>f.approve(i)));
  await f.drain();
  assert.deepEqual(f.sent,[0,1]);
  const first=f.room.teams[0];
  assert.equal(first.musicHold,true);
  assert.ok(first.draft);
  assert.equal((await f.approve(0)).status,400);
  await f.tick();
  assert.deepEqual(f.sent,[0,1,2,3]);
  assert.equal(f.room.teams[1].work,"error");
  const host=(await f.request()).state;
  assert.ok(host.teams[0].musicHold);
  assert.match(host.teamErrors[first.id],/historique/);
  const action={action:"unlockMusic",team:first.id};
  assert.equal((await f.request(action)).status,400);
  assert.equal((await f.request({...action,confirm:true})).status,200);
  assert.equal(f.room.teams[0].work,"draft");
  assert.deepEqual(f.sent,[0,1,2,3]);
});

test("an explicit rate-limit rejection can retry safely and stores only the verified take",async t=>{
  const f=live(t,1,{start:(_,sent)=>sent.length===1?Response.json({code:429}):undefined,twoTakes:true});
  await f.approve(0);
  await f.drain();
  await f.tick(10);
  assert.deepEqual(f.sent,[0]);
  await f.tick(5);
  assert.deepEqual(f.sent,[0,0]);
  f.completed.add(0);
  await f.tick();
  assert.equal(f.stored.length,1);
  const {state}=await f.request(undefined,0);
  assert.equal(state.me.versions.length,1);
  assert.equal(state.me.versions[0].lyricsCheck,"checked");
});

test("two credit rejections freeze the original batch and later approvals until an operator resumes",async t=>{
  let denied=true;
  const f=live(t,5,{start:i=>denied?(i===2?Response.json({code:402}):new Response(null,{status:402})):undefined});
  await Promise.all([2,0,3,1].map(i=>f.approve(i)));
  await f.drain();
  const ids=f.room.teams.slice(0,4).map(team=>team.job.id);
  assert.deepEqual(f.sent,[2,0]);
  assert.ok(f.room.musicPaused);
  assert.equal((await f.approve(4,true)).status,200);
  await f.tick(1800);
  const host=(await f.request()).state;
  assert.equal(host.musicPaused,true);
  assert.ok(host.teams.every(team=>team.work==="generating"&&team.queued));
  const tablet=(await f.approve(2,true)).state;
  assert.equal(tablet.me.draft.title,"Titre 2");
  assert.match(tablet.me.progress,/pause/);
  assert.doesNotMatch(JSON.stringify(tablet),/crédits|Kie|musicPaused/i);
  assert.equal((await f.resume(false)).status,400);
  assert.equal((await f.request({action:"resumeMusic",confirm:true})).status,400);
  assert.equal((await f.request({action:"resumeMusic",confirm:true},0)).status,400);
  await f.drain();
  assert.deepEqual(f.sent,[2,0]);
  denied=false;
  const resumes=await Promise.all([f.resume(),f.resume()]);
  assert.deepEqual(resumes.map(r=>r.status).sort(),[200,400]);
  await f.drain();
  assert.deepEqual(f.room.teams.slice(0,4).map(team=>team.job.id),ids);
  assert.deepEqual(f.sent,[2,0,2,0]);
  assert.equal((await f.request()).state.musicPaused,false);
  for(const team of [2,0,3,1,4]){
    f.completed.add(team);
    await f.tick();
  }
  assert.deepEqual(f.sent,[2,0,2,0,3,1,4]);
  assert.equal(f.stored.length,5);
});

test("a 402 on an accepted task preserves its ID and never repeats a paid POST",async t=>{
  const polls=[];
  let denied=true;
  const f=live(t,3,{poll:id=>{
    polls.push(id);
    if(id===0&&denied)return Response.json({code:"402"});
  }});
  await Promise.all([0,1,2].map(i=>f.approve(i)));
  await f.drain();
  await f.tick();
  const host=(await f.request()).state;
  assert.equal(host.musicPaused,true);
  assert.deepEqual(host.teams.map(team=>team.queued),[true,false,true]);
  assert.equal(f.room.teams[0].job.taskId,"0");
  f.completed.add(1);
  await f.tick(15);
  assert.equal(f.room.teams[1].work,"done");
  await f.tick(3600);
  assert.deepEqual(f.sent,[0,1]);
  assert.deepEqual(polls,[0,1,1]);
  denied=false;
  await f.resume();
  await f.drain();
  assert.deepEqual(polls,[0,1,1,0]);
  assert.equal(f.room.teams[0].job.stage,"poll");
  assert.deepEqual(f.sent,[0,1]);
  f.completed.add(0);
  await f.tick();
  assert.deepEqual(f.sent,[0,1,2]);
  assert.equal(f.stored.length,2);
});

test("a paid partner completes during a credit pause and only the rejected member is retried",async t=>{
  const f=live(t,3,{start:(i,sent)=>i===1&&sent.length===2?Response.json({code:402}):undefined});
  await Promise.all([0,1,2].map(i=>f.approve(i)));
  await f.drain();
  f.completed.add(0);
  await f.tick();
  assert.equal(f.room.teams[0].work,"done");
  assert.deepEqual(f.sent,[0,1]);
  await f.resume();
  await f.drain();
  assert.deepEqual(f.sent,[0,1,1]);
  f.completed.add(1);
  await f.tick();
  assert.deepEqual(f.sent,[0,1,1,2]);
});

test("legacy credit errors keep the draft private and do not create a new request",()=>{
  const room=studio(2),engine=createEngine(room,{music:true});
  const team=room.teams[0];
  team.error="Le compte Kie.ai n’a pas assez de crédits.";
  team.work="error";
  assert.equal(engine.stateFor(true).teamErrors[team.id],team.error);
  const player=engine.stateFor(false,team).me;
  assert.doesNotMatch(player.error,/Kie|crédits/);
  assert.equal(player.draft.title,"Titre 0");
  room.musicPaused=true;
  engine.hostAction("resumeMusic",{confirm:true},"control");
  assert.equal(team.job,undefined);
  engine.handleTeam("generate",team,approval(0));
  assert.equal(team.job.stage,"new");
});

test("release cancels waiting work but the in-flight partner still occupies the batch",async t=>{
  const f=live(t,5);
  await f.approve(0);
  await f.drain();
  assert.deepEqual(f.sent,[0]);
  await Promise.all([1,2,3,4].map(i=>f.approve(i)));
  await f.drain();
  for(const i of [0,2])await f.request({action:"release",team:f.room.teams[i].id,confirm:true});
  assert.equal(f.room.teams[2].job,undefined);
  assert.equal(f.room.teams[2].work,"draft");
  f.completed.add(1);
  await f.tick();
  assert.deepEqual(f.sent,[0,1]);
  f.completed.add(0);
  await f.tick();
  assert.deepEqual(f.sent,[0,1,3,4]);
});

test("studio stays open for unfinished work during playback and rating, but a played title is locked",()=>{
  const room=studio(4),engine=createEngine(room,{music:true});
  const [played,...others]=room.teams;
  played.tracks=[{file:"track",duration:62}];
  played.work="done";
  engine.hostAction("show",{});
  engine.hostAction("play",{team:played.id});
  for(const [i,team] of others.entries()){
    assert.equal(engine.stateFor(false,team).me.brief.text,team.writingContext);
    assert.throws(()=>engine.handleTeam("revise",played,{}));
    engine.handleTeam("generate",team,approval(i+1));
    if(i===0)engine.hostAction("vote",{});
    if(i===1){
      engine.handleTeam("rate",team,{target:played.id,value:9});
      engine.hostAction("closeVote",{});
      assert.equal(room.scores[played.id][team.id],9);
    }
  }
  assert.equal(others[2].job.stage,"queued");
});

test("30 one-line approvals with no remote writer keep FIFO and generate once per team",async t=>{
  const f=live(t,30);
  const order=Array.from({length:30},(_,i)=>29-i);
  const submit=i=>f.request({action:"generate",title:"Titre "+i,verse:"Le badge de Lina",verse2:"",chorus:""},i);
  const responses=await Promise.all([...order,29,28,0].map(submit));
  assert.ok(responses.every(r=>r.status===200));
  await f.drain();
  for(const i of order)f.completed.add(i);
  for(let step=0;step<65&&f.stored.length<30;step++){
    assert.ok(f.room.teams.filter(t=>t.job?.type==="music"&&t.job.stage!=="queued").length<=2);
    await f.tick(4);
  }
  assert.deepEqual(f.sent,order);
  assert.equal(f.stored.length,30);
  assert.ok(f.room.teams.every(t=>t.work==="done"&&t.draft.verse.includes("Le badge de Lina")&&t.draft.chorus.includes(chorus[0])));
});
