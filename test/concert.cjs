const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const {existsSync,mkdirSync}=require("node:fs");
const {resolve,extname}=require("node:path");
const root=resolve(__dirname,"../public");
const localTrack=process.env.UNISSON_LOCAL_MP3||root+"/stage-audio/unisson-groove.mp3";
const shots=process.env.UNISSON_SHOTS;
const mime={".mjs":"text/javascript",".html":"text/html",".css":"text/css",".webp":"image/webp",".png":"image/png",".mp3":"audio/mpeg",".woff2":"font/woff2",".mp4":"video/mp4"};
const tracks=[
  ["Les Cafés Serrés","Minuit à Casa",8],
  ["نجوم الأطلس","على إيقاع الدار البيضاء",16],
  ["Les As du Studio","Les cent cinquante-cinq mille aventures du grand maître des cafés du matin",19],
].map(([name,title,avatar],i)=>({id:"band"+i,name,title,avatar,style:["rock","chaabi","disco"][i],ready:true,online:true,work:"done",selected:0,trackVersion:12345,tracks:1}));
const lyrics=[
  ["Encore un dernier café","La lune a pris le dernier taxi","Et Casa rallume ses néons","Quatre étages, deux gobelets"],
  ["ضحكنا ونسينا الوقت","والدار البيضاء كاتغنّي معانا","كلشي فرحان حتى للصباح","غادي نغنيوها كاملين"],
  ["Les étages du matin","Dans le studio de Casablanca on recommence la chanson jusqu’à demain matin","Sur la scène, tout le monde se réveille","C’est le moment de voter"],
];
const game={teams:tracks,phase:"show",id:"session",host:true,settings:{participants:120,seconds:30},rev:1,ranking:[],reactions:{}};

