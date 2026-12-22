import assert from "node:assert/strict";
import {test} from "node:test";
import {newRoom} from "../lib/room.mjs";
import app from "../lib/server.mjs";

const host={"x-live-host":"fixture"};
const tablet=token=>({"x-live-team":token});
function session(payload=newRoom()){
  let revision=0;
  const data={
    async readRoom(){return {revision,payload}},
    async writeRoom(base,next){
      if(base!==revision)return null;
      payload=next;
      return ++revision;
    },
    async getTrack(file,start,length){
      return new TextEncoder().encode(file.slice(start,start+length));
    },
  };
  return (path,headers={},body,method=body?"POST":"GET")=>app.fetch(
    new Request("http://localhost/api/live/"+path,{
      method,headers:{"content-type":"application/json",...headers},body:JSON.stringify(body),
    }),{data,LIVE_HOST_CODE:host["x-live-host"]},{waitUntil(){}}
  );
}

function assertRestricted(state){
  assert.deepEqual(Object.keys(state).sort(),["host","id","phase","rev","teams","time"]);
  assert.equal(state.host,false);
  assert.deepEqual(state.teams,[]);
}

test("anonymous state supports signup without exposing the roster, votes or drafts",async()=>{
  const call=session();
  await call("host",host,{action:"open"});
  const lobby=await (await call("state")).json();
  assert.equal(lobby.phase,"lobby");
  assertRestricted(lobby);
  const join=async name=>(await call("join",{},{name,avatar:0,members:3})).json();
  const first=await join("A");
  const second=await join("B");
  const [anonymous,participant,control]=await Promise.all([
    call("state",tablet("expired")),call("state",tablet(first.token)),call("state",host),
  ]).then(responses=>Promise.all(responses.map(r=>r.json())));
  assertRestricted(anonymous);
  assert.equal(participant.me.name,"A");
  assert.equal(control.host,true);
  assert.equal(control.participants,6);
  assert.equal(control.teams.length,2);
  const settings=await call("host",{...host,"x-live-panel":"control"},{action:"settings",participants:10,seconds:12});
  assert.equal((await settings.json()).settings.seconds,12);
  const team=participant.me.id;
  await call("host",host,{action:"release",team,confirm:true});
  const released=await (await call("state",tablet(first.token))).json();
  assert.deepEqual(released.me,{released:true});
  assert.deepEqual(released.teams,[]);
  await call("host",host,{action:"returnTeam",team});
  assert.equal((await (await call("state",tablet(first.token))).json()).me.id,team);
  await call("host",host,{action:"draw"});
  await call("host",host,{action:"next"});
  assert.ok((await (await call("state",tablet(second.token))).json()).round);
  assertRestricted(await (await call("state",{"x-live-host":"incorrect"})).json());
});

test("numbered takes stay private and native playback follows the current projection",async()=>{
  const room=newRoom();
  room.phase="show";
  const [a,b]=room.teams=["A","B"].map(name=>({
    id:crypto.randomUUID(),name,token:"local-"+name,seenAt:Date.now(),members:2,
    work:"done",draft:{title:"Titre "+name,verse:["Verse"],chorus:["Refrain"]},
    tracks:["take0","take1"].map(file=>({file,duration:60,size:file.length})),selected:1,
  }));
  const call=session(room);
  const audio="audio/"+a.id+"/";
  const selected=audio+"selected";
  assert.equal((await call(selected)).status,404);
  assert.equal((await call(audio+"0",tablet(a.token))).status,200);
  const play=await (await call("host",host,{action:"play",team:a.id})).json();
  assert.equal(play.performance.lines[0],"Verse");
  assertRestricted(await (await call("state")).json());
  for(const take of ["0","1"]){
    assert.equal((await call(audio+take)).status,404);
    assert.equal((await call(audio+take,tablet(b.token),undefined,"HEAD")).status,404);
    assert.equal(await (await call(audio+take,tablet(a.token))).text(),"take"+take);
    assert.equal(await (await call(audio+take,host)).text(),"take"+take);
  }
  assert.equal(await (await call(selected)).text(),"take1");
  assert.equal((await call(selected,{},undefined,"HEAD")).status,200);
  const range=await call(selected,{range:"bytes=3-4"});
  assert.equal(range.status,206);
  assert.equal(range.headers.get("content-range"),"bytes 3-4/5");
  assert.equal(await range.text(),"e1");
  await call("host",host,{action:"play",team:b.id});
  assert.equal((await call(selected)).status,404);
  const other="audio/"+b.id+"/selected";
  assert.equal((await call(other)).status,200);
  await call("host",host,{action:"vote"});
  assert.equal((await call(other,{range:"bytes=0-"})).status,404);
  await call("host",host,{action:"closeVote"});
  await call("host",host,{action:"ranking"});
  assertRestricted(await (await call("state")).json());
  assert.equal((await (await call("state",tablet(a.token))).json()).ranking.length,2);
});
