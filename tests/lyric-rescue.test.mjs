import {test} from "node:test";
import assert from "node:assert/strict";
import {createEngine,newRoom} from "../lib/room.mjs";
import {needsWriting} from "../lib/lyrics.mjs";
import {rescueLyrics} from "../lib/lyric-rescue.mjs";

function complete(phrase,input,language="fr"){
  const engine=createEngine(newRoom());
  const team={name:"Les Dinos",choices:{phrase,language,style:"rap"}};
  const draft=rescueLyrics(engine,team,input,engine.choices(team));
  assert.equal(draft.completed,true);
  assert.equal(draft.chorus.filter(line=>line===phrase).length,1);
  assert.equal(needsWriting(draft,"rap"),false);
  return draft;
}

test("Local completion preserves the team's edits, section order, exact hook and title",()=>{
  const input={mode:"lyrics",text:"Notre histoire",fusion:"rock",edited:{
    title:"La valise de Lina",verse:["Lina ouvre sa valise","Un badge tombe par terre"],
    split:1,chorus:["Un petit clic et puis s’en va"],
  }};
  const draft=complete("Ouvrez les portes !",input);
  assert.equal(draft.title,input.edited.title);
  assert.equal(draft.fusion,input.fusion);
  assert.equal(draft.verse[0],input.edited.verse[0]);
  assert.equal(draft.verse[draft.split],input.edited.verse[1]);
  assert.ok(draft.chorus.includes(input.edited.chorus[0]));
});

test("The local writer can start with a single detail, an empty verse or just a hook",()=>{
  const phrase="C’est la dernière version, promis !";
  for(const text of ["Franky","[Couplet 1]\nFranky\n[Refrain]\n"+phrase,""]){
    const draft=complete(phrase,{mode:"lyrics",text});
    if(text)assert.ok(draft.verse.includes("Franky"));
    assert.match(draft.verse.join(" "),/dossier/);
    assert.doesNotMatch(draft.verse.join(" "),/\[|\]|paroles|rythme/);
  }
});

test("Blank final edits recover the original story, title and phrase",()=>{
  const draft=complete("Le thé a pris un taxi",{
    mode:"lyrics",text:"Le jour où Imane a pris la boîte rouge",edited:{
      title:"Le cadeau rouge",verse:[],split:0,chorus:[],
    },
  });
  assert.match(draft.verse.join(" "),/Imane/);
  assert.equal(draft.title,"Le cadeau rouge");
});

test("Local Arabic completion keeps a mixed-language hook intact",()=>{
  const draft=complete("On s’est réunis pour choisir la date",{mode:"keywords",text:"موعد مع أيمن"},"ar");
  assert.match(draft.verse.join(" "),/أيمن/);
  assert.ok(draft.verse.every(line=>/\p{Script=Arabic}/u.test(line)));
});