async function test(browser){
  const page=await browser.newPage({viewport:{width:1280,height:720}});
  page.setDefaultTimeout(8000);
  const errors=[],music=[];
  page.on("pageerror",e=>{errors.push(e.message);console.error(e.message);});
  await page.route("**/*",route=>{
    const req=route.request();
    const {pathname}=new URL(req.url());
    if(pathname==="/api/live/state"||pathname==="/api/live/host"){
      if(req.method()==="POST"){
        const body=req.postDataJSON();
        game.rev++;
        if(body.action==="play"){
          const i=tracks.findIndex(t=>t.id===body.team);
          tracks[i].heard=true;
          game.target=body.team;
          // A replay has votes from the first performance, not new arrivals.
          game.reactions=i===1?{fire:5}:{};
          game.performance={lines:lyrics[i],cues:i===2?[]:lyrics[i].map((text,n)=>({text,start:n*6,end:n*6+5.9}))};
        }else if(body.action==="vote")game.phase="rating";
      }
      return route.fulfill({json:{...game,time:Date.now()}});
    }
    if(pathname.startsWith("/api/live/audio/")){
      music.push(pathname);
      if(!pathname.endsWith("/selected"))assert.equal(req.headers()["x-live-host"],"fixture");
      return route.fulfill({path:localTrack,contentType:"audio/mpeg"});
    }
    if(pathname.startsWith("/api/live/poster")){
      errors.push("Unexpected photo request");
      return route.abort();
    }
    const file=resolve(root,pathname==="/ecran"?"live.html":"."+pathname);
    if(!file.startsWith(root+"/")||!existsSync(file))return route.abort();
    return route.fulfill({path:file,contentType:mime[extname(file)]});
  });
  const click=key=>page.locator('[data-control="'+key+'"]').click();
  const update=async()=>{
    game.rev++;
    await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  };
  const play=async i=>{
    await page.locator('[data-action=play][data-team=band'+i+']').click();
    await page.waitForFunction(()=>document.getElementById("show-audio").currentTime>.15);
    await page.waitForSelector("#player-poster canvas");
  };
  const seek=t=>page.locator("#seek").evaluate((node,t)=>{
    node.value=t;
    node.dispatchEvent(new Event("input"));
  },t);
  async function geometry(w,h,label){
    await page.setViewportSize({width:w,height:h});
    const problems=await page.evaluate(async()=>{
      await document.fonts.ready;
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const bad=[];
      for(const node of document.querySelectorAll("#player button,#player input,#player-title,#player-poster canvas,#player p")){
        const r=node.getBoundingClientRect();
        if(!r.width||!r.height)continue;
        if(r.left<-.5||r.top<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5)bad.push(node.id||node.className);
        if(node.id.startsWith("lyric-")||node.id==="player-title"){
          if(node.offsetHeight>node.parentElement.clientHeight+1)bad.push("overflow "+node.id);
        }
      }
      const player=document.getElementById("player");
      if(player.scrollHeight>innerHeight+2)bad.push("player scroll");
      for(const badge of player.querySelectorAll(".crowd-pop")){
        const b=badge.getBoundingClientRect();
        for(const node of player.querySelectorAll("button,input,#player-title,[id^=lyric-]")){
          const r=node.getBoundingClientRect();
          if(r.width&&r.height&&b.left<r.right&&b.right>r.left&&b.top<r.bottom&&b.bottom>r.top)
            bad.push("crowd over "+(node.id||node.dataset.control));
        }
      }
      return bad;
    });
    if(shots)await page.screenshot({path:shots+"/"+label+"-"+w+".jpg",quality:90,type:"jpeg"});
    if(problems.length)errors.push([label,w,h,problems]);
  }
  await page.goto("https://unisson.invalid/ecran#code=fixture");
  await page.waitForSelector("[data-action=play]");
  assert.deepEqual(music.sort(),["/api/live/audio/band0/0","/api/live/audio/band1/0"]);
  await play(0);
  await page.waitForFunction(()=>Number(document.querySelector(".wing-left i").style.getPropertyValue("--kick"))>.05);
  await click("pause");
  assert.ok(await page.locator("#show-audio").evaluate(node=>node.paused));
  await seek(8);
  assert.equal(await page.textContent("#lyric-current"),lyrics[0][1]);
  assert.ok(await page.locator("#seek").evaluate(slider=>parseFloat(slider.style.getPropertyValue("--pos"))>10));
  await click("forward");
  assert.equal(await page.textContent("#lyric-current"),lyrics[0][3]);
  await click("rewind");
  assert.equal(await page.textContent("#lyric-current"),lyrics[0][1]);
  await page.locator("#volume").press("Home");
  assert.equal(await page.locator("#show-audio").evaluate(node=>node.volume),0);
  await page.locator("#volume").press("End");
  await click("pause");
  game.reactions={dance:29,love:4,laugh:1,clap:2,fire:7};
  const badges=page.locator(".crowd-pop");
  await Promise.all([
    page.waitForFunction(()=>document.querySelector(".concert-stage").getAnimations().length>0),
    update()
  ]);
  await page.waitForSelector('#crowd-lights[data-effect="dance"]');
  assert.equal(await badges.count(),5);
  assert.equal(await page.textContent('.crowd-pop[data-value="dance"] strong'),"×29");
  assert.equal(await page.textContent('.crowd-pop[data-value="love"]'),"Coup de cœur×4");
  await page.waitForTimeout(1150);
  await geometry(1280,720,"french");
  await click("pause");
  for(const [w,h] of [[1024,768],[390,844],[844,390],[1366,600],[1920,1080]])await geometry(w,h,"french");
  const sleeve=page.locator('#player-poster canvas[data-version="avatar"]');
  assert.equal(await sleeve.getAttribute("aria-label"),"Pochette de "+tracks[0].name);
  assert.deepEqual(await sleeve.evaluate(c=>[...c.getContext("2d").getImageData(1,1439,1,1).data]),[40,12,22,255]);
  await badges.first().waitFor({state:"detached"});
  await page.emulateMedia({reducedMotion:"reduce"});
  game.reactions.love++;
  await update();
  await page.waitForSelector('.crowd-pop[data-value="love"]');
  assert.equal(await badges.count(),1,"Unchanged totals must not repeat");
  assert.equal(await badges.textContent(),"Coup de cœur×5");
  assert.equal(await page.locator(".concert-stage").evaluate(el=>el.getAnimations().length),0);
  await click("stop");
  assert.equal(await page.locator("#show-audio").evaluate(node=>node.currentTime),0);
  await click("close");
  assert.equal(await badges.count(),0);
  await page.emulateMedia({reducedMotion:"no-preference"});
  for(const i of [1,2]){
    await play(i);
    await update();
    await seek(8);
    await page.waitForTimeout(700);
    assert.equal(await badges.count(),0,"Old reactions stay quiet on replay");
    if(i===1)assert.equal(await page.textContent("#lyric-current"),lyrics[1][1]);
    else assert.ok(lyrics[i].includes(await page.textContent("#lyric-current")));
    await click("pause");
    for(const [w,h] of [[1280,720],[390,844],[844,390],[1024,768]])await geometry(w,h,i===1?"arabic":"estimated");
    if(i===1)await click("close");
  }
  assert.equal(music.length,3,"Preloading should avoid duplicate downloads");
  if(process.env.UNISSON_LOCAL_MP3){
    await seek(59.7);
    await click("pause");
    await page.waitForFunction(()=>document.getElementById("pause").getAttribute("aria-label")==="Rejouer");
    const end=await page.locator("#show-audio").evaluate(track=>track.currentTime);
    assert.ok(end>=60&&end<60.8,"Stop exactly at the public minute, got "+end);
  }
  await click("vote");
  await page.waitForSelector("body[data-phase=rating]");
  assert.equal(await page.locator("#player[open]").count(),0);
  assert.deepEqual(errors,[]);
  console.log("Stage ready • local sleeve, two-track cache, bass, reactions, transport, FR/AR captions, untimed fallback and vote");
}
(async()=>{
  if(shots)mkdirSync(shots,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||(existsSync("/usr/bin/chromium")?"/usr/bin/chromium":undefined),args:["--autoplay-policy=document-user-activation-required"]});
  try{await test(browser);}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
