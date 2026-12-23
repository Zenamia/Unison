import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createEngine,newRoom,InputError} from '../lib/room.mjs';
import {launchStatus,questions} from '../public/live-data.mjs';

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

function lobby(count,expectedTeams=null) {
  const online=new Map();
  const engine=createEngine(newRoom(),{online});
  engine.hostAction("settings",{expectedTeams,seconds:24},"control");
  engine.hostAction("open",{});
  for(let i=0;i<count;i++)engine.join({name:"Groupe "+i,members:3,avatar:i});
  return {engine,online,teams:engine.room.teams};
}

function finish(engine) {
  engine.hostAction("next",{});
  for(const _ of questions){
    engine.hostAction("closeQuestion",{});
    engine.hostAction("next",{});
  }
}

test("The forecast is optional and remains a soft target after settings saves and reset",()=>{
  const room=newRoom();
  room.settings={participants:2,seconds:20};
  const engine=createEngine(room);
  assert.deepEqual(engine.stateFor(true).settings,{expectedTeams:null,seconds:20});
  engine.hostAction("open",{});
  const join=name=>engine.byToken(engine.join({name,members:80,avatar:2}));
  const first=join("Atlas");
  engine.hostAction("settings",{expectedTeams:2,seconds:15},"control");
  join("Bravo");
  join("Casa");
  engine.hostAction("release",{team:first.id,confirm:true});
  engine.hostAction("returnTeam",{team:first.id});
  assert.equal(engine.stateFor(true).participants,240);
  for(const invalid of [0,1,2.5,31,"3",false]){
    assert.throws(()=>engine.hostAction("settings",{expectedTeams:invalid,seconds:30},"control"),InputError);
  }
  assert.throws(()=>engine.join({name:"Trop",avatar:1,members:81}),InputError);
  engine.hostAction("reset",{roomId:room.id,confirm:true});
  assert.deepEqual(engine.room.settings,{expectedTeams:2,seconds:15});
  engine.hostAction("settings",{expectedTeams:30,seconds:90},"control");
  assert.deepEqual(engine.stateFor(true).settings,{expectedTeams:30,seconds:90});
  engine.hostAction("settings",{expectedTeams:null,seconds:5},"control");
  assert.deepEqual(engine.stateFor(true).settings,{expectedTeams:null,seconds:5});
});

test("The first draw launches directly when no target, over target or only slightly under",()=>{
  for(const [count,expected] of [[2,null],[3,2],[2,3],[8,10],[23,30]]){
    const {engine,teams}=lobby(count,expected);
    engine.handleTeam("ready",teams[0],{ready:false});
    const state=engine.stateFor(true);
    assert.deepEqual(launchStatus(state.teams,state.settings.expectedTeams),{
      connected:count,expected,missing:Math.max(0,(expected??0)-count),confirm:false,
    });
    engine.hostAction("draw",{});
    assert.equal(engine.room.phase,"spotlight");
    assert.equal(engine.stateFor(true).round.pool.length,count);
  }
});

test("A gap of at least two and 25% requires one up-to-date confirmation at the start",()=>{
  for(const action of ["draw","auto"]){
    for(const [connected,expectedTeams] of [[3,10],[6,8],[22,30]]){
      const {engine}=lobby(connected,expectedTeams);
      assert.equal(launchStatus(engine.stateFor(true).teams,expectedTeams).confirm,true);
      const yes={confirm:true,connected,expectedTeams};
      for(const payload of [{},{confirm:true},{...yes,connected:connected+1},{...yes,expectedTeams:expectedTeams-1}]){
        assert.throws(()=>engine.hostAction(action,payload),/Confirme/);
        assert.equal(engine.room.phase,"lobby");
        assert.equal(engine.room.round,null);
      }
      engine.hostAction(action,yes);
      if(action==="draw"){
        finish(engine);
        engine.hostAction("draw",{});
        assert.equal(engine.stateFor(true).round.pool.length,connected-1);
      }else assert.equal(engine.room.phase,"studio");
    }
  }
});

test("Only connected, unreleased teams count. The drawn wheel stays frozen until the next turn",()=>{
  const {engine,teams,online}=lobby(4,10);
  const [a,b,c,d]=teams.map(t=>t.id);
  online.set(c,Date.now()-14000);
  engine.hostAction("release",{team:d,confirm:true});
  const yes={confirm:true,connected:2,expectedTeams:10};
  assert.equal(launchStatus(engine.stateFor(true).teams,10).connected,2);
  online.delete(b);
  for(const action of ["auto","draw"])assert.throws(()=>engine.hostAction(action,yes),/deux équipes connectées/);
  online.set(b,Date.now());
  engine.hostAction("draw",yes);
  const chosen=engine.room.round.team;
  assert.ok([a,b].includes(chosen));
  online.set(c,Date.now());
  online.delete(a);
  assert.deepEqual(engine.stateFor(true).round.pool,[a,b]);
  assert.deepEqual(engine.stateFor(false,teams[2]).round.pool,[a,b]);
  finish(engine);
  online.delete(b);
  assert.throws(()=>engine.hostAction("draw",{}),/deux équipes connectées/);
  online.set(chosen,Date.now());
  engine.hostAction("draw",{});
  assert.deepEqual(engine.stateFor(true).round.pool,[c]);
  finish(engine);
  assert.equal(engine.room.phase,"between");
  assert.throws(()=>engine.hostAction("draw",{}),/reconnexion/);
  engine.hostAction("auto",{});
  assert.equal(engine.room.phase,"studio");
  assert.ok(teams.slice(0,3).every(t=>t.choices&&!t.released));
  assert.equal(teams[3].choices,undefined);
});
