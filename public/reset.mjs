import {resetPosterSession} from "./poster.mjs";

function hostReset({player,act,notify}){
  const dialog=document.createElement("dialog");
  dialog.className="reset-dialog";
  dialog.setAttribute("aria-labelledby","reset-heading");
  dialog.setAttribute("aria-describedby","reset-impact reset-settings");
  dialog.innerHTML=`
    <div class="reset-content">
      <p class="reset-count"></p>
      <h2 id="reset-heading">Réinitialiser la salle&nbsp;?</h2>
      <p id="reset-impact">Toutes les tablettes reviendront à l’accueil. Les équipes, photos, paroles, morceaux et votes seront retirés de la partie. Cette action est irréversible.</p>
      <p id="reset-settings"></p>
      <p role="alert" class="reset-error" hidden></p>
      <div class="reset-actions">
        <button type="button" class="reset-cancel" autofocus>Annuler</button>
        <button type="button" class="reset-confirm">Réinitialiser</button>
      </div>
    </div>`;
  document.body.append(dialog);

  let current;
  let confirming;
  let busy=false;
  const confirm=dialog.querySelector(".reset-confirm");
  const cancel=dialog.querySelector(".reset-cancel");
  const error=dialog.querySelector(".reset-error");
  const count=dialog.querySelector(".reset-count");
  const settings=dialog.querySelector("#reset-settings");

  function describe(){
    const size=current.teams.length;
    const members=current.teams.reduce((sum,team)=>sum+team.members,0);
    count.textContent=size+" équipe"+(size===1?"":"s")+" · "+members+" personne"+(members===1?"":"s");
    const {expectedTeams,seconds}=current.settings;
    settings.textContent="Réglages conservés · "+(expectedTeams?expectedTeams+" équipes attendues · ":"")+seconds+" s par question";
  }

  function ask(){
    if(!current?.host||busy||dialog.open)return;
    confirming=current.id;
    error.hidden=true;
    describe();
    dialog.showModal();
  }
  const buttons=[];
  for(const slot of [document.querySelector(".top-actions"),player.querySelector(".projection-tools")]){
    if(!slot)continue;
    const button=document.createElement("button");
    button.type="button";
    button.hidden=true;
    button.className="reset-trigger";
    button.setAttribute("aria-label","Réinitialiser la salle");
    button.setAttribute("aria-haspopup","dialog");
    button.innerHTML='<span aria-hidden="true">↺︎</span>Réinitialiser';
    button.addEventListener("click",ask);
    slot.insertBefore(button,slot.querySelector("button"));
    buttons.push(button);
  }
  cancel.addEventListener("click",()=>dialog.close());
  dialog.addEventListener("cancel",event=>{if(busy)event.preventDefault();});
  confirm.addEventListener("click",async()=>{
    if(busy||!current?.host||current.id!==confirming)return;
    busy=cancel.disabled=confirm.disabled=true;
    confirm.textContent="En cours…";
    error.hidden=true;
    try{
      const ok=await act("host",{action:"reset",confirm:true,roomId:confirming});
      if(ok){
        dialog.close();
        notify("Salle réinitialisée. Les inscriptions sont fermées.");
      }else if(dialog.open){
        error.textContent="La remise à zéro n’a pas été confirmée. Vérifiez la connexion avant de réessayer.";
        error.hidden=false;
      }
    }finally{
      busy=cancel.disabled=confirm.disabled=false;
      confirm.textContent="Réinitialiser";
    }
  });

  return next=>{
    current=next;
    for(const button of buttons)button.hidden=!current.host;
    if(!dialog.open)return;
    if(!current.host||current.id!==confirming)dialog.close();
    else describe();
  };
}

export function setupReset(options){
  const sync=options.hostView?hostReset(options):null;
  // A poll started before reset may finish *after* the new room is accepted.
  // Revisions restart from 1, so the old room must also be rejected by ID.
  const retired=new Set();
  return (next,previous)=>{
    if(retired.has(next.id))return false;
    if(previous?.id&&previous.id!==next.id){
      retired.add(previous.id);
      resetPosterSession();
    }
    sync?.(next);
    return true;
  };
}
