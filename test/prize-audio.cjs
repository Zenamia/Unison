// Decode the exact files that will play on stage, using a local Chromium tab.
const {chromium}=require("playwright");
const {existsSync}=require("node:fs");
const {resolve}=require("node:path");
const assert=require("node:assert/strict");

async function verify(browser){
  const page=await browser.newPage();
  const fetched=[];
  const root=resolve(__dirname,"../public");
  const errors=[];
  page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",route=>{
    const {origin,pathname}=new URL(route.request().url());
    if(origin!=="https://unisson.invalid")return route.abort();
    if(pathname==="/")return route.fulfill({contentType:"text/html",body:"<button>FX</button>"});
    const path=resolve(root,"."+pathname);
    if(!path.startsWith(root+"/")||!existsSync(path))return route.abort();
    if(pathname.endsWith(".mp3"))fetched.push(pathname);
    return route.fulfill({path,contentType:pathname.endsWith(".mjs")?"application/javascript":"audio/mpeg"});
  });
  await page.goto("https://unisson.invalid/");
  await page.locator("button").click();
  const {calls,stats}=await page.evaluate(async()=>{
    const {playPrizeAudio,preloadPrizeAudio,stopPrizeAudio}=await import("/prize-audio.mjs");
    const {suspenseMs}=await import("/live-data.mjs");
    const ctx=new AudioContext();
    function rms(buffer,t){
      const start=Math.round(buffer.sampleRate*t);
      const data=buffer.getChannelData(0).subarray(start,start+Math.round(buffer.sampleRate*.08));
      return Math.sqrt(data.reduce((sum,n)=>sum+n*n,0)/data.length);
    }
    const create=ctx.createBufferSource.bind(ctx);
    const calls=[];
    ctx.createBufferSource=()=>{
      const source=create();
      const start=source.start.bind(source),stop=source.stop.bind(source);
      source.start=(when,offset)=>{calls.push(["start",offset]);start(when,offset)};
      source.stop=when=>{calls.push(["stop"]);stop(when)};
      return source;
    };
    // Cancel immediately, before the response or AudioContext resume.
    const first=playPrizeAudio(ctx,3);
    stopPrizeAudio();
    await first;
    const clips=await preloadPrizeAudio(ctx);
    const stats=Object.keys(suspenseMs).map((place,i)=>{
      const hit=suspenseMs[place]/1000;
      const clip=clips[i];
      return {place,roll:rms(clip,hit-.78),gap:rms(clip,hit-.13),impact:rms(clip,hit)};
    });
    await playPrizeAudio(ctx,3,-220);
    await playPrizeAudio(ctx,2,800);
    stopPrizeAudio();
    await playPrizeAudio(ctx,1,20_000);
    await ctx.close();
    return {stats,calls};
  });
  assert.deepEqual(calls.map(x=>x[0]),["start","stop","start","stop"]);
  assert.ok(calls[2][1]>=.799);
  assert.equal(fetched.length,3);
  assert.deepEqual(errors,[]);
  for(const {place,gap,impact,roll} of stats){
    assert.ok(gap<.003 && impact>.16 && roll>.03,"Incorrect accent timing for place "+place);
  }
  console.log("Podium audio OK — aligned rolls, suspense gaps, impacts, late arrivals and cancellation.");
}

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM||(existsSync("/usr/bin/chromium")?"/usr/bin/chromium":undefined)});
  try{await verify(browser)}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
