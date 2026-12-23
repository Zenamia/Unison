// Offline safety net when neither writer can return a usable draft. Pick a
// miniature scene from the team's own details, then fit it around their lines.
import {sourceLyrics} from "./lyrics.mjs";

const french=[
  {
    match:/badge|porte|clé|clef|serrure|portillon|ascenseur/iu,
    title:"Le passager clandestin",
    first:["On vide les poches devant la porte","Un vieux ticket, trois grains de riz","Le gardien consulte sa montre","Même la serrure en rit"],
    last:["Un petit bip monte du panier","On soulève le coin de la serviette","Mon badge était parti déjeuner","Bien au chaud dans la galette"],
    chorus:["Ouvre, ouvre, il fait froid dehors","La poignée nous réclame un passeport"],
  },{
    match:/fichier|version|mail|copie|corrig|valid|final|dossier|tableur|virgule|modif|rapport/iu,
    title:"Le dernier des derniers",
    first:["Un clic, la souris se sauve","Un autre, le bureau se dédouble","Un dossier pousse dans le couloir","Ses petits courent partout le soir"],
    last:["On ferme les yeux, on compte à trois","On ouvre le dossier du mois","Au fond, bien rangé dans son casier","Le tout premier, encore en papier"],
    chorus:["Qui va garder tous ces petits ?","Le dernier vient d’avoir des jumeaux"],
  },{
    match:/café|couscous|thé(?!\p{L})|dessert|gâteau|goûter|briouate|déjeuner|frigo|croissant|cuisine|pâtiss/iu,
    title:"La cavale du goûter",
    first:["À quatre heures pile dans la cuisine","Une petite cuillère tape au carreau","Deux sucres filent en limousine","Le lait les suit à vélo"],
    last:["On suit les miettes sur le trottoir","Un serveur nous fait signe au loin","Sur la terrasse, quel drôle de soir","Le goûter commande un petit déjeuner"],
    chorus:["Qui a donné les clés au café ?","Il a pris la route sans payer"],
  },{
    match:/vestiaire|sport|match|but\b|terrain|équipe de foot|coach|maillot|ballon|tournoi/iu,
    title:"Les voisins font la ola",
    first:["Quelqu’un lace ses chaussures à l’envers","Le capitaine a perdu son sifflet","Un ballon traverse le vestiaire","Et le banc des remplaçants se lève"],
    last:["Un dernier tir passe par la fenêtre","Le gardien plonge, bras grands ouverts","Un voisin se penche pour le remettre","Le stade entier applaudit son revers"],
    chorus:["Tout le quartier fait la ola","Même les balcons lèvent les bras"],
  },{
    match:/date|agenda|lundi|heure|matin|réunion|réuni|rendez-vous|retard|planning|réveil|midi|semaine/iu,
    title:"Le jeudi en cavale",
    first:["On épingle lundi sur le mur","Mardi se défile sous la table","Mercredi part en voiture","Jeudi reste injoignable"],
    last:["On retrouve jeudi sur la corniche","En lunettes noires devant la mer","Il nous tend la moitié de son sandwich","Et nous réserve tout l’hiver"],
    chorus:["Qui a vu passer vendredi ?","Il prend le soleil avec samedi"],
  },{
    match:/./u,
    title:"Le rire aux quatre vents",
    first:["On gardait ce souvenir dans une boîte","Un éclat de rire a sauté dehors","Il a tourné deux fois à droite","Puis filé tout droit vers le port"],
    last:["Sur le quai une barque se balance","Le vent nous rapporte un écho","On reconnaît notre rire à distance","Il revient en capitaine de bateau"],
    chorus:["On l’entend du large au rivage","Un fou rire qui part en voyage"],
  },
];

