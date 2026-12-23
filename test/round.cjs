// Two tablets and the stage share one in-memory game. No network or service credentials.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const {existsSync}=require("node:fs");
const {resolve,extname}=require("node:path");
const root=resolve(__dirname,"../public");
const mime={".html":"text/html",".css":"text/css",".mjs":"application/javascript",".webp":"image/webp",".woff2":"font/woff2",".mp3":"audio/mpeg",".png":"image/png"};

async function verify(browser){
  const {createEngine,newRoom}=await import("../lib/room.mjs");
  const online=new Map();
  const game=createEngine(newRoom(),{online});
  game.hostAction("open",{});
  const teams=["Kawa Club","Atlas"].map((name,avatar)=>game.byToken(game.join({name,avatar,members:4})));
  const errors=[];
  async function open(team){
    const page=await browser.newPage({viewport:team?{width:1024,height:768}:{width:1280,height:720},reducedMotion:"reduce"});
    page.setDefaultTimeout(6000);
    page.on("pageerror",error=>errors.push(error.message));
    if(team)await page.addInitScript(token=>localStorage.setItem("imys-live-team",token),team.token);
    await page.route("**/*",async route=>{
      const request=route.request();
      const {origin,pathname}=new URL(request.url());
      if(origin!=="https://unisson.invalid")return route.abort();
      if(pathname.startsWith("/api/live/")){
        const host=request.headers()["x-live-host"]==="fixture";
        const current=game.byToken(request.headers()["x-live-team"]);
        if(current)online.set(current.id,Date.now());
        if(request.method()==="POST"){
          const body=request.postDataJSON();
          if(host)game.hostAction(body.action,body);
          else game.handleTeam(body.action,current,body);
        }
        return route.fulfill({json:game.stateFor(host,current)});
      }
      const path=resolve(root,["/ecran","/jouer"].includes(pathname)?"live.html":"."+pathname);
      if(!path.startsWith(root+"/")||!existsSync(path))return route.abort();
      return route.fulfill({path,contentType:mime[extname(path)]});
    });
    await page.goto("https://unisson.invalid"+(team?"/jouer":"/ecran#code=fixture"));
    await page.waitForSelector("body[data-phase=lobby]");
    return page;
  }
  const [stage,...tablets]=await Promise.all([open(),...teams.map(open)]);
  const sync=(pages,phase)=>Promise.all(pages.map(async page=>{
    await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForSelector("body[data-phase="+phase+"]");
  }));
  const seen=new Set();
  for(const language of ["fr","ar"]){
    await stage.locator('[data-action="draw"]').click();
    await stage.locator("#roulette.landed").waitFor();
    const target=teams.findIndex(team=>team.id===game.room.round.team);
    assert.ok(target>=0&&!seen.has(target));
    seen.add(target);
    const voter=tablets[1-target];
    const answers={style:"chaabi",phrase:"Même le Wi-Fi veut danser",language};
    for(const [i,key] of Object.keys(answers).entries()){
      const start=Date.now();
      await stage.locator('[data-action="next"]').click();
      await stage.waitForSelector("body[data-phase=question]");
      assert.equal(game.stateFor(true).round.key,key);
      assert.equal(game.room.settings.seconds,30);
      assert.ok(game.room.deadline>=start+30000&&game.room.deadline<=Date.now()+30000);
      await sync(tablets,"question");
      for(const page of [stage,...tablets])assert.match(await page.locator("[data-timer]").textContent(),/^(29|30) s$/);
      assert.match(await stage.locator(".on-air-question .eyebrow").textContent(),new RegExp("Question "+(i+1)+" sur 3"));
      assert.ok((await voter.locator(".on-air-question .eyebrow").textContent()).endsWith((i+1)+"/3"));
      assert.equal(await tablets[target].locator('[data-action="answer"], #phrase-form').count(),0);
      if(key==="phrase"){
        await voter.locator("#phrase-form input").fill(answers.phrase);
        await voter.locator("#phrase-form [type=submit]").click();
      }else{
        if(key==="language")assert.deepEqual(await voter.locator(".choice").allTextContents(),["Français","Arabe"]);
        await voter.locator('[data-action="answer"][data-value="'+answers[key]+'"]').click();
      }
      await voter.getByText("Vote reçu",{exact:true}).waitFor();
      // Expire the actual server clock without waiting three minutes.
      game.room.deadline=Date.now()-1;
      game.tick();
      await sync([stage,...tablets],"reveal");
      assert.equal(game.room.round.winner,answers[key]);
      assert.equal(await voter.locator("#content .eyebrow").textContent(),"Question "+(i+1)+" sur 3");
      assert.equal(await stage.locator('[data-action="next"]').textContent(),i===2?"Valider et continuer":"Question suivante");
    }
    await stage.locator('[data-action="next"]').click();
    await stage.waitForSelector(seen.size===1?"body[data-phase=between]":"body[data-phase=studio]");
    assert.deepEqual(teams[target].choices,answers);
  }
  await sync(tablets,"studio");
  for(const page of tablets){
    assert.equal(await page.locator(".studio-credits span").count(),2);
    assert.equal(await page.locator(".studio-quote q").textContent(),"Même le Wi-Fi veut danser");
  }
  assert.deepEqual(errors,[]);
  console.log("Two teams, three 30-second questions each, French and Arabic, then studio.");
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||(existsSync("/usr/bin/chromium")?"/usr/bin/chromium":undefined)});
  try{await verify(browser)}finally{await browser.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
