// Browser-only rehearsal. All network requests, including audio, stay local.
const assert=require('node:assert/strict');
const {chromium}=require("playwright");
const {existsSync,mkdirSync}=require('node:fs');
const {resolve,extname}=require('node:path');
const root=resolve(__dirname,'../public');
const images=process.env.UNISSON_SHOTS;
const mime={".html":"text/html",".css":"text/css",".mjs":"application/javascript",".webp":"image/webp",".woff2":"font/woff2",".mp3":"audio/mpeg",".png":"image/png"};
const formats=process.argv.slice(2);
if(!formats.length)formats.push('1280x720','1024x768','1920x1080','1366x600');
const teams=Array.from({length:30},(_,i)=>({
  id:'team-'+i,avatar:i,members:4,ready:true,online:true,work:"done",tracks:2,
  title:i===0?'هذا المساء نكتب الأغاني ونفتح الباب':'La musique de la salle '+(i+1),
  name:i===0?'مجموعة القهوة والنجوم':i%3===0?"Les voix de l'atelier "+(i+1):'La troupe '+(i+1)
}));
const ranking=teams.map(t=>({...t,count:29,average:9.89}));
const answers=teams.slice(1).map(({id},i)=>({id,value:i%2===0?
   'أهلاً بك يا صديقي، لننطلق في مغامرة هذا الصباح إلى المطبخ '+i:
   'Les cafés dansent sur une table au beau milieu de la salle '+i}));
const choices=Array.from({length:6},(_,i)=>({id:'style'+i,label:'Disco de mariage',total:3+i}));
const lines=Array.from({length:16},(_,i)=>'Une petite chanson pour le grand écran '+(i+1));
const steps={
  lobby:{},studio:{},
  question:{round:{team:teams[0].id,index:0,title:"Quel genre musical ?",key:"style",options:choices,total:27}},
  messages:{phase:"question",round:{team:teams[0].id,index:1,title:"Quel mot ou quelle phrase faut-il chanter ?",key:"phrase",messages:answers,total:29}},
  reveal:{round:{team:teams[0].id,index:1,title:"Quel mot ou quelle phrase faut-il chanter ?",key:"phrase",messages:answers,total:29,winner:answers.at(-1).value}},
  result:{phase:"reveal",round:{team:teams[0].id,index:2,title:"Dans quelle langue ?",key:"language",options:[{id:"fr",label:"Français",total:15},{id:"ar",label:"Arabe",total:12}],total:27,winner:"fr"}},
  ranking:{},show:{},
  projection:{phase:"show",target:teams[0].id,performance:{lines,cues:[{text:answers[0].value,start:0,end:58},{text:answers[1].value,start:59,end:60}]}},
  rating:{target:teams[0].id},rated:{target:teams[0].id},
  booklet:{phase:"show",target:teams[1].id,performance:{lines,cues:[]}},
};
async function check(page,size,label,failures) {
  const result=await page.evaluate(async()=>{
    await document.fonts.ready;
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const issues=[];
    if(document.documentElement.scrollHeight>innerHeight+1||document.documentElement.scrollWidth>innerWidth+1)issues.push("page");
    const open=document.querySelector("dialog[open]")||document;
    const summary=document.querySelector(".screen-controls summary");
    for(const node of open.querySelectorAll("button,input,summary,.stage-team-card,h1,h2,.bubble,.rank-team,.chart-row,.lyric-sheet p,#lyric-current,#lyric-next")){
      if(node.closest("details:not([open]) .stack"))continue;
      const r=node.getBoundingClientRect();
      if(!r.width||!r.height)continue;
      if(r.left<-.5||r.top<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5)issues.push([node.id||node.className,Math.round(r.right),Math.round(r.bottom)]);
      if(summary&&!summary.parentElement.open&&node.closest("section")){
        const s=summary.getBoundingClientRect();
        if(r.right>s.left&&r.bottom>s.top)issues.push("menu overlap");
      }
    }
    for(const node of document.querySelectorAll(".stage-teams,.rank-list,.playlist,.screen-controls,.bubbles,dialog[open],.lyric-sheet")){
      if(node.clientHeight&&node.scrollHeight>node.clientHeight+2&&/(auto|scroll)/.test(getComputedStyle(node).overflowY))issues.push("scroll "+node.className);
    }
    const section=document.querySelector("dialog[open] .player-body")||document.querySelector("#content>section");
    return {issues,scale:section?.style.scale||1};
  });
  if(result.issues.length)failures.push([size,label,result.issues]);
  if(images){
    console.log(size,label,result.scale,result.issues);
    await page.screenshot({path:images+'/'+size+'-'+label+'.jpg',quality:87,type:'jpeg',animations:"disabled"});
  }
}
(async()=>{
 if(images)mkdirSync(images,{recursive:true});
 const b=await chromium.launch({executablePath:process.env.CHROMIUM||(existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined)});
 const failures=[];
 try{
  const page=await b.newPage({reducedMotion:'reduce'});
  page.setDefaultTimeout(4800);
  page.on('pageerror',e=>failures.push(e.message));
  let state;
  await page.route('**/*',route=>{
    let {pathname}=new URL(route.request().url());
    if(pathname==='/api/live/state')return route.fulfill({json:state});
    if(pathname.startsWith('/api/live/audio/'))pathname='/stage-audio/unisson-groove.mp3';
    const file=resolve(root,pathname==='/ecran'?'live.html':'.'+pathname);
    if(!file.startsWith(root+'/')||!existsSync(file))return route.abort();
    return route.fulfill({path:file,contentType:mime[extname(file)]});
  });
  let rev=0;
  for(const [label,step] of Object.entries(steps)){
    state={phase:label,host:true,id:"fixture",rev:++rev,changed:Date.now(),time:Date.now(),deadline:Date.now()+30000,settings:{participants:180,seconds:30},participants:120,teams,ranking,...step};
    if(rev===1)await page.goto("https://unisson.invalid/ecran#code=fixture");
    else await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForFunction(s=>document.body.dataset.phase===s.phase&&(!s.round||document.querySelector(".question-head h1")?.textContent===s.round.title),state);
    if(step.performance)await page.waitForSelector("#player[open]");
    for(const size of formats){
      const [width,height]=size.split("x").map(Number);
      await page.setViewportSize({width,height});
      await check(page,size,label,failures);
      if(label==='messages'){
        const menu=page.locator(".screen-controls summary");
        await menu.click();
        await check(page,size,"controls",failures);
        await page.keyboard.press("Escape");
        assert.equal(await page.locator(".screen-controls[open]").count(),0);
      }
    }
    if(label==='ranking'||label==='show'){
      const root=label==='show'?".playlist":".rank-list";
      const seen=[];
      const more=page.locator(root+' + .stage-pages button').last();
      for(let i=0;i<12;i++){
        seen.push(...await page.locator(root+">:visible").allTextContents());
        if(await more.isDisabled())break;
        await more.click();
      }
      assert.equal(new Set(seen).size,30);
    }
    if(label==="reveal")assert.equal(await page.locator(".bubble:visible").last().textContent(),answers.at(-1).value);
  }
  assert.deepEqual(failures,[]);
  console.log('No scrolling or inaccessible controls.',formats.join(', '));
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