const arabic=[
  {
    match:/قهوة|كسكس|أتاي|غدا|حلو|فطور|براد|café|couscous|thé(?!\p{L})|goûter/iu,
    title:"البراد مشى للبحر",
    first:["لقينا الكيسان حدا الباب كيتسناو","السكر فوق الطبلة ساكت حيران","النعناع كيسول فين غبر البراد","والملعقة كتشوف من ورا البيبان"],
    last:["تبعنا ريحة النعناع حتى للبحر","لقينا البراد جالس فوق الرمل","لابس نضاضر وكيدير لينا باليد","قال اليوم نوبتكم توجدو أتاي"],
    chorus:["صب ليا كاس وزيد لصحابي","حتى الموجة دقات على بابي"],
  },{
    match:/نهار|ساعة|موعد|وقت|سبت|تن[يِ]ن|اجتماع|صباح|réunion|date|matin|retard/iu,
    title:"فين مشى نهار الجمعة",
    first:["مع الصباح جمعنا الوراق فوق الطابلة","قلبنا على الجمعة وسط السيمانة","لقينا غير خميس كيتسنى فالزنقة","والسبت شاد الصف حدا الماكينة"],
    last:["لقينا الجمعة مقابلة البحر بوحدها","دايرة نضاضر والشمس فوق كتافها","قالت لينا خليو الساعة فحالها","اليوم نوبة الضحكة تدي بلاصتها"],
    chorus:["آش نديرو بدقيقة وحدة يا ناس","ضحكة من القلب ترد لينا النفس"],
  },{
    match:/./u,
    title:"ضحكة فوق الموج",
    first:["خبينا ضحكتنا فصندوق صغير فالدار","حلات الغطا وطلعات فوق السطوح","دازت من الزنقة فاقت الجيران","وشرات تذكرة باش تركب مع الريح"],
    last:["مشينا للمينا نسولو عليها البحارة","سمعنا صوتها جاي من بعيد","رجعات فوق الموج شادة الدفة","والحوت كيسقف ليها حتى هو فرحان"],
    chorus:["يا ضحكة فين مشيتي هاد المرة","ردي لينا خبار البحر والبر"],
  },
];

const count=line=>(line.match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu)??[]).length;
const clean=line=>line.replace(/[[\]{}]/gu,"").replace(/\s+/gu," ").trim();
const key=line=>line.toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");

export function rescueLyrics(engine,team,input,prefs){
  const ar=prefs.language?.id==="ar";
  const scenes=ar?arabic:french;
  const {phrase}=prefs;
  const text=input.text?.trim()||team.story?.filter(Boolean).join("\n")||"";
  const source=input.edited?.verse?.length?input.edited:sourceLyrics(text);
  const customChorus=input.edited?.chorus?.length?input.edited.chorus:source.chorus;
  const split=source.split??Math.ceil(source.verse.length/2);
  const details=[...source.verse,...customChorus,text,phrase].join(" ");
  const scene=scenes.find(s=>s.match.test(details))??scenes.at(-1);
  const title=clean(input.edited?.title??"").slice(0,75)||scene.title;
  const name=clean(team.name);
  const salute=ar?"وسمعنا الناس كيناديو "+name:"Tout le quartier appelle "+name;
  const seen=new Set([key(phrase)]);
  const first=[],last=[],chorus=[phrase];
  let total=2*count(phrase);
  function add(lines,raw,limit=114){
    const line=clean(raw);
    const cost=count(line)*(lines===chorus?2:1);
    if(!cost||line.length>130||seen.has(key(line))||total+cost>limit)return;
    seen.add(key(line));
    lines.push(line);
    total+=cost;
  }
  // Reserve space for both halves of the story, even if the author
  // submitted a long first verse or the entire brief on a single line.
  for(const line of customChorus.slice(0,2))add(chorus,line,48);
  for(const line of scene.chorus)if(chorus.length<3)add(chorus,line);
  const verses=[first,last];
  const sections=[source.verse.slice(0,split),source.verse.slice(split)];
  for(const [i,lines] of sections.entries()){
    for(const line of lines){
      const chunks=line.length<=130&&count(line)<=12?[line]:line.match(/(?:\S+\s*){1,9}/gu)??[];
      for(const chunk of chunks){
        if(verses[i].length===6)break;
        const remaining=Math.max(0,3-verses[i].length)+Math.max(0,4-verses[1-i].length);
        add(verses[i],chunk,114-remaining*8);
      }
    }
  }
  for(let i=0;i<4;i++){
    if(first.length<6)add(first,scene.first[i],114-Math.max(0,4-last.length)*8);
    if(last.length<6)add(last,scene.last[i],114-Math.max(0,4-first.length)*8);
  }
  const target=prefs.style?.id==="rap"?88:80;
  if(total<target&&last.length<6&&name)add(last,salute);
  if(total<target&&first.length<6)add(first,ar?"جرينا من زنقة لزنقة ونسينا الوقت":"On a couru jusqu’au bout de la rue");
  if(total<target)add(chorus,ar?"حتى اللي كان بعيد سمع الضحكة من دارو":"Tout le quartier le raconte encore aujourd’hui");
  if(total<target)add(chorus,ar?"كل واحد فينا عندو حكاية يرويها":"On en parlait encore à la tombée de la nuit");
  const draft=engine.normalizeDraft(team,title,[...first,...last],chorus,input.fusion,first.length);
  return {...draft,completed:true};
}
