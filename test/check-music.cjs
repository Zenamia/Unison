// Test the real local recording and Web Audio graph, without a live room.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const {resolve}=require("node:path");
const {existsSync}=require("node:fs");
const root=resolve(__dirname,"../public");
const files=["/ambience.mjs","/check-music.mjs","/stage-audio/unisson-groove.mp3"];

async function run(browser){
  const page=await browser.newPage();
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  let downloads=0;
  await page.route("**/*",route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==="/")return route.fulfill({contentType:"text/html",body:`
      <button id="start">Commencer</button><div id="mount"></div><dialog id="player"></dialog>
      <script type="module">
        import {setupAmbience} from "/ambience.mjs";
        const create=AudioContext.prototype.createBufferSource;
        window.starts=[];
        AudioContext.prototype.createBufferSource=function(){
          const source=create.call(this), start=source.start;
          source.start=function(at,offset){
            starts.push({at,offset,duration:this.buffer.duration});
            return start.call(this,at,offset);
          };
          return source;
        };
        const connect=AudioNode.prototype.connect;
        AudioNode.prototype.connect=function(target,...args){
          if(this instanceof BiquadFilterNode){
            window.cutoff=this.frequency;
            window.record=target.gain;
          }
          if(target===this.context.destination){
            window.monitor=this.context.createAnalyser();
            monitor.fftSize=16384;
            connect.call(this,monitor);
          }
          return connect.call(this,target,...args);
        };
        window.update=setupAmbience({mount,player});
        update({phase:"soundcheck",check:{percent:0}});
      </script>`});
    if(!files.includes(path))return route.abort();
    const sound=path.endsWith(".mp3");
    if(sound)downloads++;
    return route.fulfill({path:root+path,contentType:sound?"audio/mpeg":"application/javascript"});
  });
  await page.goto("https://unisson.invalid/");
  const state=name=>page.waitForSelector('.stage-audio[data-state="'+name+'"]');
  await state("ready");
  assert.equal(downloads,0);
  await page.locator("#start").click();
  await state("playing");
  async function verify(phase,percent,hz,gain){
    await page.evaluate(({phase,percent})=>{
      // Repeated polls must not restart the mix or reset the ramps.
      for(let i=0;i<10;i++)update({phase,check:{percent}});
    },{phase,percent});
    await page.waitForFunction(({hz,gain})=>Math.abs(cutoff.value-(hz||monitor.context.sampleRate/2))<5&&
      Math.abs(record.value-gain)<.005,{hz,gain},{timeout:4000});
    await page.waitForFunction(()=>{
      const samples=new Float32Array(monitor.fftSize);
      monitor.getFloatTimeDomainData(samples);
      return samples.every(x=>Number.isFinite(x)&&Math.abs(x)<1)&&samples.some(x=>Math.abs(x)>.002);
    },undefined,{timeout:3000});
  }
  await verify("soundcheck",0,120,0);
  const starts=await page.evaluate(()=>window.starts);
  assert.equal(starts.length,2);
  assert.ok(Math.abs(starts[0].duration-32)<.01);
  assert.equal(starts[1].duration,4);
  assert.ok(Math.abs(starts[0].at-starts[0].offset-starts[1].at+starts[1].offset)<.001);
  await verify("soundcheck",24,120,0);
  await verify("soundcheck",25,166,.65);
  await verify("soundcheck",50,950,.82);
  await verify("soundcheck",75,4200,.95);
  await verify("soundcheck",100,null,1);
  await verify("lobby",0,null,1);
  await verify("awards",0,null,.12);
  await verify("ranking",0,null,1);
  assert.equal(await page.evaluate(()=>window.starts.length),2);
  await page.locator(".stage-audio-toggle").click();
  await state("off");
  await page.evaluate(()=>update({phase:"soundcheck",check:{percent:55}}));
  await page.locator(".stage-audio-toggle").click();
  await state("playing");
  await verify("soundcheck",55,950,.82);
  assert.equal(downloads,1);
  assert.deepEqual(errors,[]);
  console.log("Sound Check OK • percussion, bass, keys, full mix, award ducking and mute recovery.");
}
(async()=>{
  const browser=await chromium.launch({headless:true,
    executablePath:process.env.CHROMIUM||(existsSync("/usr/bin/chromium")?"/usr/bin/chromium":undefined),
    args:["--autoplay-policy=document-user-activation-required"]});
  try{await run(browser);}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
