// The show shares the room's optimistic transaction. A device identifier
// during warm-up is random, local to a room and removed when signup begins.
export function soundCheck(room) {
  const pads=Object.values(room.pads??{});
  const hits=pads.reduce((a,b)=>a+b,0);
  return {devices:pads.length,active:pads.filter(Boolean).length,
    percent:Math.min(100,Math.round(100*hits/(room.goal||4)))};
}

export const reactionKeys=["fire","laugh","love","dance","clap"];
export function applause(room,id){
  const voters=Object.values(room.audience?.[id]??{});
  return Object.fromEntries(reactionKeys.map(key=>[key,voters.filter(v=>v.includes(key)).length]));
}

// Every eligible table counts once per distinction. A tap never changes
// the song score. Freeze the award sequence when the host opens the show.
export function trophies(room,results){
  const rated=results.filter(row=>row.count>0);
  const byId=id=>room.teams.find(team=>team.id===id&&!team.released);
  const serial=[];
  const prizes=[
    ["laugh","Fou rire de l’année"],["dance","Rois du dancefloor"],
    ["love","Pochette de l’année"],["fire","Punchline de l’année"],["clap","Meilleur featuring"]
  ];
  for(const [key,label] of prizes){
    const rows=rated.filter(row=>key!=="clap"||byId(byId(row.id)?.lyricPartner));
    const points=row=>applause(room,row.id)[key];
    const best=Math.max(0,...rows.map(points));
    if(!best)continue;
    const winners=rows.filter(row=>points(row)===best);
    serial.push({label,key,points:best,ids:winners.map(r=>r.id),
      credits:winners.map(r=>key==="clap"?byId(byId(r.id)?.lyricPartner)?.name:key==="fire"?byId(r.id)?.choices?.phrase:"")});
  }
  // Dense ranks: equal scores share a place, including the first one.
  const scores=[...new Set(rated.map(r=>r.average))].slice(0,3);
  for(let i=scores.length-1;i>=0;i--){
    const winners=rated.filter(r=>r.average===scores[i]);
    serial.push({label:["Tube de l’année","Deuxième place","Troisième place"][i],
      place:i+1,average:scores[i],ids:winners.map(row=>row.id)});
  }
  return serial;
}
