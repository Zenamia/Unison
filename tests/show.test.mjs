import test from "node:test";
import assert from "node:assert/strict";
import {createEngine,InputError,newRoom} from "../lib/room.mjs";
import {suspenseMs} from "../public/live-data.mjs";
import {applause,reactionKeys,soundCheck,trophies} from "../lib/show.mjs";

function lobby(count){
  const game=createEngine(newRoom(),{writing:true});
  game.hostAction("open",{});
  for(let i=0;i<count;i++)game.join({name:"Groupe "+(i+1),avatar:i,members:2});
  return game;
}

function concert(count){
  const game=lobby(count);
  game.hostAction("auto",{});
  for(const [i,team] of game.room.teams.entries()){
    team.tracks=[{duration:62,size:12345}];
    team.draft={title:"Titre "+i,verse:["Un matin","Dans le train"],chorus:[team.choices.phrase]};
    team.work="done";
  }
  game.hostAction("show",{});
  return game;
}

test("Sound check counts each device's progress once, keeps identifiers private, then forgets them",()=>{
  const g=createEngine(newRoom());
  const pads=Array.from({length:30},()=>crypto.randomUUID());
  const room=g.room.id;
  const touch=(pad,hits)=>g.handleTeam("soundcheck",null,{room,pad,hits});
  for(const pad of pads)touch(pad,0);
  assert.deepEqual(soundCheck(g.room),{devices:30,active:0,percent:0});
  assert.throws(()=>touch(pads[0],1),InputError);
  assert.throws(()=>touch("wrong",0),InputError);
  assert.throws(()=>g.hostAction("startSound",{},"control"),InputError);
  g.hostAction("startSound",{});
  assert.throws(()=>g.join({name:"Trop tôt",members:1,avatar:0}),InputError);
  for(const hits of [1,2,3,4]){
    for(const pad of pads)touch(pad,hits);
    const rev=g.room.rev;
    touch(pads[0],hits);
    touch(pads[0],hits-1);
    assert.equal(g.room.rev,rev);
    const tablet=g.stateFor(false);
    assert.deepEqual(tablet.check,{devices:30,active:30,percent:25*hits});
    assert.deepEqual(tablet.check,g.stateFor(true).check);
    assert.equal(JSON.stringify(tablet).includes(pads[0]),false);
  }
  assert.throws(()=>touch(pads[0],5),InputError);
  touch(crypto.randomUUID(),4);
  assert.equal(soundCheck(g.room).percent,100);
  g.hostAction("open",{});
  assert.equal(g.room.pads,undefined);
  assert.equal(g.room.goal,undefined);
  assert.equal(g.stateFor(false).check,undefined);
  assert.throws(()=>touch(pads[1],1),InputError);
  g.hostAction("reset",{roomId:room,confirm:true});
  assert.throws(()=>touch(pads[1],0),InputError);
});

test("Private missions supply the initial studio brief without replacing a later edit",()=>{
  const g=lobby(3);
  g.hostAction("draw",{});
  const lead=g.teamBy(g.room.round.team);
  const [author,other]=g.room.teams.filter(t=>t!==lead);
  const lines=["Une fusée au sixième étage","نسينا المفاتيح","Dix-sept boîtes à musique"];
  const mission=(member,values)=>g.handleTeam("mission",member,{team:member.id,lines:values});
  assert.throws(()=>mission(author,lines),InputError);
  assert.throws(()=>mission(lead,["Un seul champ"]),InputError);
  assert.throws(()=>mission(lead,["X".repeat(241),"",""]),InputError);
  assert.throws(()=>g.handleTeam("mission",lead,{team:author.id,lines}),InputError);
  const inputs=["rock","Quelle belle journée !","fr"];
  for(const [index,value] of inputs.entries()){
    g.hostAction("next",{});
    mission(lead,lines.map((line,i)=>i<=index?line:""));
    assert.equal(g.stateFor(false,lead).me.story[index],lines[index]);
    for(const view of [g.stateFor(false,author),g.stateFor(false,other),g.stateFor(true),g.stateFor(false)]){
      assert.ok(!JSON.stringify(view).includes(lines[index]));
    }
    g.handleTeam("answer",author,{round:lead.id,index,value});
    g.hostAction("closeQuestion",{});
  }
  g.hostAction("next",{});
  g.hostAction("auto",{});
  assert.equal(lead.lyricPartner,author.id);
  const resumed=createEngine(structuredClone(g.room),{writing:true});
  const team=resumed.teamBy(lead.id);
  assert.deepEqual(resumed.stateFor(false,team).me.brief,{text:lines.join("\n"),mode:"keywords"});
  assert.equal(resumed.stateFor(false,resumed.teamBy(other.id)).me.brief,undefined);
  const edited="Une fusée en carton, prête à partir";
  resumed.handleTeam("write",team,{text:edited,mode:"keywords",fusion:"rap"});
  assert.equal(resumed.stateFor(false,team).me.brief.text,edited);
  assert.throws(()=>resumed.handleTeam("mission",team,{team:team.id,lines:["","",""]}),InputError);
  assert.ok(!JSON.stringify(resumed.stateFor(true)).includes(edited));
});

