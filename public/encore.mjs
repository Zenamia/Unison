// Stateless HTML for each scene. A poll updates counts without replaying its entrance.
const escapeHTML=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[ch]);
const safe=escapeHTML;
const pose=(i,extra="")=>'<img src="/art/dj-'+i+'.png" class="guest-dj '+extra+'" alt="" width="627" height="627">';
export const prompts=["Votre plus grande fierté ?","Votre anecdote la plus drôle ?","Votre détail légendaire ?"];
const hints=["Le lancement réussi après trois nuits de travail…","Le client a choisi la première version…","Quatorze fichiers appelés FINAL !"];
const reactions=[
  ["fire","La punchline"],["laugh","Fou rire"],["love","La pochette"],
  ["dance","Ça groove"],["clap","Le duo"]
];
const speech={
  chaabi:[5,"شكون جاب البندير؟","وجدوا يديكم للتصفيق!"],
  opera:[6,"Je pleure déjà.","Un mouchoir pour le premier rang !"],
  rock:[7,"On branche les guitares !","Le dernier rang, on vous entend !"],
  disco:[3,"La boule à facettes approuve.","Sortez les paillettes !"],
  pop:[7,"J’ai retrouvé ma cassette !","Les années 80 ont rappelé !"],
  rap:[7,"Ce flow mérite un rappel.","Le micro est à vous !"],
  phrase:[1,"Je veux entendre ça en chanson !","C’est qui, le poète ?","Même moi, je ne l’avais pas vue venir."],
  ar:[5,"يلا، نسمعو هاد الأغنية!","دابا غادي تبدا الحفلة!"],
  fr:[0,"Je tends l’oreille !","Je vous écoute !"]
};
export function djLine(round){
  const [art,...lines]=speech[round.key==="phrase"?"phrase":round.winner]??speech.fr;
  const seed=[...String(round.team)+String(round.winner)].reduce((a,c)=>a+c.charCodeAt(0),0);
  return '<div class="dj-aside">'+pose(art)+'<span dir="auto">'+safe(lines[seed%lines.length])+'</span></div>';
}
export function launchScreen(button){
  return '<section class="gig-intro"><div class="gig-star">'+pose(7)+'</div><div class="gig-pitch"><p class="gig-kicker">La Fabrique à tubes</p><h1>À vous de<br><em>jouer !</em></h1><div class="gig-invite"><img src="/live-qr.png" alt="QR code pour rejoindre le jeu" width="180" height="180"><div>Scannez pour jouer<small>'+safe(location.host)+'/jouer</small><span id="pad-count"></span></div></div>'+button("Commencer","startSound")+'</div></section>';
}
export function standby(){
  return `<section class="standby sound-stage tap" aria-labelledby="standby-title">
    <div class="gig-star">${pose(7)}</div>
    <div class="gig-pitch">
      <p class="gig-kicker"><span aria-hidden="true" class="standby-meter"><i></i><i></i><i></i><i></i><i></i></span>En coulisses</p>
      <div class="dj-speech">
        <h1 id="standby-title">Je chauffe<br><em>les platines !</em></h1>
        <p>Gardez cette page ouverte. Le jeu démarre au signal de l’animateur.</p>
      </div>
    </div>
  </section>`;
}
export function soundShow(host,button){
  return '<section class="sound-stage '+(host?"loud":"tap")+'"><div class="gig-star">'+pose(0)+'</div><div class="gig-pitch"><p class="gig-kicker">Sound Check</p><div class="dj-speech"><h1>Casablanca,<br>est-ce que vous êtes <span class="call-out">prêts à <em>faire du bruit ?</em></span></h1></div>'+
    (host?'<div class="power-track" role="progressbar" aria-label="Énergie de la salle" aria-valuemin="0" aria-valuemax="100"><i></i></div><p id="energy" role="status"></p>'+button("Ouvrir les inscriptions","open"):
    '<button type="button" data-action="beat" class="beat-pad">Faites du bruit !</button><p id="hits" role="status">Tapez quatre fois en rythme</p>')+'</div></section>';
}
export function mission(me,round,timer){
  const i=round.index;
  return '<section class="mission"><header>'+pose([7,1,0][i])+'<div><p class="gig-kicker">En studio · '+(i+1)+' / 3</p><h1>'+prompts[i]+'</h1></div>'+timer+'</header><div class="mission-page"><label for="story">Votre histoire en une phrase</label><textarea id="story" data-part="'+i+'" rows="3" maxlength="240" dir="auto" placeholder="'+safe(hints[i])+'">'+safe(me.story?.[i])+'</textarea><small role="status" id="story-status">Vous pourrez compléter en studio.</small><p class="mission-foot">Pendant ce temps, la salle choisit '+["votre style musical","votre phrase imposée","votre langue"][i]+'.</p></div></section>';
}
export function livePad(state,me,target){
  if(target.id===me.id)return '<section class="audience-pad">'+pose(3)+'<p class="gig-kicker">C’est à vous !</p><h1 dir="auto">'+safe(target.title)+'</h1><p>Profitez de votre minute sur scène.</p></section>';
  return '<section class="audience-pad">'+pose(7)+'<p class="gig-kicker">En direct · '+safe(target.name)+'</p><h1 dir="auto">'+safe(target.title||"En concert")+'</h1><p>Faites vibrer la scène !</p><div class="reaction-deck">'+reactions.map(([key,label])=>'<button class="reaction-key" type="button" data-action="react" data-value="'+key+'" aria-pressed="'+Boolean(state.myReactions?.includes(key))+'"><span aria-hidden="true"></span>'+label+'</button>').join("")+'</div><small>Une réaction de chaque type par équipe. La note vient après l’écoute.</small></section>';
}
export function scoreMood(score){
  const [i,line]=score<=2?[4,"On retourne en studio ?"]:score<=4?[0,"Il y a une idée !"]:score<=6?[5,"Ça passe à la radio !"]:score<=8?[7,"Direction le festival !"]:score===9?[3,"On veut un rappel !"]:[3,"ZIZ IS THE VOICE !"];
  return pose(i)+'<span>'+line+'</span>';
}
export function ceremony(state,host,button){
  const {award,index,total,next}=state.ceremony;
  const controls=host?'<div class="awards-keys">'+button(next?"Révéler · "+next:"Voir le classement","revealPrize",{value:index})+button("Retour à la playlist","reopenShow",{kind:"secondary"})+'</div>':"";
  if(!award)return '<section class="award-scene gala-start">'+pose(2)+'<div><p class="gig-kicker">La cérémonie</p><h1>Unisson<br><em>Music Awards</em></h1><p>Et le prix revient à…</p>'+controls+'</div></section>';
  const team=state.teams.find(t=>t.id===award.ids[0]);
  const names=award.ids.map((id,i)=>{
    const row=state.teams.find(t=>t.id===id);
    return safe(row?.name)+(award.key==="clap"?" × "+safe(award.credits[i]):"");
  });
  const many=names.length>1;
  return '<section class="award-scene prize-show '+(many?"shared-prize":"")+'"><div class="gold-rain" aria-hidden="true">'+('<i></i>'.repeat(28))+'</div>'+
    (host&&!many?'<figure class="award-poster" data-prize="'+safe(team?.id)+'"></figure>':pose(award.place===1?3:7))+
    '<div class="prize-info"><p class="gig-kicker">Unisson Music Awards · '+(index+1)+' / '+total+'</p><h2>'+safe(award.label)+'</h2>'+
    '<h1 dir="auto" class="prize-name">'+names.join(" <b>·</b> ")+'</h1>'+
    (many?'<p>Ex æquo</p>':'<p dir="auto">'+safe(award.key==="fire"?award.credits[0]:team?.title)+'</p>')+
    '<strong class="gold-score">'+(award.place?Number(award.average).toLocaleString("fr-FR")+" / 10":award.points+" réaction"+(award.points===1?"":"s"))+'</strong>'+controls+'</div></section>';
}
