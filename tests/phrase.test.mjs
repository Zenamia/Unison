import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEngine,newRoom} from '../lib/room.mjs';
import {phraseIdeas,safePhrases} from '../public/live-data.mjs';

test("Each private draw offers 4 distinct, short, editable ideas including Arabic",()=>{
  const first=phraseIdeas(()=>0);
  const last=phraseIdeas(()=>.99999);
  assert.notDeepEqual(first,last);
  for(const options of [first,last]){
    assert.equal(options.length,4);
    assert.equal(new Set(options).size,4);
    assert.equal(options.filter(x=>safePhrases.fr.includes(x)).length,3);
    assert.equal(options.filter(x=>safePhrases.ar.includes(x)).length,1);
    assert.ok(options.every(x=>x.length<=72));
  }
});
test("Question 2 accepts 29 teams once, draws from submitted text and persists the winner",()=>{
  const room=newRoom();
  const engine=createEngine(room);
  engine.hostAction('open',{});
  const teams=Array.from({length:30},(_,i)=>engine.byToken(engine.join({name:'Equipe '+(i+1),members:2,avatar:i})));
  engine.hostAction('draw',{});
  engine.hostAction('next',{});
  engine.hostAction('closeQuestion',{});
  engine.hostAction('next',{});
  assert.equal(room.round.index,1);
  const voters=teams.filter(t=>t.id!==room.round.team);
  const vote=(team,value)=>engine.handleTeam('answer',team,{index:1,round:room.round.team,value});
  assert.throws(()=>vote(engine.teamBy(room.round.team),'auto'));
  assert.throws(()=>vote(voters[0],'http://example.test'));
  const answers=['Le croissant prend la parole','إنها ليلتنا'];
  voters.forEach((team,i)=>{
    vote(team,answers[i%2]);
    assert.throws(()=>vote(team,'duplicate'));
  });
  assert.equal(engine.stateFor(true,null).round.messages.length,29);
  assert.equal(engine.stateFor(false,voters[0]).round.messages.length,0);
  room.deadline=Date.now()-1;
  engine.tick();
  assert.equal(room.phase,'reveal');
  const chosen=room.round.winner;
  assert.ok(answers.includes(chosen));
  engine.hostAction('next',{});
  assert.equal(room.round.choices.phrase,chosen);
});
