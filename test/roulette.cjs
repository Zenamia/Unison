// Browser integration test, no server credentials or live writes. Requires Playwright.
// npm run test:roulette, or node test/roulette.cjs 1280x720
const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const {existsSync,mkdirSync} = require("node:fs");
const {resolve,extname} = require("node:path");
const root = resolve(__dirname,"../public");
const out = process.env.UNISSON_SHOTS || "/tmp/roue-qa";
const names = ["Kawa Club","Les Croissants","Radio Medina","Cosmo Pop","Turbo Cactus","Funky Lions","Les Vinyles","Boum Beldi",
  "Nuits Blanches","Los Mimos","Fauves FM","Mango Funk","Les Gazelles","Studio 7","Néon Zéro","Les Lucioles","Disco Taxi","Azul Crew",
  "Octave 8","Club Soda","Flash Mob","Les Comètes","Les Minous","Basse Cour","Moka Pop","Noctambules","Funk Armada","Super Son","Écho Libre","النجوم"];
const sizes = process.argv.slice(2);
if(!sizes.length)sizes.push("1280x720");
const mime={".html":"text/html",".css":"text/css",".mjs":"application/javascript",".webp":"image/webp",".woff2":"font/woff2",".mp3":"audio/mpeg",".png":"image/png"};

async function verify(browser,size,animate){
  const {questions}=await import("../public/live-data.mjs");
  const {createEngine,newRoom}=await import("../lib/room.mjs");
  const online=new Map();
  const e=createEngine(newRoom(),{online});
  e.hostAction("open",{});
  names.forEach((name,i)=>e.join({name,members:4,avatar:i}));
  const [width,height]=size.split("x").map(Number);
  const page=await browser.newPage({viewport:{width,height},reducedMotion:animate?"no-preference":"reduce"});
  page.setDefaultTimeout(6500);
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  // Intercept every request so this test always runs against the in-memory room.
  await page.route("**/*",async route=>{
    const {pathname}=new URL(route.request().url());
    if(pathname==="/api/live/state")return route.fulfill({json:e.stateFor(true)});
    const path=resolve(root,pathname==="/ecran"?"live.html":"."+pathname);
    if(!path.startsWith(root+"/")||!existsSync(path))return route.abort();
    return route.fulfill({path,contentType:mime[extname(path)]});
  });
  await page.goto("https://unisson.invalid/ecran#code=fixture");
  await page.waitForSelector(".lobby-board");
  await page.evaluate(()=>document.fonts.ready);
  const refresh=()=>page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  const seen=new Set();
  for(let n=30;n>=1;n--){
    for(const team of e.room.teams)online.set(team.id,Date.now());
    e.hostAction("draw",{});
    const winner=e.teamBy(e.room.round.team);
    assert(!seen.has(winner.id),"an assigned team was drawn a second time");
    seen.add(winner.id);
    await refresh();
    if(n===30 && animate){
      await page.waitForSelector("#roulette[data-draw=true]");
      const motion=await page.evaluate(()=>new Promise(resolve=>{
        let frames=0,errors=0;
        const wheel=document.querySelector("#wheel");
        const list=document.querySelector(".wheel-roster");
        function check(){
          if(!wheel.isConnected||wheel.parentElement.dataset.draw==="finished")return resolve({frames,errors});
          const rotation=new DOMMatrixReadOnly(wheel.style.transform);
          const atPointer=(Math.atan2(-rotation.b,rotation.a)*180/Math.PI+360)%360;
          if(!list.children[Math.floor(atPointer/(360/list.children.length))].classList.contains("lit"))errors++;
          frames++;requestAnimationFrame(check);
        }
        requestAnimationFrame(check);
      }));
      assert(motion.frames>5);
      assert.equal(motion.errors,0);
      console.log(size,"Animated frames",motion.frames);
      await page.waitForTimeout(430);
      await page.emulateMedia({reducedMotion:"reduce"});
    }
    await page.waitForFunction(name=>document.querySelector("#roulette.landed")&&document.querySelector("#wheel-name").textContent===name,winner.name);
    const metrics=await page.evaluate(()=>{
      const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];
      const rect=n=>n.getBoundingClientRect(),mid=r=>r.x+r.width/2;
      const faces=all(".wheel-face").map(rect),rows=all(".wheel-entry");
      const winner=rect($(".chosen .wheel-face")),board=rect($(".wheel-console"));
      const ball=rect($(".mirror-orbit")),pointer=rect($("#wheel-pointer"));
      const sameAvatar=JSON.stringify($(".lit .team-portrait").dataset)===JSON.stringify($(".wheel-center .team-portrait").dataset);
      const overlaps=faces.some((r,i)=>faces.some((q,j)=>i!==j && r.left+1<q.right&&r.right-1>q.left&&r.top+1<q.bottom&&r.bottom-1>q.top));
      return {rows:rows.length,faces:faces.length,columns:getComputedStyle($(".wheel-roster")).gridTemplateColumns.split(" ").length,
        winner:$(".lit bdi").textContent,sameAvatar,overlaps,
        misses:all(".wheel-entry bdi").filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.textContent),
        error:Math.abs(mid(winner)-mid(pointer)),gap:winner.top-pointer.bottom,disco:board.top-ball.bottom,
        outside:document.documentElement.scrollWidth>innerWidth+1||board.bottom>innerHeight+1};
    });
    const where=JSON.stringify({size,n,...metrics});
    assert.equal(metrics.rows,n,where);
    assert.equal(metrics.faces,n,where);
    assert.equal(metrics.winner,winner.name,where);
    assert.equal(metrics.columns,n<=4?1:n<=18?2:3,where);
    assert(metrics.sameAvatar&&metrics.error<1&&!metrics.overlaps&&metrics.gap>1,where);
    assert(!metrics.outside&&!metrics.misses.length&&metrics.disco>=0,where);
    if([1,2,4,5,8,12,13,18,19,24,30].includes(n))await page.screenshot({path:out+"/"+size+"-"+n+".jpg",type:"jpeg",quality:93});
    // Advance the whole round without waiting for each server countdown.
    e.hostAction("next",{});
    for(let q=0;q<questions.length;q++){e.hostAction("closeQuestion",{});e.hostAction("next",{});}
    assert.equal(e.room.phase,n===1?"studio":"between");
    await refresh();
    if(n>1)await page.waitForFunction(count=>document.querySelector("#roulette[data-draw=false]")&&document.querySelectorAll(".wheel-face").length===count,n-1);
  }
  await page.waitForSelector("body[data-phase=studio]");
  assert.equal(await page.locator("#roulette").count(),0);
  assert.deepEqual(errors,[]);
  console.log(size,seen.size,"draws, 29 transitions, no collision");
  await page.close();
}

(async()=>{
  mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM||(existsSync("/usr/bin/chromium")?"/usr/bin/chromium":undefined)});
  try{for(let i=0;i<sizes.length;i++)await verify(browser,sizes[i],i===0);}
  finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1});
