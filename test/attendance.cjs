// Shared room, entirely local. Only a registered, recently seen team can count.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const {resolve,extname}=require("node:path");
const {existsSync,mkdirSync}=require("node:fs");
const root=resolve(__dirname,"../public");
const shots=process.env.UNISSON_SHOTS;
const mime={".html":"text/html",".css":"text/css",".mjs":"application/javascript",".webp":"image/webp",".woff2":"font/woff2",".mp3":"audio/mpeg",".png":"image/png"};
async function verify(browser){
  const {createEngine,newRoom}=await import("../lib/room.mjs");
  const online=new Map(),errors=[],posts=[];
  const game=createEngine(newRoom(),{online});
  const names=["Café Turbo","Les Funky Lions","نجوم الأطلس","Casa Beats","Funky Atlas","L’Écho","Moka Pop","Les Discos"];
  const join=index=>game.byToken(game.join({name:names[index],members:5,avatar:index}));
  const sync=page=>page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  const shot=async(page,name)=>{
    if(!shots)return;
    mkdirSync(shots,{recursive:true});
    await page.evaluate(()=>document.fonts.ready);
    await page.locator("#launch-check[open] img, .standby img").evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
    await page.screenshot({type:"jpeg",quality:92,path:shots+"/"+name+".jpg",animations:"disabled"});
  };
  async function open(path){
    const host=path!=="/jouer";
    const page=await browser.newPage({viewport:{width:1280,height:720},reducedMotion:"reduce"});
    page.setDefaultTimeout(7500);
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",async route=>{
      const req=route.request();
      const {origin,pathname}=new URL(req.url());
      if(origin!=="https://unisson.invalid")return route.abort();
      if(pathname.startsWith("/api/live/")){
        if(req.method()==="POST"){
          const data=req.postDataJSON();
          if(host){
            posts.push(data);
            game.hostAction(data.action,data,req.headers()["x-live-panel"]);
          }else game.handleTeam(data.action,null,data);
        }
        return route.fulfill({json:game.stateFor(host)});
      }
      const file=resolve(root,pathname===path?"live.html":"."+pathname);
      if(!file.startsWith(root+"/")||!existsSync(file))return route.abort();
      return route.fulfill({path:file,contentType:mime[extname(file)]});
    });
    await page.goto("https://unisson.invalid"+path+(host?"#code=fixture":""));
    await page.waitForSelector("body[data-phase]");
    return page;
  }
  const [stage,desk,pad]=await Promise.all(["/ecran","/regie","/jouer"].map(open));
  await pad.locator(".standby img").waitFor();
  assert.match(await pad.locator(".standby").innerText(),/animateur/);
  assert.equal(await pad.locator("#content button,#content input").count(),0);
  await shot(pad,"attente-tablette");
  await pad.setViewportSize({width:390,height:844});
  await shot(pad,"attente-mobile");
  assert.equal(await desk.locator('input[name="participants"]').count(),0);
  const target=desk.locator("input[name=expectedTeams]");
  assert.equal(await target.inputValue(),"");
  const save=async value=>{
    await target.fill(value);
    await desk.locator("#settings-form button").click();
    await desk.waitForFunction(v=>document.querySelector("input[name=expectedTeams]").defaultValue===v,value);
    assert.equal(game.room.settings.expectedTeams,value?Number(value):null);
  };
  await save("10");
  await save("");
  await save("10");
  await shot(desk,"settings");
  game.hostAction("open",{});
  const first=join(0),second=join(1),third=join(2);
  online.delete(second.id);online.delete(third.id);
  await sync(stage);
  const launch=stage.locator('[data-action="draw"]');
  await launch.waitFor();
  assert.ok(await launch.isDisabled());
  assert.ok(await stage.locator('[data-action="auto"]').isDisabled());
  const restore=()=>game.room.teams.forEach(t=>online.set(t.id,Date.now()));
  restore();
  await sync(stage);
  await launch.click();
  const modal=stage.locator("#launch-check[open]");
  await modal.waitFor();
  assert.match(await modal.innerText(),/3 équipes connectées sur 10/);
  for(const [width,height] of [[1280,720],[844,390],[568,320],[390,844],[320,568]]){
    await stage.setViewportSize({width,height});
    const result=await modal.evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.scrollHeight<=d.clientHeight+1);
    assert.ok(result,"Confirmation clipped at "+width+"x"+height);
    if(width===1280||width===390)await shot(stage,"launch-"+width);
  }
  await stage.setViewportSize({width:1280,height:720});
  online.delete(second.id);online.delete(first.id);
  await sync(stage);
  await stage.locator("#launch-anyway:disabled").waitFor();
  await stage.locator("#launch-wait").click();
  assert.equal(game.room.phase,"lobby");
  restore();
  await sync(stage);
  await stage.locator('[data-action="auto"]').click();
  await modal.waitFor();
  await stage.keyboard.press("Escape");
  assert.equal(posts.filter(p=>p.action==="draw"||p.action==="auto").length,0);
  await launch.click();
  await stage.locator("#launch-anyway").click();
  await stage.locator("#roulette.landed").waitFor();
  assert.equal(posts.at(-1).connected,3);
  assert.equal(await stage.locator(".wheel-face").count(),3);
  game.hostAction("reset",{roomId:game.room.id,confirm:true});
  game.hostAction("open",{});
  names.forEach((_,i)=>join(i));
  await sync(stage);
  await launch.click();
  await stage.locator("#roulette.landed").waitFor();
  assert.equal(await modal.count(),0);
  assert.equal(posts.at(-1).confirm,undefined);
  assert.equal(await stage.locator(".wheel-face").count(),8);
  assert.deepEqual(errors,[]);
  console.log("Standby, optional team forecast, 1 blocked, 3/10 confirmed, 8/10 direct, live disconnection and cancellation OK.");
}
(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||(existsSync("/usr/bin/chromium")?"/usr/bin/chromium":undefined)});
  try{await verify(browser)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
