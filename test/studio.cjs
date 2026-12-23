// Check a tablet reopening a failed writing job. This test never connects to a room.
const assert=require("node:assert/strict");
const {chromium}=require("playwright");
const {existsSync}=require("node:fs");
const {resolve,extname}=require("node:path");
const publicDir=resolve(__dirname,"../public");
const contentType={".mjs":"application/javascript",".html":"text/html",".css":"text/css",".woff2":"font/woff2",".webp":"image/webp"};
const brief="Le badge de Lina a disparu dans une boîte de gâteaux à Rabat.";
const phrase="Les chaises font des pompes";
const draft={
  title:"Le badge gourmand",split:4,
  verse:["Lina me cherche, je suis caché","Entre le miel et les amandes","Rabat se lève, les bureaux dorment","La porte ignore leurs commandes",
    "Un bout de sucre, une main qui plonge","Lina me trouve dans le gâteau","La porte s’ouvre et tout le monde","Demande à goûter mon manteau"],
  chorus:[phrase,"La porte en redemande","Un bip pour les gourmands"],
};
const me={id:"one",name:"Studio Atlas",work:"error",members:4,avatar:3,brief:{text:brief,mode:"keywords",fusion:"rock"},
 choices:{style:"chaabi",phrase,language:"fr"},
 error:"Le service de rédaction est indisponible. Réessaie ou saisis tes paroles complètes."};
const state={host:false,me,teams:[{id:"one",name:me.name}],phase:"studio",id:"fixture",rev:3,changed:Date.now(),settings:{participants:30,seconds:30}};
(async()=>{
  const br=await chromium.launch({executablePath:process.env.CHROMIUM||(existsSync("/usr/bin/chromium")?"/usr/bin/chromium":undefined)});
  try{
    const page=await br.newPage({viewport:{width:1024,height:768},locale:"fr-FR",hasTouch:true});
    page.setDefaultTimeout(5000);
    const posts=[],errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!=="https://unisson.invalid")return route.abort();
      if(url.pathname.startsWith("/api/live/")){
        if(req.method()==="POST"){
          posts.push(req.postDataJSON());
          state.rev++;
          Object.assign(me,{work:posts.at(-1).action==="generate"?"writing":"draft",draft,error:null});
        }
        return route.fulfill({json:{...state,time:Date.now()}});
      }
      const file=resolve(publicDir,url.pathname==="/jouer"?"live.html":"."+url.pathname);
      if(!file.startsWith(publicDir+"/")||!existsSync(file))return route.abort();
      return route.fulfill({path:file,contentType:contentType[extname(file)]});
    });
    await page.goto("https://unisson.invalid/jouer");
    const text=page.locator("#write-form textarea");
    await text.waitFor();
    assert.equal(await text.inputValue(),brief);
    assert.equal(await page.locator(".studio-notice").count(),1);
    assert.equal(await page.locator(".writing .reveal,.writing summary").count(),0);
    for(const size of [[1024,768],[937,670],[768,1024],[390,844],[320,650]]){
      await page.setViewportSize({width:size[0],height:size[1]});
      await page.locator("#write-form h2").tap();
      assert.ok(await text.isVisible());
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    }
    await page.locator(".studio-mode span").last().tap();
    assert.equal(await text.inputValue(),brief);
    await text.fill("");
    assert.ok(await text.evaluate(t=>t.form.checkValidity()),"Team and audience inputs are sufficient");
    await text.fill(brief);
    await page.locator("#write-form .primary").tap();
    await page.locator("#generate-form").waitFor();
    assert.equal(posts.length,1);
    assert.deepEqual(posts[0],{action:"write",mode:"lyrics",text:brief,fusion:"rock",local:false});
    await page.locator("[name=title]").fill("Mon titre");
    await page.locator('[data-action="show-brief"]').tap();
    assert.equal(await text.inputValue(),brief);
    await page.locator('[data-action="show-draft"]').tap();
    assert.equal(await page.locator("[name=title]").inputValue(),"Mon titre");
    assert.ok((await page.locator("[name=chorus]").inputValue()).includes(phrase));
    assert.equal(posts.length,1);
    assert.match(await page.locator("#generate-form .studio-hint").textContent(),/complète .*phrase imposée/);
    for(const name of ["title","verse2","chorus"])await page.locator('[name="'+name+'"]').fill("");
    await page.locator("[name=verse]").fill("Lina");
    await page.locator("#generate-form .primary").tap();
    await page.locator(".studio-busy").waitFor();
    assert.equal(posts.length,2);
    assert.deepEqual(posts[1],{action:"generate",title:"",verse:"Lina",verse2:"",chorus:""});
    assert.deepEqual(errors,[]);
    console.log("Studio OK • 5 tailles, saisie conservée et envoi en une fois avec un seul mot");
  }finally{await br.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
