import {decodePhoto,drawPoster,jpeg} from "./poster-art.mjs";
import {styles} from "./live-data.mjs";

const photoLimit=240000;
const panels=new WeakMap();
let expanded;
let requestAI=false;
let pending;
let selection;
let recentPhoto;
let camera;
let cameraStream;
let session=0;
const projectionRequests=new WeakMap();

// A late camera prompt, upload or decoding job must never attach an old
// team's photo to another group using the same tablet.
export function resetPosterSession(){
  session++;
  expanded=undefined;
  requestAI=false;
  pending=selection=recentPhoto=undefined;
  camera?.close();
  cameraStream?.getTracks().forEach(track=>track.stop());
}

export function posterPanel({intake=false,photo}={}){
  if(!intake&&!photo&&!pending)return "";
  const status='<p class="band-poster-status" data-poster-status role="status" hidden></p>';
  const head=intake
    ?'<header class="band-photo-heading"><h3 id="band-photo-title">Photo d’équipe</h3><small data-poster-summary>Facultative</small></header>'
    :'<summary><span>Pochette de groupe</span><small data-poster-summary>Prête</small></summary>';
  const actions=intake
    ?'<div class="band-poster-copy"><p>Posez ensemble. La photo reste privée jusqu’à votre accord de projection.</p>'+
      '<div class="band-poster-controls"><button type="button" class="primary" data-poster-camera>Prendre une photo</button>'+
      '<button type="button" class="secondary" data-poster-select>Importer une photo</button>'+
      '<input type="file" data-poster-file accept="image/*" hidden>'+
      '<input type="file" data-poster-capture accept="image/*" capture="environment" hidden></div></div>'
    :"";
  const preview='<div class="band-poster-preview" data-poster-preview hidden><canvas aria-label="Aperçu de l’affiche de groupe" role="img"></canvas>'+
    '<div class="band-poster-controls"><button type="button" class="secondary" data-poster-download>Télécharger le PNG</button>'+
    (intake?"":'<button type="button" class="secondary" data-poster-save hidden>Réessayer l’enregistrement</button>')+
    '<button type="button" class="poster-remove" data-poster-remove>Retirer</button></div>'+
    '<div class="band-poster-options">'+
    '<label class="band-poster-permission" data-poster-ai-label><input type="checkbox" data-poster-ai><span><b>Pochette IA selon le style musical</b>'+
    '<small>Avec l’accord de tous, j’autorise l’envoi de la photo à Kie AI pour transformer les tenues, les coiffures et le décor. Une seule création. L’original reste disponible.</small></span></label>'+
    (intake?"":'<p class="band-cover-notice" data-poster-notice hidden></p>'+
      '<button class="secondary" type="button" data-poster-switch hidden></button>'+
      '<label class="band-poster-permission" data-poster-share-label hidden><input type="checkbox" data-poster-share><span><b>Projeter cette pochette</b><small>Nous avons vérifié les visages et autorisons cet aperçu sur le grand écran.</small></span></label>')+
    '</div>'+
    '</div>';
  const tag=intake?"section":"details";
  const attributes=intake?' class="band-poster band-poster--intake" data-poster-panel="intake" aria-labelledby="band-photo-title"'
    :' class="band-poster" data-poster-panel="studio"';
  return '<'+tag+attributes+'>'+head+'<div class="band-poster-body">'+actions+status+preview+'</div></'+tag+'>';
}

async function photoRequest(headers,{id,version,method="GET",body,ai}={}){
  const auth=headers(method==="PATCH");
  if(method==="POST")auth["content-type"]="image/jpeg";
  if(ai)auth["x-unisson-cover"]="requested";
  const query=version?"?version="+encodeURIComponent(version):"";
  const response=await fetch("/api/live/poster"+(id?"/"+encodeURIComponent(id):"")+query,{
    method,headers:auth,body,cache:"no-store",signal:AbortSignal.timeout(20000),
  });
  if(!response.ok){
    const data=await response.json().catch(()=>({}));
    throw new Error(data.error||"La photo est momentanément indisponible.");
  }
  return method==="GET"?response.blob():response.json();
}

