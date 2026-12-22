import assert from "node:assert/strict";
import {test} from "node:test";
import {setTimeout as delay} from "node:timers/promises";
import {newRoom} from "../lib/room.mjs";
import app from "../lib/server.mjs";

const local = "http://localhost/api/live/";
function submit(data,path,body,token=""){
  return app.fetch(new Request(local+path,{
    method:"POST",headers:{"content-type":"application/json","x-live-team":token},
    body:JSON.stringify(body),
  }),{data},{});
}
function state(data, token = "") {
  const request = new Request(local+"state", {headers:{"x-live-team":token}});
  return app.fetch(request,{data},{});
}

test("a burst of 30 tablets shares the read but not the user's response", async () => {
  const payload = newRoom();
  payload.phase = "lobby";
  payload.teams = Array.from({length:30}, (_,i) => ({
    id:"team-"+i, token:"local-"+i, name:"Équipe "+i, members:3, seenAt:Date.now(),
  }));
  let reads=0;
  const data = {async readRoom(){reads++;return {revision:1,payload}}};
  const all = await Promise.all(payload.teams.map(async team => {
    const r = await state(data, team.token);
    assert.equal(r.status,200);
    const body = await r.json();
    assert.ok(body.teams.every(t=>!("token" in t)));
    return body.me.id;
  }));
  assert.deepEqual(all,payload.teams.map(t=>t.id));
  assert.equal(reads,1);
  const anonymous = await (await state(data)).json();
  assert.equal(anonymous.me,undefined);
  assert.equal(reads,1);
  const other = newRoom();
  const otherData = {async readRoom(){return {revision:0,payload:other}}};
  assert.equal((await (await state(otherData)).json()).id,other.id);
});

test("a late poll cannot replace a newer write and writes do not queue behind polls", async () => {
  const payload = newRoom();
  let finish;
  const slow = new Promise(resolve=>{finish=resolve});
  let reads=0;
  const data = {
    async readRoom(){ return ++reads===1 ? slow : {revision:1,payload} },
    async writeRoom(revision, room){
      assert.equal(revision,1);
      assert.equal(room.phase,"lobby");
      return 2;
    },
  };
  const early = state(data);
  const host = new Request(local+"host", {
    method:"POST",body:JSON.stringify({action:"open"}),
    headers:{"content-type":"application/json","x-live-host":"fixture"},
  });
  const r = await app.fetch(host,{data,LIVE_HOST_CODE:"fixture"},{});
  assert.equal(r.status,200);
  finish({revision:1,payload});
  assert.equal((await (await early).json()).phase,"lobby");
  assert.equal((await (await state(data)).json()).phase,"lobby");
  assert.equal(reads,2);
});

test("30 concurrent registrations get 30 unique tokens and one invalid join does not abort the others",async()=>{
  const payload=newRoom();
  payload.phase="lobby";
  let reads=0,writes=0;
  const data={
    async readRoom(){reads++;await delay(5);return {revision:3,payload}},
    async writeRoom(revision,room){
      writes++;
      assert.equal(revision,3);
      assert.equal(room.teams.length,30);
      return 4;
    },
  };
  const responses=await Promise.all(Array.from({length:31},(_,i)=>
    submit(data,"join",{members:1,avatar:i%30,name:"Équipe "+i%30})));
  const tokens=await Promise.all(responses.filter(r=>r.status===201).map(async r=>(await r.json()).token));
  assert.equal(new Set(tokens).size,30);
  assert.equal(responses.filter(r=>r.status===400).length,1);
  assert.equal(reads,1);
  assert.equal(writes,1);
});

test("29 simultaneous ratings survive a competing write, invalid ratings and duplicate votes",async()=>{
  const payload=newRoom();
  payload.teams=Array.from({length:30},(_,i)=>({
    id:"team-"+i,token:"local-"+i,name:"Équipe "+i,avatar:i,members:4,seenAt:Date.now(),
  }));
  payload.phase="rating";
  payload.target="team-0";
  payload.scores[payload.target]={};
  let revision=0,reads=0,writes=0;
  const data={
    async readRoom(){reads++;await delay(5);return {revision,payload}},
    async writeRoom(base,room){
      assert.equal(base,revision);
      writes++;
      revision++;
      if(writes===1){
        // A different instance already committed a vote after our read.
        payload.rev++;
        payload.scores[payload.target]["team-1"]=3;
        return null;
      }
      const votes=room.scores[payload.target];
      assert.equal(votes["team-1"],3);
      assert.ok(!("team-0" in votes));
      assert.equal(Object.keys(votes).length,29);
      return revision;
    }
  };
  const vote=(token,value)=>submit(data,"team",{action:"rate",target:payload.target,value},token);
  const results=await Promise.all([
    vote("not-registered",4),vote("local-3",11),
    ...payload.teams.map(t=>vote(t.token,7)),vote("local-3",7),
  ]);
  assert.equal(results.filter(r=>r.status===400).length,5);
  const accepted=await Promise.all(results.filter(r=>r.ok).map(r=>r.json()));
  assert.equal(new Set(accepted.map(body=>body.me.id)).size,28);
  assert.ok(accepted.every(({me})=>me.myScore===7));
  assert.equal(reads,2);
  assert.equal(writes,2);
});
