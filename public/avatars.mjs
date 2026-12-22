import { avatarNames } from "./avatar-data.mjs";

export function avatarPortrait(index){
  const id = Number.isInteger(index) && index >= 0 && index < avatarNames.length ? index : 0;
  const sheet = Math.floor(id / 6);
  const cell = id % 6;
  return '<span class="team-portrait" data-sheet="'+sheet+'" data-row="'+Math.floor(cell / 3)+'" data-col="'+cell % 3+'" aria-hidden="true"></span>';
}

export function avatarPicker(){
  const options = avatarNames.map((name,index) =>
    '<label class="portrait-choice"><input name="avatar" value="'+index+'" type="radio" '+(index===0?"checked":"")+' aria-label="'+name+'">'+
    '<span class="portrait-card">'+avatarPortrait(index)+'<span class="portrait-name" aria-hidden="true">'+name+'</span></span></label>'
  ).join("");
  return '<fieldset class="avatar-picker"><legend>Choisissez votre avatar<span>30 avatars</span></legend>'+
    '<div class="portrait-grid">'+options+'</div></fieldset>';
}
