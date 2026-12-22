import { avatarNames } from "./avatar-data.mjs";

export const maxTeams=30;
export const maxMembers=80;
export const maxParticipants=maxTeams*maxMembers;
export const avatars = avatarNames;
export const styles = [
  { id:"disco", label:"Disco de mariage", icon:"🪩", sound:"wedding disco, four-on-the-floor, funky bass and brass" },
  { id:"rap", label:"Rap de vestiaire", icon:"🎤", sound:"playful hip hop, punchy drums, rhythmic verse and melodic hook" },
  { id:"opera", label:"Opéra tragique", icon:"🎭", sound:"comic opera, dramatic orchestral strings and theatrical lead" },
  { id:"chaabi", label:"Chaâbi de fête", icon:"🥁", sound:"festive Moroccan chaabi, lively percussion and call-and-response" },
  { id:"rock", label:"Rock de stade", icon:"🎸", sound:"arena rock, electric guitars, live drums and singalong chorus" },
  { id:"pop", label:"Pop années 80", icon:"⚡", sound:"80s synth pop, bright synths and a catchy upbeat chorus" },
];
export const languages = [
  { id:"fr", label:"Français", icon:"🎙️", sound:"clear French pronunciation" },
  { id:"ar", label:"Arabe", icon:"🎙️", sound:"clear Arabic pronunciation with Arabic-language lead vocals" },
];
export const questions = [
  { id:"style", title:"Quel genre musical ?", options:styles },
  { id:"phrase", title:"Quel mot ou quelle phrase faut-il chanter ?" },
  { id:"language", title:"Dans quelle langue ?", options:languages },
];
export const safePhrases = {
  fr:[
    "Le croissant prend la parole", "On danse entre deux réunions", "Et soudain, un solo de kazoo",
    "Le café mérite une médaille", "Ce refrain a son propre badge", "Même le Wi-Fi veut danser",
    "Le badge fait le moonwalk", "Un solo de photocopieuse", "Les post-it font la ola",
    "La réunion en pyjama", "Les stylos jouent du tambour", "La cafetière veut un rappel",
    "Le lundi porte des paillettes", "Mon agenda fait du chaâbi", "Un couscous en backstage",
    "Le tableur chante en duo", "Les chaises font les chœurs", "Un thé à la menthe, deux micros",
  ],
  ar:[
    "القهوة تستحق ميدالية", "هيا نرقص بين الاجتماعات", "حتى الواي فاي يريد أن يرقص",
    "هذا اللحن له شارة خاصة", "والآن حان وقت التصفيق", "حتى القهوة ترقص",
    "الطابعة تعزف وحدها", "الشاي بالنعناع نجم الحفلة", "الأقلام تقرع الطبول",
  ],
};

// Pick locally. Only a submitted phrase goes to the room.
export function phraseIdeas(random=Math.random){
  const pool=[...safePhrases.fr];
  const take=list=>list.splice(Math.floor(random()*list.length),1)[0];
  const picks=[take(pool),take(pool),take(pool)];
  picks.splice(Math.floor(random()*4),0,take([...safePhrases.ar]));
  return picks;
}
export const scoreLow = "NE CHANTE PLUS";
export const scoreHigh = "QUEEN • ZIZ IS THE VOICE";
