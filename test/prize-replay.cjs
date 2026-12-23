// The podium is read-only during a replay. Serve the stage, tablet and audio locally.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const {existsSync}=require("node:fs");
const {resolve,extname}=require("node:path");
const root=resolve(__dirname,"../public");
const mime={".html":"text/html",".mjs":"text/javascript",".css":"text/css",".woff2":"font/woff2",".png":"image/png",".webp":"image/webp",".mp3":"audio/mpeg"};
const replay="[data-action=listenPrize]";

async function test(browser){
  const {createEngine,newRoom}=await import("../lib/room.mjs");
  const game=createEngine(newRoom()),room=game.room;
  game.hostAction("open",{});
  for(const [avatar,name] of ["Les Cafés Serrés","Atlas Disco"].entries())game.join({name,avatar,members:4});
  game.hostAction("auto",{});
  const [gold,silver]=room.teams;
  for(const [i,team] of room.teams.entries()){
    team.draft={title:["Minuit à Casa","Lumières sur Atlas"][i],verse:[["Casa s’éveille","Les néons brillent"][i],"On danse"],chorus:["Le refrain"]};
    const cues=[{text:team.draft.verse[0],start:0,end:9},{text:"Le refrain",start:10,end:25}];
    team.tracks=[{duration:65,index:0,cues},{duration:64,index:1,cues}];
    team.selected=i;
    team.work="done";
    room.scores[team.id]={[room.teams[1-i].id]:10-i};
  }
  game.hostAction("show",{});
  game.hostAction("awards",{});
  game.hostAction("revealPrize",{index:-1});
  const errors=[],audioRequests=[];
  async function open(host){
    const page=await browser.newPage({viewport:{width:1072,height:599},reducedMotion:"reduce"});
    page.setDefaultTimeout(6500);
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",route=>{
      const req=route.request(),{origin,pathname}=new URL(req.url());
      if(origin!=="https://unisson.invalid")return route.abort();
      if(req.method()!=="GET"){
        errors.push("Unexpected write to "+pathname);
        return route.abort();
      }
      if(pathname==="/api/live/state")return route.fulfill({json:game.stateFor(host,host?null:silver)});
      if(pathname.startsWith("/api/live/audio/")){
        if(!host||req.headers()["x-live-host"]!=="fixture")errors.push("Missing stage credentials");
        audioRequests.push(pathname);
        return route.fulfill({path:root+"/stage-audio/unisson-groove.mp3",contentType:"audio/mpeg"});
      }
      const file=resolve(root,["/ecran","/jouer"].includes(pathname)?"live.html":"."+pathname);
      if(!file.startsWith(root+"/")||!existsSync(file))return route.abort();
      return route.fulfill({path:file,contentType:mime[extname(file)]});
    });
    await page.goto("https://unisson.invalid/"+(host?"ecran#code=fixture":"jouer"));
    return page;
  }
  const [screen,pad]=await Promise.all([open(true),open(false)]);
  const click=action=>screen.locator('[data-control="'+action+'"]').click();
  const audio=screen.locator("#show-audio");
  const playing=()=>screen.waitForFunction(()=>{
    const node=document.getElementById("show-audio");
    return !node.paused&&node.currentTime>.05;
  });
  async function listen(team){
    await screen.locator(replay).click();
    await screen.waitForSelector("#player.is-projected[open] #player-poster canvas");
    await playing();
    assert.equal(audioRequests.at(-1),"/api/live/audio/"+team.id+"/"+team.selected);
    assert.equal(await screen.textContent("#player-title"),team.draft.title);
    assert.equal(await screen.textContent("#lyric-current"),team.draft.verse[0]);
    assert.equal(await screen.isVisible("#start-rating"),false);
    assert.equal(await screen.isVisible("#prize-return"),true);
  }

  await screen.waitForSelector(".prize-roll");
  assert.equal(await screen.locator(replay).count(),0);
  for(const page of [screen,pad])await page.waitForSelector(".prize-show");
  assert.equal(await pad.locator(replay).count(),0);
  assert.match(await screen.textContent(replay),/Écouter leur chanson/);
  await listen(silver);
  await click("pause");
  assert.ok(await audio.evaluate(node=>node.paused));
  await click("forward");
  assert.equal(await screen.textContent("#lyric-current"),"Le refrain");
  await click("rewind");
  assert.equal(await screen.textContent("#lyric-current"),silver.draft.verse[0]);
  await click("pause");
  await playing();
  const before=await audio.evaluate(node=>node.currentTime);
  const source=await audio.getAttribute("src");
  game.save();
  await screen.waitForResponse(r=>r.url().endsWith("/api/live/state"));
  await screen.waitForFunction(t=>document.getElementById("show-audio").currentTime>t+.25,before);
  assert.equal(await audio.getAttribute("src"),source);
  await click("podium");
  assert.equal(await screen.textContent(".prize-name"),silver.name);
  assert.equal(await screen.locator("#player[open]").count(),0);

  const downloads=audioRequests.length;
  await listen(silver);
  assert.equal(audioRequests.length,downloads);
  await screen.locator("#seek").evaluate(node=>{
    node.value=Number(node.max)-.35;
    node.dispatchEvent(new Event("input"));
  });
  await screen.waitForSelector("#player[open]",{state:"hidden"});
  assert.equal(await screen.textContent(".prize-name"),silver.name);
  assert.ok(await audio.evaluate(node=>node.paused));

  await listen(silver);
  game.hostAction("revealPrize",{index:0});
  room.revealAt=Date.now()-1;
  await screen.waitForSelector('.prize-show[data-place="1"]');
  assert.equal(await screen.locator("#player[open]").count(),0);
  await listen(gold);
  game.hostAction("revealPrize",{index:1});
  await screen.waitForSelector("body[data-phase=ranking]");
  assert.equal(await screen.locator("#player[open]").count(),0);
  assert.ok(await audio.evaluate(node=>node.paused));

  // A tied team can be heard with its own lyrics, even when not the room target.
  game.hostAction("reopenShow",{});
  room.scores[silver.id][gold.id]=10;
  game.hostAction("awards",{});
  game.hostAction("revealPrize",{index:-1});
  room.revealAt=Date.now()-1;
  const other=room.teams.find(team=>team.id!==room.target);
  await screen.selectOption("#prize-team",other.id);
  await listen(other);
  await click("close");
  assert.equal(await screen.inputValue("#prize-team"),other.id);
  assert.deepEqual(errors,[]);
  console.log("Podium replay OK • host only, lyrics, controls, polling, manual and automatic return, prize changes, ties.");
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||(existsSync("/usr/bin/chromium")?"/usr/bin/chromium":undefined)});
  try{await test(browser)}finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