test("Each reaction counts once per rival and song, independently of playback retries and votes",()=>{
  const g=concert(3),[act,a,b]=g.room.teams;
  const react=(voter,value,performanceId=g.room.performanceId,target=g.room.target)=>
    g.handleTeam("react",voter,{target,performanceId,value});
  assert.throws(()=>react(a,"fire"),InputError);
  g.hostAction("play",{team:act.id});
  const first=g.room.performanceId;
  assert.throws(()=>react(act,"fire"),InputError);
  assert.throws(()=>react(a,"bad"),InputError);
  assert.throws(()=>react(a,"dance",first,b.id),InputError);
  for(const key of reactionKeys){
    react(a,key);
    const rev=g.room.rev;
    react(a,key);
    assert.equal(g.room.rev,rev);
  }
  react(b,"laugh");
  assert.deepEqual(applause(g.room,act.id),{fire:1,laugh:2,love:1,dance:1,clap:1});
  assert.deepEqual(g.stateFor(true).reactions,applause(g.room,act.id));
  assert.deepEqual(g.stateFor(false,b).myReactions,["laugh"]);
  assert.equal(g.stateFor(false,b).reactions,undefined);
  assert.deepEqual(g.room.scores,{});
  g.hostAction("play",{team:act.id});
  assert.notEqual(g.room.performanceId,first);
  assert.throws(()=>react(b,"fire",first),InputError);
  react(b,"laugh");
  assert.equal(applause(g.room,act.id).laugh,2);
  g.hostAction("vote",{});
  assert.throws(()=>react(b,"fire"),InputError);
  assert.throws(()=>g.handleTeam("rate",act,{target:act.id,value:8}),InputError);
  g.handleTeam("rate",a,{target:act.id,value:0});
  g.handleTeam("rate",b,{target:act.id,value:10});
  g.hostAction("closeVote",{});
  assert.equal(g.stateFor(true).ranking[0].average,5);
  assert.equal(g.stateFor(false,b).ranking,undefined);
});

test("Special awards require rated entries, credit the phrase author and withhold future winners until reveal",()=>{
  const g=concert(6),[a,b,c,d,e,f]=g.room.teams;
  a.lyricPartner=b.id;
  a.choices.phrase="Notre double espresso";
  const points=[10,10,8,6,0];
  for(const [index,act] of g.room.teams.entries()){
    g.hostAction("play",{team:act.id});
    if(act===a||act===f){
      for(const key of reactionKeys){
        g.handleTeam("react",c,{target:act.id,performanceId:g.room.performanceId,value:key});
      }
    }
    if(act===f)continue; // Unrated song cannot win a prize even with reactions.
    g.hostAction("vote",{});
    const juror=act===e?a:e;
    g.handleTeam("rate",juror,{target:act.id,value:points[index]});
    g.hostAction("closeVote",{});
  }
  const expected=trophies(g.room,g.stateFor(true).ranking);
  assert.deepEqual(expected.filter(item=>item.key).map(item=>item.key).sort(),[...reactionKeys].sort());
  assert.deepEqual(expected.find(item=>item.key==="fire").credits,[a.choices.phrase]);
  assert.deepEqual(expected.find(item=>item.key==="clap").credits,[b.name]);
  assert.ok(expected.every(item=>!item.ids.includes(f.id)));
  assert.deepEqual(expected.filter(item=>item.place).map(({place,ids})=>[place,ids]),
    [[3,[d.id]],[2,[c.id]],[1,[a.id,b.id]]]);
  g.hostAction("awards",{});
  const opening=g.stateFor(false,e);
  assert.equal(opening.phase,"awards");
  assert.equal(opening.target,null);
  assert.equal(opening.ceremony.award,undefined);
  assert.equal(opening.ceremony.next,undefined);
  assert.equal(opening.ranking,undefined);
  assert.equal(opening.awards,undefined);
  assert.equal(g.stateFor(false).ceremony,undefined);
  assert.throws(()=>g.hostAction("revealPrize",{index:0}),InputError);
  const podium=expected.filter(a=>a.place);
  assert.deepEqual(g.room.awards.map(a=>a.place),[3,2,1]);
  assert.equal(opening.distinctions,undefined);
  for(const [index,award] of podium.entries()){
    g.hostAction("revealPrize",{index:index-1});
    assert.throws(()=>g.hostAction("revealPrize",{index:index-1}),InputError);
    const {revealAt}=g.room;
    const held=g.stateFor(false,e);
    assert.equal(held.ceremony.place,award.place);
    assert.equal(held.ceremony.award,undefined);
    assert.equal(held.target,null);
    assert.equal(held.ceremony.revealAt,revealAt);
    assert.ok(revealAt>held.time&&revealAt<=held.time+suspenseMs[award.place]);
    assert.throws(()=>g.hostAction("revealPrize",{index}),/en cours/);
    g.room.revealAt=Date.now()-1;
    const tablet=g.stateFor(false,e);
    assert.equal(tablet.phase,"awards");
    assert.equal(tablet.target,award.ids[0]);
    assert.deepEqual(tablet.ceremony,{index,total:podium.length,place:award.place,award,revealAt:g.room.revealAt});
    assert.equal(tablet.ranking,undefined);
    assert.equal(tablet.scores,undefined);
  }
  g.hostAction("revealPrize",{index:podium.length-1});
  const results=g.stateFor(false,e);
  assert.equal(results.phase,"ranking");
  assert.deepEqual(results.distinctions,expected.filter(item=>item.key));
  assert.equal(results.ranking.find(row=>row.id===a.id).average,10);
  assert.equal(results.ranking.find(row=>row.id===e.id).average,0);
  assert.equal(results.ranking.find(row=>row.id===f.id).average,null);
});

