import assert from "node:assert/strict";
import {test} from "node:test";
import app from "../lib/server.mjs";
import {newRoom} from "../lib/room.mjs";

const host={"x-live-host":"local-test"};
const team={"x-live-team":"local-team"};
const jpeg=id=>Uint8Array.of(255,216,255,192,0,8,8,0,12,0,9,id,255,217);
const success=data=>Response.json({code:200,data});

function fixture(t,{fail=false,style=true}={}){
  let now=Date.now(),revision=1;
  t.mock.method(Date,"now",()=>now);
  const id=crypto.randomUUID();
  const calls=[],pending=[],files=new Map();
  let room={...newRoom(),phase:style?"studio":"lobby",teams:[{
    id,name:"Atlas 234",token:team["x-live-team"],work:"assigned",members:4,ready:true,
    avatar:1,seenAt:now,choices:style?{style:"rock",language:"fr",phrase:"Café"}:undefined,
  }]};
  const data={
    async readRoom(){return {payload:room,revision};},
    async writeRoom(base,next){if(base!==revision)return null;room=next;return ++revision;},
    async getPoster(path){return files.get(path);},
    async putPoster(path,bytes){files.set(path,bytes);},
    async erasePoster(path){files.delete(path);},
  };
  const call=async(path,headers=team,method="GET",body)=>{
    const req=new Request("https://unisson.invalid/api/live/"+path,{method,
      headers:{"content-type":method==="POST"?"image/jpeg":"application/json",...headers},
      body:method==="PATCH"?JSON.stringify(body):body,
    });
    return app.fetch(req,{data,KIE_API_KEY:"fake-test-key",LIVE_HOST_CODE:"local-test"},
      {waitUntil(promise){pending.push(promise);}});
  };
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    calls.push([url,opts]);
    if(url.endsWith("file-base64-upload"))return success({downloadUrl:"https://tempfile.redpandaai.co/source.jpg"});
    if(url.endsWith("createTask")){
      if(fail)throw new TypeError("unconfirmed request");
      return success({taskId:"picture-1"});
    }
    if(url.endsWith("recordInfo?taskId=picture-1"))
      return success({state:"success",resultJson:JSON.stringify({resultUrls:["https://tempfile.aiquickdraw.com/cover.jpg"]})});
    if(url==="https://tempfile.aiquickdraw.com/cover.jpg")return new Response(jpeg(2));
    throw Error("Unexpected URL");
  });
  return {calls,files,id,call,photo:"poster/"+id,
    push:async(ai=false)=> (await (await call("poster",ai?{...team,"x-unisson-cover":"requested"}:team,"POST",jpeg(1))).json()).me.poster,
    patch:async options=>call("poster",team,"PATCH",options),
    state:async (auth=team)=>(await call("state",auth)).json(),
    tick:async (ms=0)=>{
      now+=ms;
      // Concurrent team and stage polls, one billable claim only.
      await Promise.all(Array.from({length:15},()=>call("state",host)));
      while(pending.length)await Promise.all(pending.splice(0));
    },
  };
}

test("Original stays private, Kie needs consent, projection requires approval of the displayed version",async t=>{
  const g=fixture(t);
  const source=await g.push();
  await g.tick();
  assert.equal(g.calls.length,0);
  assert.equal((await g.call(g.photo,host)).status,404);
  assert.equal((await g.patch({ai:true,version:source.version})).status,200);
  await g.tick();
  assert.equal(g.calls.length,2);
  const payload=JSON.parse(g.calls[1][1].body);
  assert.equal(payload.model,"google/nano-banana-edit");
  assert.equal(payload.input.aspect_ratio,"3:4");
  assert.match(payload.input.prompt,/rockabilly/);
  assert.doesNotMatch(g.calls[1][1].body,/Atlas 234|local-team/);
  await g.tick(4500);
  assert.equal(g.files.size,2);
  const edited=(await g.state()).me.poster;
  assert.equal(edited.cover,"ready");
  assert.equal(edited.ai,true);
  assert.equal(edited.show,false);
  assert.equal((await g.call(g.photo,host)).status,404);
  assert.equal((await g.patch({show:true,version:source.version})).status,400);
  await g.patch({show:true,version:edited.version});
  assert.equal((await g.state(host)).teamPosters[g.id].ai,true);
  assert.equal((await g.call(g.photo,{})).status,404);
  assert.deepEqual(new Uint8Array(await (await g.call(g.photo,host)).arrayBuffer()),jpeg(2));
  assert.equal((await g.call(g.photo+"?version="+source.version,host)).status,404);
  await g.patch({useCover:false,version:edited.version});
  assert.equal((await g.call(g.photo,host)).status,404);
  assert.deepEqual(new Uint8Array(await (await g.call(g.photo)).arrayBuffer()),jpeg(1));
  await g.call("poster",team,"DELETE");
  await g.tick(6000);
  assert.equal(g.files.size,0);
  assert.equal(g.calls.length,4);
  assert.equal(g.calls[3][1].headers,undefined);
});

test("Consent entered at registration waits for style and can be revoked",async t=>{
  const g=fixture(t,{style:false});
  const original=await g.push(true);
  assert.equal(original.cover,"queued");
  await g.tick();
  assert.equal(g.calls.length,0);
  const withdrawn=await (await g.patch({version:original.version,ai:false})).json();
  assert.equal(withdrawn.me.poster.cover,"off");
});

test("Unconfirmed paid request never repeats and does not block the original",async t=>{
  const g=fixture(t,{fail:true});
  const source=await g.push(true);
  await g.tick();
  assert.equal((await g.state()).me.poster.cover,"error");
  await g.tick(60000);
  await g.patch({ai:true,version:source.version});
  await g.tick(60000);
  assert.equal(g.calls.length,2);
  assert.equal((await g.patch({show:true,version:source.version})).status,200);
  assert.equal((await g.call(g.photo,host)).status,200);
});