async function normalizePhoto(image){
  const w=image.naturalWidth||image.videoWidth||image.width;
  const h=image.naturalHeight||image.videoHeight||image.height;
  if(!w||!h)throw new Error("La caméra n’a pas encore démarré.");
  const canvas=document.createElement("canvas");
  let factor=Math.min(1,1260/Math.max(w,h));
  for(const quality of [.87,.72,.57,.52]){
    canvas.width=Math.max(1,Math.round(w*factor));
    canvas.height=Math.max(1,Math.round(h*factor));
    const context=canvas.getContext("2d");
    context.fillStyle="#1f1632";
    context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(image,0,0,canvas.width,canvas.height);
    const blob=await jpeg(canvas,quality);
    if(blob.size<=photoLimit)return blob;
    factor*=.80;
  }
  throw new Error("Cette photo est trop volumineuse.");
}

function cameraDialog(){
  if(camera)return camera;
  camera=document.createElement("dialog");
  camera.className="band-camera";
  camera.setAttribute("aria-label","Appareil photo de l’équipe");
  camera.innerHTML='<div><video autoplay muted playsinline></video><div class="band-poster-controls"><button class="primary" type="button" data-camera-shutter>Prendre la photo</button><button type="button" class="secondary" data-camera-close>Fermer</button></div></div>';
  camera.querySelector("[data-camera-close]").addEventListener("click",()=>camera.close());
  camera.addEventListener("close",()=>{
    cameraStream?.getTracks().forEach(track=>track.stop());
    cameraStream=null;
    camera.querySelector("video").srcObject=null;
  });
  document.body.append(camera);
  return camera;
}

async function openCamera(onPhoto,onError,fallback){
  if(!navigator.mediaDevices?.getUserMedia){fallback.click();return;}
  const dialog=cameraDialog();
  if(dialog.open)return;
  const current=session;
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:"environment"},width:{ideal:1260}}});
    if(current!==session){stream.getTracks().forEach(track=>track.stop());return;}
    cameraStream=stream;
    const video=dialog.querySelector("video");
    video.srcObject=cameraStream;
    dialog.querySelector("[data-camera-shutter]").onclick=()=>{
      if(!video.videoWidth)return;
      const still=document.createElement("canvas");
      still.width=video.videoWidth;
      still.height=video.videoHeight;
      still.getContext("2d").drawImage(video,0,0);
      onPhoto(still);
      dialog.close();
    };
    dialog.showModal();
  }catch{
    if(current!==session)return;
    cameraStream?.getTracks().forEach(track=>track.stop());
    cameraStream=null;
    onError("Caméra indisponible. Tu peux choisir une photo dans la galerie.");
  }
}

function paint(canvas,image,info){
  if(/[\u0600-\u06FF]/u.test((info.name||"")+(info.title||"")))document.fonts?.load("800 101px Alexandria","العربية").catch(()=>{});
  drawPoster(canvas,image,info);
  if(document.fonts?.status==="loading")document.fonts.ready.then(()=>{
    if(canvas.isConnected&&canvas.dataset.version===info.version)drawPoster(canvas,image,info);
  });
}

export async function savePendingPoster(headers){
  const current=session;
  if(selection)await selection;
  if(current!==session)return;
  const toSave=pending;
  if(!toSave)return;
  const state=await photoRequest(headers,{method:"POST",body:toSave,ai:requestAI});
  if(current!==session)return;
  if(pending===toSave){pending=undefined;requestAI=false;}
  if(state.me?.poster)recentPhoto={id:state.me.id,version:state.me.poster.version,blob:toSave};
  return state;
}

