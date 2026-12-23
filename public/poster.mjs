import {drawPoster} from "./poster-art.mjs";
import {avatarNames} from "./avatar-data.mjs";

// A delayed sprite decode must never replace the next song's sleeve.
const requests=new WeakMap();

export function hideTeamPoster(container){
  if(!container)return;
  requests.delete(container);
  container.hidden=true;
  container.replaceChildren();
}

export async function showTeamPoster(container,{team}){
  if(!container)return;
  if(!team)return hideTeamPoster(container);
  const avatar=Number.isInteger(team.avatar)&&team.avatar>=0&&team.avatar<avatarNames.length?team.avatar:0;
  const style=team.style??team.choices?.style;
  const key=JSON.stringify([team.id,team.name,avatar,style]);
  if(requests.get(container)?.key===key)return;

  hideTeamPoster(container);
  const request={key};
  requests.set(container,request);
  const sheet=new Image();
  sheet.src="/art/collectif-"+Math.floor(avatar/6)+".webp";
  const loaded=await sheet.decode().then(()=>sheet,()=>null);
  if(requests.get(container)!==request)return;

  const canvas=document.createElement("canvas");
  canvas.setAttribute("role","img");
  canvas.setAttribute("aria-label","Pochette de "+team.name);
  canvas.dataset.version="avatar";
  const paint=()=>drawPoster(canvas,loaded,{name:team.name,avatar,style});
  paint();
  container.replaceChildren(canvas);
  container.hidden=false;
  if(document.fonts?.status==="loading")document.fonts.ready.then(()=>{
    if(canvas.isConnected&&requests.get(container)===request)paint();
  });
}
