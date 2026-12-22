import test from "node:test";
import assert from "node:assert/strict";
import {createEngine, newRoom} from "../lib/room.mjs";

function lobby() {
  const engine = createEngine(newRoom());
  engine.hostAction("open", {});
  for (const name of ["Atlas", "Orion"]) engine.join({name, members:2, avatar:1});
  return engine;
}

test("Three 30-second questions, with a manual advance after each reveal", t => {
  let clock = Date.now();
  t.mock.method(Date, "now", () => clock);
  const engine = lobby();
  const {room} = engine;
  engine.hostAction("draw", {});
  const round = room.round.team;
  const voter = room.teams.find(team => team.id !== round);
  const answers = {style:"chaabi", phrase:"Les claviers prennent le thé", language:"ar"};
  engine.hostAction("next", {});
  for (const [index, [key, value]] of Object.entries(answers).entries()) {
    assert.equal(room.deadline, clock + 30000);
    assert.equal(engine.stateFor(true).round.key, key);
    clock += 29999;
    engine.tick();
    assert.equal(room.phase, "question");
    engine.handleTeam("answer", voter, {round, index, value});
    clock++;
    engine.tick();
    assert.equal(room.phase, "reveal");
    assert.equal(room.round.winner, value);
    clock += 5000;
    engine.tick();
    assert.equal(room.phase, "reveal");
    engine.hostAction("next", {});
  }
  assert.equal(room.phase, "between");
  assert.equal(room.round, null);
  assert.deepEqual(engine.teamBy(round).choices, answers);
  engine.hostAction("auto", {});
  assert.equal(room.phase, "studio");
  assert.deepEqual(Object.keys(voter.choices).sort(), ["language","phrase","style"]);
});

test("The stored 15-second default is upgraded once without losing studio work", () => {
  const engine = lobby();
  engine.hostAction("auto", {});
  const {room} = engine;
  room.version = 1;
  room.settings = {participants:80, seconds:15};
  const team = room.teams[0];
  team.choices.singer = "cat";
  team.draft = {title:"Le réveil", chorus:["Debout"]};
  team.tracks = [{index:0, duration:61}];
  const expected = structuredClone(room);
  expected.version = 2;
  expected.rev++;
  expected.settings.seconds = 30;
  delete expected.teams[0].choices.singer;
  const upgraded = createEngine(room);
  assert.deepEqual(upgraded.room, expected);
  const reset = createEngine(structuredClone(room));
  reset.hostAction("reset", {confirm:true, roomId:room.id});
  assert.equal(reset.room.settings.seconds, 30);
  upgraded.hostAction("settings", {participants:80, seconds:15}, "control");
  assert.equal(createEngine(upgraded.room).room.settings.seconds, 15);
});

test("A saved fourth question ends with just the three completed answers", () => {
  const {room} = lobby();
  room.version = 1;
  room.settings.seconds = 45;
  room.phase = "question";
  room.deadline = Date.now() + 45000;
  const choices = {style:"pop", phrase:"Le café déborde", language:"fr"};
  room.round = {team:room.teams[0].id, index:3, choices:{...choices}, singers:[], answers:{}};
  const upgraded = createEngine(room);
  assert.equal(upgraded.room.phase, "between");
  assert.equal(upgraded.room.deadline, null);
  assert.equal(upgraded.room.round, null);
  assert.equal(upgraded.room.settings.seconds, 45);
  assert.deepEqual(upgraded.room.teams[0].choices, choices);
});