export function mountPosterPanel(scope,{team,headers,onState}){
  // A cover may finish while a team types. Update just this panel, never
  // remount the adjacent lyric editors or lose their caret position.
  let panel=scope.querySelector("[data-poster-panel]");
  const key=team?JSON.stringify([team.id,team.poster,Boolean(pending)]):"intake";
  if(panel&&panels.get(panel)===key)return;
  if(team){
    const parent=scope.querySelector("section.surface");
    if(!parent)return;
    panel?.remove();
    parent.insertAdjacentHTML("beforeend",posterPanel({photo:team.poster}));
    panel=parent.querySelector("[data-poster-panel]");
  }
  if(!panel)return;
  const current=session;
  const intake=panel.dataset.posterPanel==="intake";
  const metadata=team?.poster;
  const element=label=>panel.querySelector("[data-poster-"+label+"]");
  const preview=element("preview");
  const status=element("status");
  const share=element("share");
  const ai=element("ai");
  const toggle=element("switch");
  const canvas=preview.querySelector("canvas");
  const fileInput=element("file");
  const cameraInput=element("capture");
  const nameInput=scope.querySelector('#join-form [name="name"]');
  let currentImage;
  let busy=false;
  let drawing=0;
  function say(message){
    status.textContent=message;
    status.hidden=!message;
  }
  panels.set(panel,key);
  if(!intake){
    panel.open=expanded??true;
    panel.addEventListener("toggle",()=>{if(panel.isConnected)expanded=panel.open;});
  }

  function info(){
    const name=team?.name||nameInput?.value||"Votre groupe";
    return {name,ai:metadata?.ai,style:metadata?.style||team?.choices?.style};
  }
  function updateSummary(){
    const style=styles.find(item=>item.id===info().style)?.label;
    element("summary").textContent=metadata?(style||"Prête"):(pending?"Photo choisie":intake?"Facultative":"Aperçu local");
    const phase=metadata?.cover||"off";
    ai.checked=metadata?["queued","generating","ready"].includes(phase):requestAI;
    element("ai-label").hidden=phase==="ready"||phase==="used"||phase==="error";
    if(!intake){
      element("save").hidden=!pending||!team;
      element("share-label").hidden=!metadata||Boolean(pending);
      share.checked=Boolean(metadata?.show);
      toggle.hidden=phase!=="ready";
      toggle.textContent=metadata?.ai?"Revenir à la photo d’origine":"Voir la pochette IA";
      const message={
        queued:style?"Votre place est réservée en studio photo.":"La création démarrera dès que votre style musical sera choisi.",
        generating:"Transformation en cours. Vous pouvez continuer à jouer.",
        ready:metadata?.ai?"Pochette IA prête. Vérifiez les visages avant de la projeter.":"Vous voyez la photo d’origine. La pochette IA est disponible.",
        error:"Transformation indisponible. Votre photo d’origine reste utilisable.",
        used:"La création IA de cette équipe a déjà été lancée.",
      }[phase];
      element("notice").hidden=!message;
      element("notice").textContent=message||"";
      if(phase==="ready")element("summary").textContent=metadata?.show?"Projection autorisée":"Pochette IA à vérifier";
    }
  }
  async function display(blob){
    const id=String(++drawing);
    canvas.dataset.version=id;
    const image=await decodePhoto(blob);
    if(!panel.isConnected||canvas.dataset.version!==id)return;
    currentImage=image;
    paint(canvas,image,{...info(),version:id});
    preview.hidden=false;
    updateSummary();
  }
  const pendingAtMount=pending;
  if(pendingAtMount){
    display(pendingAtMount).catch(error=>say(error.message));
  }else if(metadata){
    const cached=recentPhoto?.id===team.id&&recentPhoto.version===metadata.version;
    const source=cached?Promise.resolve(recentPhoto.blob):photoRequest(headers,{id:team.id,version:metadata.version});
    source.then(blob=>{
      if(pending||!panel.isConnected)return;
      recentPhoto={id:team.id,version:metadata.version,blob};
      return display(blob);
    }).catch(error=>say(error.message));
  }
  updateSummary();
  nameInput?.addEventListener("input",()=>{
    if(currentImage)paint(canvas,currentImage,{...info(),version:canvas.dataset.version});
  });

  function setBusy(next){
    busy=next;
    for(const button of panel.querySelectorAll("button"))button.disabled=next;
    ai.disabled=next;
    if(share)share.disabled=next;
  }
  function updateTeam(next){
    if(current!==session)return;
    onState(next);
  }
  async function save(){
    const state=await savePendingPoster(headers);
    if(state)updateTeam(state);
  }
  function choose(image){
    if(!intake||busy||current!==session)return;
    setBusy(true);
    requestAI=false;
    ai.checked=false;
    say("Préparation de la pochette…");
    const candidate=Promise.resolve(image).then(normalizePhoto);
    selection=candidate.then(blob=>{if(current===session)pending=blob;return blob;});
    const chosen=selection;
    chosen.then(async blob=>{
      if(current!==session)return;
      await display(blob);
      if(current===session)say("Photo prête. Elle sera enregistrée à l’inscription.");
    }).catch(error=>{say(error.message);updateSummary();}).finally(()=>{
      if(selection===chosen)selection=undefined;
      setBusy(false);
    });
  }
  if(intake){
    for(const input of [fileInput,cameraInput]){
      input.addEventListener("change",()=>{
        const file=input.files?.[0];
        input.value="";
        if(!file)return;
        if(file.size>20000000){say("Choisis une photo de moins de 20 Mo.");return;}
        if(!busy)choose(decodePhoto(file));
      });
    }
    element("camera").addEventListener("click",()=>openCamera(choose,say,cameraInput));
    element("select").addEventListener("click",()=>fileInput.click());
  }else{
    element("save").addEventListener("click",async()=>{
      setBusy(true);
      try{await save();}catch(error){say(error.message);}finally{setBusy(false);}
    });
  }
  element("download").addEventListener("click",()=>{
    canvas.toBlob(blob=>{
      if(!blob)return;
      const url=URL.createObjectURL(blob);
      const link=document.createElement("a");
      link.href=url;
      const label=info().name.replace(/[^\p{L}\p{N}-]+/gu,"-").replace(/^-+|-+$/g,"");
      link.download=(label||"unisson")+"-affiche.png";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(()=>URL.revokeObjectURL(url),2000);
    },"image/png");
  });
  element("remove").addEventListener("click",async()=>{
    if(pending){
      pending=undefined;
      requestAI=false;
      currentImage=undefined;
      preview.hidden=true;
      say("");
      updateSummary();
      if(metadata&&team){
        try{await display(await photoRequest(headers,{id:team.id,version:metadata.version}));}
        catch(error){say(error.message);}
      }
      return;
    }
    if(!team||!metadata)return;
    setBusy(true);
    try{
      const next=await photoRequest(headers,{method:"DELETE"});
      recentPhoto=undefined;
      updateTeam(next);
    }catch(error){say(error.message);}finally{setBusy(false);}
  });
  async function patch(options){
    if(!team||!metadata||busy)return;
    setBusy(true);
    try{
      const next=await photoRequest(headers,{method:"PATCH",body:JSON.stringify({...options,version:metadata.version})});
      updateTeam(next);
    }catch(error){
      updateSummary();
      say(error.message);
    }finally{setBusy(false);}
  }
  ai.addEventListener("change",()=>{
    if(intake||pending)requestAI=ai.checked;
    else patch({ai:ai.checked});
  });
  toggle?.addEventListener("click",()=>patch({useCover:!metadata.ai}));
  share?.addEventListener("change",()=>patch({show:share.checked}));
}

