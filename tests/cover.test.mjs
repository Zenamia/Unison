import assert from "node:assert/strict";
import {test} from "node:test";
import app from "../lib/server.mjs";
import {newRoom} from "../lib/room.mjs";

const host={"x-live-host":"local-test"};
const team={"x-live-team":"local-team"};

function fixture(t){
  let revision=1;
  const id=crypto.randomUUID();
  const calls=[],pending=[],retired=[];
  // Old rooms can contain both queued and finished private art. Neither
  // should be read, exposed, nor cause a new request when staff reconnect.
  let room={...newRoom(),phase:"show",teams:[{
    id,name:"Atlas",token:team["x-live-team"],work:"assigned",members:4,ready:true,
    avatar:1,seenAt:Date.now(),choices:{style:"rock",language:"fr",phrase:"Café"},
    poster:{file:"old-source",show:true,version:"old-version",cover:{stage:"queued"}},
  },{
    id:crypto.randomUUID(),name:"Casa",token:"other",work:"assigned",members:4,ready:true,
    avatar:17,seenAt:Date.now(),choices:{style:"opera",language:"fr",phrase:"Thé"},
    poster:{file:"old-original",show:true,useCover:true,cover:{file:"old-art",stage:"ready"}},
  }]};
  const data={
    async readRoom(){return {payload:room,revision};},
    async writeRoom(base,next){if(base!==revision)return null;room=next;return ++revision;},
    async erasePoster(path){retired.push(path);},
  };
  const call=async(path,headers=team,method="GET",body)=>{
    const req=new Request("https://unisson.invalid/api/live/"+path,{method,
      headers:{"content-type":"application/json",...headers},
      body:body===undefined?undefined:JSON.stringify(body),
    });
    return app.fetch(req,{data,KIE_API_KEY:"fake",LIVE_HOST_CODE:"local-test"},
      {waitUntil(promise){pending.push(promise);}});
  };
  t.mock.method(globalThis,"fetch",async url=>{
    calls.push(url);
    throw Error("Unexpected external request");
  });
  return {id,roomId:room.id,call,retired,calls,drain:async()=>{
    while(pending.length)await Promise.all(pending.splice(0));
  }};
}

test("The former photo endpoints refuse reads, uploads, permission changes and old clients",async t=>{
  const g=fixture(t);
  for(const method of ["POST","PATCH","DELETE"]){
    const response=await g.call("poster",{...team,"x-unisson-cover":"requested"},method,{ai:true});
    assert.equal(response.status,404);
  }
  for(const method of ["GET","HEAD"]){
    for(const auth of [host,team,{}]){
      assert.equal((await g.call("poster/"+g.id,auth,method)).status,404);
    }
  }
  await g.drain();
  assert.deepEqual(g.calls,[]);
  assert.deepEqual(g.retired,[]);
});

test("The screen receives the avatar and style without old photos or image jobs",async t=>{
  const g=fixture(t);
  const stage=await (await g.call("state",host)).json();
  const pad=await (await g.call("state",team)).json();
  assert.equal(stage.teams[0].avatar,1);
  assert.equal(stage.teams[0].style,"rock");
  assert.equal(stage.teams[1].style,"opera");
  assert.equal(stage.teams[0].choices,undefined);
  assert.doesNotMatch(JSON.stringify([stage,pad]),/poster|old-source|old-art/i);
  await g.drain();
  assert.deepEqual(g.calls,[]);
  assert.deepEqual(g.retired,[]);
});

test("Only an explicit, confirmed reset retires media of a legacy room",async t=>{
  const g=fixture(t);
  const reset={action:"reset",confirm:true,roomId:g.roomId};
  assert.equal((await g.call("host",host,"POST",{...reset,confirm:false})).status,400);
  await g.drain();
  assert.deepEqual(g.retired,[]);
  assert.equal((await g.call("host",host,"POST",reset)).status,200);
  await g.drain();
  assert.deepEqual(g.retired,["old-source","old-original","old-art"]);
  assert.deepEqual(g.calls,[]);
});
