// Run "node test/audio.cjs" after installing Playwright Chromium.
// No server, user credentials, external audio files or live events.
const assert = require("node:assert/strict");
const {existsSync} = require("node:fs");
const {resolve, extname} = require("node:path");
const {chromium} = require("playwright");

const root = resolve(__dirname, "../public");
const song = root + "/stage-audio/unisson-groove.mp3";
const mime = {".html":"text/html",".css":"text/css",".mjs":"application/javascript",".webp":"image/webp",".woff2":"font/woff2",".mp3":"audio/mpeg"};
const team = {id:"example", title:"Biscuit disco", name:"Atlas", avatar:3, tracks:1, work:"done", ready:true};
const game = {
  id:"fixture", rev:1, host:true, settings:{participants:80,seconds:30}, participants:3, teams:[team],
  ranking:[], phase:"show", target:null, performance:{lines:["Un biscuit fait son disco"]},
};

async function check(browser) {
  const page = await browser.newPage({viewport:{width:1280,height:720}, reducedMotion:"reduce"});
  page.setDefaultTimeout(6500);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  let requests = 0;
  let offline = false;
  await page.route("**/*", async route => {
    const request = route.request();
    const {pathname} = new URL(request.url());
    if (pathname === "/api/live/state" || pathname === "/api/live/host") {
      if (request.method() === "POST") {
        game.target = request.postDataJSON().team;
        game.rev++;
      }
      return route.fulfill({json:{...game,time:Date.now()}});
    }
    if (pathname === "/stage-audio/unisson-groove.mp3") {
      requests++;
      if (offline) return route.fulfill({status:503,body:"Unavailable"});
    }
    const path = pathname === "/api/live/audio/example/selected" ? song :
      resolve(root, ["/ecran","/jouer"].includes(pathname) ? "live.html" : "."+pathname);
    if (!path.startsWith(root+"/") || !existsSync(path)) return route.abort();
    return route.fulfill({path,contentType:mime[extname(path)]});
  });
  await page.addInitScript(() => {
    // Confirm a real MP3 produced non-zero output after the mixer's gain.
    const create = AudioContext.prototype.createBufferSource;
    window.sources = [];
    AudioContext.prototype.createBufferSource = function () {
      const source = create.call(this);
      const start = source.start;
      source.start = function (time,offset) {
        window.sources.push({offset, loop:this.loop, duration:this.buffer.duration});
        return start.call(this,time,offset);
      };
      return source;
    };
    const connect = GainNode.prototype.connect;
    GainNode.prototype.connect = function (...args) {
      if (args[0] === this.context.destination) {
        window.monitor = this.context.createAnalyser();
        connect.call(this,window.monitor);
      }
      return connect.apply(this,args);
    };
  });

  const origin = "https://unisson.invalid";
  const state = name => page.waitForSelector('.stage-audio[data-state="'+name+'"]');
  const toggle = page.locator(".stage-audio-toggle");
  const slider = page.locator(".stage-audio-volume input");
  const screen = () => page.goto(origin+"/ecran#code=fixture");
  const signal = () => page.waitForFunction(() => {
    if (!window.monitor) return false;
    const samples = new Float32Array(monitor.fftSize);
    monitor.getFloatTimeDomainData(samples);
    return samples.some(x => Math.abs(x)>.0005);
  });

  await screen();
  await state("ready");
  assert.equal(requests,0);
  assert.equal(await page.evaluate(()=>localStorage.getItem("unisson-stage-music")),null);
  await page.locator("h1").click();
  await state("playing");
  await signal();
  assert.equal(requests,1);
  const first = await page.evaluate(()=>sources[0]);
  assert.ok(first.loop && first.offset === 0 && Math.abs(first.duration - 32) < .01);
  await page.locator('[data-volume-step="10"]').click();
  assert.equal(await slider.inputValue(),"40");
  await page.locator('[data-volume-step="-10"]').click();
  assert.equal(await slider.inputValue(),"30");
  await slider.press("Home");
  await state("off");
  await toggle.click();
  await state("playing");
  assert.equal(await slider.inputValue(),"30");
  await page.locator('[data-action="play"]').click();
  await state("paused");
  await page.waitForFunction(()=>document.getElementById("show-audio").currentTime > .2);
  await signal();
  await page.locator('[data-control="close"]').click();
  await state("playing");
  assert.ok(await page.evaluate(()=>sources.at(-1).offset>0));
  const visible = value => page.evaluate(flag=>{
    Object.defineProperty(document,"hidden",{value:!flag,configurable:true});
    document.dispatchEvent(new Event("visibilitychange"));
  },value);
  await visible(false);
  await state("paused");
  await visible(true);
  await state("playing");
  assert.equal(requests,1);
  await toggle.click();
  await state("off");
  game.target=null;
  game.rev++;
  await page.reload();
  await state("off");
  await page.locator("h1").click();
  await state("off");
  assert.equal(requests,1);
  offline = true;
  await toggle.click();
  await state("error");
  offline = false;
  await toggle.click();
  await state("playing");
  await signal();
  assert.equal(requests,3);
  game.host=false;
  game.phase="closed";
  await page.goto(origin+"/jouer");
  await page.waitForSelector(".standby",{state:"attached"});
  await page.mouse.click(200,200);
  assert.equal(await toggle.count(),0);
  assert.equal(requests,3);
  assert.deepEqual(errors,[]);
  console.log("OK • first gesture, decoded loop, gain, interruption, playback, persisted mute, retry, tablet silence");
}

(async()=>{
  const browser=await chromium.launch({
    headless:true,
    executablePath:process.env.CHROMIUM||(existsSync("/usr/bin/chromium")?"/usr/bin/chromium":undefined),
    args:["--autoplay-policy=document-user-activation-required"]
  });
  try{await check(browser);}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