test("No phantom trophies when voting has not begun",()=>{
  const g=concert(2);
  g.hostAction("awards",{});
  assert.equal(g.room.phase,"ranking");
  assert.deepEqual(g.room.awards,[]);
});

test("Tied reactions award all eligible teams and skip a featuring without an active lyric partner",()=>{
  const g=concert(3),[a,b,c]=g.room.teams;
  a.lyricPartner=c.id;
  for(const act of [a,b]){
    g.hostAction("play",{team:act.id});
    const juror=act===a?b:a;
    for(const value of ["laugh","clap"]){
      g.handleTeam("react",juror,{target:act.id,performanceId:g.room.performanceId,value});
    }
    g.hostAction("vote",{});
    g.handleTeam("rate",juror,{target:act.id,value:8});
    g.hostAction("closeVote",{});
  }
  g.hostAction("release",{team:c.id,confirm:true});
  g.hostAction("awards",{});
  assert.equal(g.room.awards.length,1);
  assert.deepEqual(g.room.awards[0].ids,[a.id,b.id]);
  assert.equal(g.room.distinctions[0].key,"laugh");
  assert.equal(g.room.awards[0].place,1);
  assert.deepEqual(g.room.distinctions[0].ids,[a.id,b.id]);
  b.tracks[0].cues=[{text:"Le refrain de B",start:10,end:15}];
  g.hostAction("revealPrize",{index:-1});
  g.room.revealAt=Date.now()-1;
  const host=g.stateFor(true);
  assert.deepEqual(host.ceremony.performances[b.id].cues,b.tracks[0].cues);
  assert.equal(host.target,a.id);
  assert.equal(g.stateFor(false,a).ceremony.performances,undefined);
});

test("Returning to the launch sequence preserves registrations and rejects stale taps",()=>{
  const g=lobby(2), ids=g.room.teams.map(t=>t.token);
  const oldPad={pad:crypto.randomUUID(),room:g.room.id,hits:1};
  g.hostAction("welcome",{});
  const next=g.stateFor(false);
  assert.equal(next.phase,"closed");
  g.hostAction("startSound",{});
  assert.throws(()=>g.handleTeam("soundcheck",null,oldPad),InputError);
  g.handleTeam("soundcheck",null,{...oldPad,warmup:next.warmup});
  g.hostAction("open",{});
  assert.deepEqual(g.room.teams.map(t=>t.token),ids);
});

test("Large event snapshots fit the private store, without dropping scores or lyrics",async t=>{
  const {createDataStore}=await import("../lib/supabase.mjs");
  let stored;
  t.mock.method(globalThis,"fetch",async (uri,options)=>{
    const body=JSON.parse(options.body);
    if(body.op===1){
      assert.ok(JSON.stringify(body.payload).length<300000);
      stored=body.payload;return Response.json({revision:11});
    }
    return Response.json({room:{payload:stored,revision:11}});
  });
  const data=createDataStore("https://fixture.supabase.co","fixture");
  const {room}=concert(30);
  for(const song of room.teams){
    song.story=["Une belle histoire".repeat(10),"قهوة".repeat(45),"Café".repeat(45)];
    song.tracks[0].cues=Array.from({length:35},(_,i)=>({text:"Café à Casablanca الليلة نغني".repeat(6),start:i,end:i+1}));
    room.scores[song.id]={};
    (room.audience??={})[song.id]={};
    for(const table of room.teams.filter(t=>t!==song)){
      room.scores[song.id][table.id]=10;
      room.audience[song.id][table.id]=reactionKeys;
    }
  }
  const serialized=JSON.stringify(room);
  assert.ok(serialized.length>300000);
  await data.writeRoom(10,room);
  assert.equal(JSON.stringify((await data.readRoom()).payload),serialized);
});