export function hideTeamPoster(container){
  if(!container)return;
  projectionRequests.delete(container);
  container.hidden=true;
  container.replaceChildren();
  container.closest(".player")?.classList.remove("has-team-poster");
}

async function portrait(index){
  const id=Number.isInteger(index)&&index>=0&&index<30?index:0;
  const sheet=new Image();
  sheet.src="/art/collectif-"+Math.floor(id/6)+".webp";
  await sheet.decode();
  const panel=document.createElement("canvas");
  const w=panel.width=sheet.naturalWidth/3;
  const h=panel.height=sheet.naturalHeight/2;
  panel.getContext("2d").drawImage(sheet,(id%3)*w,Math.floor(id%6/3)*h,w,h,0,0,w,h);
  return panel;
}

export function showTeamPoster(container,{team,poster,headers}){
  if(!container)return;
  const version=poster?.show?poster.version:"avatar";
  const key=JSON.stringify([team?.id,team?.name,team?.avatar,version]);
  if(projectionRequests.get(container)?.key===key)return;
  hideTeamPoster(container);
  if(!team)return;
  const request={key};
  projectionRequests.set(container,request);
  const draw=(image,kind)=>{
    if(projectionRequests.get(container)!==request)return;
    const canvas=document.createElement("canvas");
    canvas.setAttribute("role","img");
    canvas.setAttribute("aria-label","Pochette de "+team.name);
    canvas.dataset.version=version;
    paint(canvas,image,{...team,style:poster?.style||team.choices?.style,version,ai:kind==="cover",avatarFallback:kind==="avatar"});
    container.replaceChildren(canvas);
    container.hidden=false;
    container.closest(".player")?.classList.add("has-team-poster");
  };
  const fallback=()=>portrait(team.avatar).then(image=>draw(image,"avatar")).catch(()=>draw(null,"avatar"));
  if(!poster?.show)return fallback();
  return photoRequest(headers,{id:team.id,version}).then(decodePhoto)
    .then(image=>draw(image,poster.ai?"cover":"photo")).catch(fallback);
}
