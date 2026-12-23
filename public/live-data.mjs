import { avatarNames } from "./avatar-data.mjs";

export const minTeams=2;
export const maxTeams=30;
// The three drum rolls end on the same beat as the visual reveal.
export const suspenseMs={3:3500,2:4000,1:5200};

// The forecast guides the first draw. It is neither an enrolment limit
// nor a quorum. Only the tablets with a current connection count.
export function launchStatus(teams,expectedTeams){
  const connected=teams.filter(t=>t.online&&!t.released).length;
  const expected=expectedTeams??null;
  const missing=expected===null?0:Math.max(0,expected-connected);
  return {connected,expected,missing,confirm:missing>=2&&missing*4>=expected};
}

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
    "Qui a mis le lundi en boucle ?", "J’ai mis le couscous en copie", "Le fichier FINAL vient d’avoir des jumeaux",
    "Trois, deux, un… t’es en mute !", "Le café a demandé une pause", "Le badge est entré sans moi",
    "Qui a validé le cardio ?", "Le Wi-Fi danse mieux que moi", "On a réservé la salle pour le goûter",
    "Mon agenda veut voir du pays", "J’ai mis mes chaussons sur le cloud", "Ma chaise a fait le tour du monde",
    "Même le tableur demande un rappel", "On a perdu le mot de passe du frigo", "La photocopieuse a sorti un album",
    "On s’est réunis pour choisir la date", "Le croissant a pris le micro", "Un petit point avant le dessert ?",
    "Fallait juste changer la virgule", "Le thé a pris un taxi", "On est venus pour les petits fours",
    "On l’appelle comment, le dernier dernier fichier ?", "Un, deux, trois, où sont les briouates ?",
    "Mon réveil a posé un jour de congé", "C’est la dernière version, promis !"
  ],
  ar:[
    "شكون زاد التنين فالجروب؟", "واش نغنّي ولا نبارطاجي ليكران؟", "قلنا غير أتاي، لقينا راسنا فعرس!",
    "غير واحد التعديل صغير", "سمّيناه فاينال وولّد لينا جوج", "صيفطت الكسكس فالمايل، نسيت المرق!",
    "شكون عطى الميكرو للبرّاد؟", "حتى القهوة بغات بريك", "واش سالينا ولا غير بدينا؟",
    "واحد جوج ثلاثة، فين مشات البسطيلة؟", "الويفي بدا كيشطح", "طبعنا ورقة خرج لينا كتاب",
    "حتى المنبّه خدا الكونجي", "بغينا الطاكسي جا الطبال", "الكرسي دار دورة فالعالم"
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
export const scoreLow = "On retourne en studio ?";
export const scoreHigh = "QUEEN • ZIZ IS THE VOICE";
