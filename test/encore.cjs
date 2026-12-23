const {chromium}=require("playwright");
const {strict:assert}=require("node:assert");
const {existsSync,mkdirSync}=require("node:fs");
const {extname,resolve}=require("node:path");
const root=resolve(__dirname,"../public");
const mime={".html":"text/html",".css":"text/css",".mjs":"application/javascript",".webp":"image/webp",".woff2":"font/woff2",".mp3":"audio/mpeg",".png":"image/png"};
const shots=process.env.UNISSON_SHOTS;
async function run(browser){
  const {createEngine,newRoom}=await import("../lib/room.mjs");
  const game=createEngine(newRoom());
  const {room}=game;
  const errors=[];
  async function open(host=false){
    const page=await browser.newPage({viewport:host?{width:1366,height:768}:{width:390,height:844},reducedMotion:"reduce"});
    page.setDefaultTimeout(6000);
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",async route=>{
      const req=route.request(), {origin,pathname}=new URL(req.url());
      if(origin!=="https://unisson.invalid")return route.abort();
      if(pathname.startsWith("/api/live/")&&!pathname.includes("audio")){
        const me=game.byToken(req.headers()["x-live-team"]);
        if(req.method()==="POST"){
          const body=req.postDataJSON();
          if(host)game.hostAction(body.action,body);
          else game.handleTeam(body.action,me,body);
        }
        return route.fulfill({json:game.stateFor(host,me)});
      }
      const path=resolve(root,pathname.startsWith("/api/live/audio/")?"stage-audio/unisson-groove.mp3":["/ecran","/jouer"].includes(pathname)?"live.html":"."+pathname);
      if(!path.startsWith(root+"/")||!existsSync(path))return route.abort();
      return route.fulfill({path,contentType:mime[extname(path)]});
    });
    await page.goto("https://unisson.invalid/"+(host?"ecran#code=fixture":"jouer"));
    return page;
  }
  const [screen,pad]=await Promise.all([open(true),open()]);
  const shot=async(page,label)=>{
    await page.evaluate(()=>document.fonts.ready);
    if(page===screen){
      const outside=await page.evaluate(()=>[...document.querySelectorAll("h1,button:not(details button)")].filter(x=>{
        const r=x.getBoundingClientRect();
        return r.width&&r.height&&!x.closest("[hidden]")&&(r.left<-.5||r.right>innerWidth+.5||r.top<-.5||r.bottom>innerHeight+.5);
      }).map(x=>x.textContent));
      assert.deepEqual(outside,[],label+" overflow "+outside);
    }
    if(!shots)return;
    mkdirSync(shots,{recursive:true});
    await page.waitForTimeout(200);
    await page.screenshot({path:shots+"/"+label+".jpg",quality:85,type:"jpeg",animations:"disabled"});
  };
  const sync=async(page,phase)=>{
    await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForSelector("body[data-phase="+phase+"]");
  };
  const press=(page,action)=>page.locator('[data-action="'+action+'"]').first().click();
  await screen.waitForSelector('[data-action="startSound"]');
  await pad.waitForSelector(".standby",{state:"attached"});
  await shot(screen,"launch");
  await press(screen,"startSound");
  await sync(pad,"soundcheck");
  await shot(pad,"tap");
  for(let i=0;i<4;i++)await press(pad,"beat");
  await screen.getByText(/100 %/).waitFor();
  await shot(screen,"energy");
  await press(screen,"open");
  await sync(pad,"lobby");
  await pad.waitForSelector("#join-form");
  assert.equal(await pad.locator("input[type=file],input[capture],.band-poster").count(),0);
  assert.equal(await pad.locator("input[name=avatar]").count(),30);
  const teams=["Les Rois du Reporting","نداء الدار البيضاء","Café Turbo"].map((name,avatar)=>game.byToken(game.join({name,avatar,members:5})));
  game.hostAction("draw",{});
  game.hostAction("next",{});
  const star=game.teamBy(room.round.team);
  await pad.evaluate(t=>localStorage.setItem("imys-live-team",t),star.token);
  await pad.reload();
  const story=["Notre première victoire au tournoi de foot","En visio, même le chat a levé la patte","On s’entraide, même en plein rush"];
  const topics=[/meilleur souvenir dans l’entreprise/,/moment vous a fait le plus rire au travail/,/Pourquoi aimez-vous cette entreprise/];
  const examples=new Set();
  for(const [i,text] of story.entries()){
    const input=pad.locator('#story[data-part="'+i+'"]');
    await input.waitFor();
    assert.equal(await pad.getByRole("textbox",{name:topics[i]}).count(),1);
    assert.equal(await input.inputValue(),"");
    const example=await input.getAttribute("placeholder");
    assert.match(example,/^Ex\. /);
    examples.add(example);
    assert.equal(examples.size,i+1);
    await shot(pad,"question-"+(i+1));
    await input.fill(text);
    await pad.getByText("Enregistré pour votre chanson").waitFor();
    if(!i)await shot(pad,"mission");
    const voter=teams.find(t=>t!==star);
    game.handleTeam("answer",voter,{round:star.id,index:i,value:["chaabi","Qui a mis le lundi en boucle ?","ar"][i]});
    game.hostAction("closeQuestion",{});
    if(!i){await sync(screen,"reveal");await shot(screen,"choice");}
    game.hostAction("next",{});
    if(i<2)await sync(pad,"question");
  }
  game.hostAction("auto",{});
  await sync(pad,"studio");
  assert.equal(await pad.locator("#write-form textarea").inputValue(),story.join("\n"));
  await shot(pad,"prefill");
  const others=teams.filter(t=>t!==star);
  for(const [i,t] of teams.entries()){
    t.draft={title:["Lundi en boucle","الطريق إلى الدار البيضاء","Le café fait la fête"][i],verse:["a","b","c","d"],chorus:["Refrain"],split:2};
    t.tracks=[{duration:61,size:400000,index:0}];t.work="done";t.selected=0;
  }
  game.save();
  game.hostAction("show",{});
  const target=others[0].id;
  game.hostAction("play",{team:target});
  await sync(pad,"show");
  await press(pad,"react");
  await shot(pad,"feel");
  await sync(screen,"show");
  await screen.waitForSelector("#player[open]");
  await shot(screen,"concert");
  game.hostAction("vote",{});
  await sync(pad,"rating");
  await pad.locator('[data-action="choose-score"][data-value="10"]').click();
  await shot(pad,"note");
  await press(pad,"submit-score");
  await pad.waitForSelector(".confirmed-score");
  game.hostAction("closeVote",{});
  room.scores[star.id]={[target]:9};
  room.scores[others[1].id]={[star.id]:7};
  game.hostAction("awards",{});
  await sync(screen,"awards");
  await shot(screen,"gala");
  const places=[];
  await sync(pad,"awards");
  await screen.emulateMedia({reducedMotion:"no-preference"});
  while(room.phase==="awards"){
    const index=room.ceremonyIndex;
    await Promise.all([
      screen.waitForResponse(response=>response.url().endsWith("/api/live/host")),
      screen.locator('[data-action="revealPrize"][data-value="'+index+'"]').click()
    ]);
    if(room.phase==="awards"){
      const place=room.awards[index+1].place;
      places.push(place);
      await screen.waitForSelector('.prize-roll[data-place="'+place+'"]');
      await sync(pad,"awards");
      await pad.waitForSelector('.prize-roll[data-place="'+place+'"]');
      for(const surface of [screen,pad]){
        assert.equal(await surface.locator(".prize-name,.gold-score,[data-action=revealPrize]").count(),0);
      }
      await shot(screen,"suspense-"+place);
      await screen.waitForSelector('[data-action="revealPrize"][data-value="'+(index+1)+'"]',{timeout:8500});
      const winner=game.teamBy(room.target);
      for(const surface of [screen,pad]){
        const result=surface.locator('.prize-show[data-place="'+place+'"] .prize-name');
        await result.waitFor();
        assert.equal(await result.textContent(),winner.name);
      }
      await shot(screen,"award-"+(index+1));
    }
  }
  assert.deepEqual(places,[3,2,1]);
  await sync(pad,"ranking");
  await pad.locator(".rank-honours").waitFor();
  assert.deepEqual(errors,[]);
  console.log("Sound Check, story, studio prefill, reactions, vote and synchronized awards passed.");
}
(async()=>{
  const b=await chromium.launch({executablePath:process.env.CHROMIUM||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)});
  try{await run(b)}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1;});
