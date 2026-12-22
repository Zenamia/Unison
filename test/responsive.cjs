// Rehearse the wide player screen, rotations and small viewports offline.
const {chromium}=require("playwright");
const {existsSync,mkdirSync}=require("node:fs");
const {resolve,extname}=require("node:path");
const assert=require("node:assert/strict");
const root=resolve(__dirname,"../public");
const shots=process.env.UNISSON_SHOTS;
const mime={".html":"text/html",".css":"text/css",".mjs":"application/javascript",".webp":"image/webp",".woff2":"font/woff2",".mp3":"audio/mpeg",".png":"image/png"};
const sizes=[[1903,912],[1920,1080],[2560,1080],[1440,900],[1280,720],[1180,820],[1024,768],[912,912],[820,1180],[768,1024],[600,800],[844,390],[740,360],[667,375],[568,320],[430,932],[390,844],[375,667],[360,640],[320,568]];
const team={id:"1",name:"Les Cafés Serrés",avatar:1,members:5,online:true,ready:true,work:"done",tracks:1,title:"Le dernier taxi"};
const failures=[];
async function geometry(page,selector,role){
  const scene=page.locator(selector);
  await scene.waitFor();
  for(const [width,height] of sizes){
    await page.setViewportSize({width,height});
    const result=await scene.evaluate(async node=>{
      await document.fonts.ready;
      await Promise.all([...node.querySelectorAll("img")].map(img=>img.decode()));
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      const bounds=node.getBoundingClientRect();
      const problems=[];
      const center=(bounds.right+bounds.left-innerWidth)/2;
      if(Math.abs(center)>1)problems.push("off center by "+Math.round(center));
      const top=document.querySelector(".topbar").getBoundingClientRect().bottom;
      for(const child of node.querySelectorAll(".gig-star,.gig-kicker,.dj-speech,h1,.beat-pad,#hits,.primary,.guest-dj,.power-track,.gold-score,.award-poster")){
        const b=child.getBoundingClientRect();
        const id=child.id||child.className||child.tagName;
        if(b.left<0||b.right>innerWidth+.5||b.top<top-1||b.bottom>innerHeight+.5)problems.push([id,...[b.left,b.top,b.right,b.bottom].map(Math.round)]);
        if(child.matches(".beat-pad")&&b.height<44)problems.push("small tap area");
      }
      const scroll=document.documentElement.scrollHeight-innerHeight;
      if(scroll>1||document.documentElement.scrollWidth>innerWidth+1)problems.push("scroll "+scroll);
      return problems;
    });
    const label=role+"-"+width+"x"+height;
    if(result.length)failures.push([label,...result]);
    if(shots)await page.screenshot({path:shots+"/"+label+".jpg",type:"jpeg",quality:90,animations:"disabled"});
  }
}
(async()=>{
  if(shots)mkdirSync(shots,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||(existsSync("/usr/bin/chromium")?"/usr/bin/chromium":undefined)});
  try{
    for(const host of [false,true]){
      const page=await browser.newPage({reducedMotion:"reduce"});
      page.setDefaultTimeout(6000);
      page.on("pageerror",error=>failures.push(error.message));
      let resumes=0;
      let state={id:"room",phase:"soundcheck",rev:1,host,settings:{participants:120,seconds:30},teams:[],ranking:[],warmup:"demo",check:{devices:1,active:1,percent:75}};
      await page.route("**/*",route=>{
        const request=route.request();
        const {pathname}=new URL(request.url());
        if(pathname==="/api/live/host"){
          assert.equal(request.headers()["x-live-panel"],"control");
          assert.deepEqual(request.postDataJSON(),{action:"resumeMusic",confirm:true});
          resumes++;
          state={...state,musicPaused:false,rev:state.rev+1};
        }
        if(pathname.startsWith("/api/live/"))return route.fulfill({json:{...state,time:Date.now()}});
        const path=resolve(root,["/ecran","/jouer","/regie"].includes(pathname)?"live.html":"."+pathname);
        if(!path.startsWith(root+"/")||!existsSync(path))return route.abort();
        return route.fulfill({path,contentType:mime[extname(path)]});
      });
      await page.goto("https://unisson.invalid/"+(host?"ecran#code=fixture":"jouer"));
      if(!host){
        await page.locator(".beat-pad").click({clickCount:3});
        await page.getByText("Encore 1 frappe !").waitFor();
      }
      await geometry(page,".sound-stage",host?"host":"pad");
      if(!host){
        await page.locator(".beat-pad").click();
        await page.getByText("Vous êtes dans le rythme !").waitFor();
        state={...state,rev:2,phase:"awards",teams:[team],me:team,ceremony:{index:0,total:1,award:{ids:["1"],label:"Tube de l’année",place:1,average:9.9}}};
        await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
        await geometry(page,".award-scene","prize");
      }
      if(host){
        state={...state,rev:3,phase:"studio",teams:[{...team,tracks:0,queued:true,work:"generating"}],participants:5,musicPaused:true};
        await page.goto("https://unisson.invalid/regie#code=fixture");
        const control=page.getByRole("button",{name:"Reprendre la file"});
        await control.waitFor();
        for(const [width,height] of [[375,667],[820,1180],[1366,768]]){
          await page.setViewportSize({width,height});
          const box=await control.boundingBox();
          assert.ok(box.x>=0 && box.x+box.width<=width && box.y+box.height<=height,"hidden queue control");
        }
        page.once("dialog",d=>d.dismiss());
        await control.click();
        assert.equal(resumes,0);
        page.once("dialog",d=>d.accept());
        await control.click();
        await control.waitFor({state:"detached"});
        assert.equal(resumes,1);
      }
      await page.close();
    }
    assert.deepEqual(failures,[]);
    console.log("Sound Check + Awards • "+sizes.length+" viewport sizes, rotations, 4 taps, no clipping");
  }finally{await browser.close()}
})().catch(e=>{console.error(JSON.stringify(e.actual??e.stack));process.exitCode=1});
