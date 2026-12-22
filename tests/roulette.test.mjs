import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEngine,newRoom} from '../lib/room.mjs';

test("The draw requires two teams and accepts at most 30 active teams",()=>{
  const engine=createEngine(newRoom());
  engine.hostAction("open",{});
  const join=i=>engine.join({name:"Groupe "+i,members:1,avatar:i%30});
  const first=engine.byToken(join(0));
  assert.throws(()=>engine.hostAction("draw",{}),/deux équipes/);
  for(let i=1;i<30;i++)join(i);
  assert.throws(()=>join(30),/30 places/);
  engine.hostAction("release",{confirm:true,team:first.id});
  join(30);
  assert.throws(()=>engine.hostAction("returnTeam",{team:first.id}),/complète/);
  engine.hostAction("draw",{});
  assert.notEqual(engine.room.round.team,first.id);
});
