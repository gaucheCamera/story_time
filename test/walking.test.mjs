import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseScene } from "../docs/scene.js";
import { createProgress, preloadScenes } from "../docs/reader.js";
import {
  JOURNEY_SCENES, addSteps, arrive, choicesFor, currentWalk, restoreJourney
} from "../docs/walking.js";

test("the fourth return can open the ending after the preview server stops", async () => {
  let online = true;
  const load = preloadScenes(JOURNEY_SCENES, async name => {
    if (!online) throw new Error("Server stopped");
    const source = await readFile(new URL(`../docs/scenes/${name}`, import.meta.url), "utf8");
    return parseScene(source);
  });
  online = false;
  const state = arrive({ collected: ["left.md", "right.md", "forward.md"] }, "back.md");
  const gift = await load(state.scene);
  const [back] = choicesFor(state, gift.choices);
  assert.equal(back.target, "ending.md");
  const ending = await load(back.target);
  assert.ok(ending.blocks.length > 0);
  assert.equal(ending.choices.length, 0);
});

test("an unavailable ending can be retried without restarting the walk", async () => {
  let online = false;
  const load = preloadScenes(["ending.md"], async name => {
    if (!online) throw new Error("Unavailable");
    return { id: name };
  });
  await assert.rejects(load("ending.md"), /Unavailable/);
  online = true;
  assert.equal((await load("ending.md")).id, "ending.md");
  online = false;
  assert.equal((await load("ending.md")).id, "ending.md");
});

test("step entries accumulate and stay complete after a reload", () => {
  const data = new Map();
  const storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
  const open = () => createProgress(() => storage, assert.fail);
  const start = restoreJourney("walk-right.md");
  const { target } = currentWalk(start);
  const almost = addSteps(start, String(target - 1));
  assert.equal(currentWalk(almost).remaining, 1);
  open().save(almost);
  assert.deepEqual(open().readJourney(), almost);
  const arrived = addSteps(open().readJourney(), "20");
  assert.equal(currentWalk(arrived).remaining, 0);
  assert.equal(addSteps(arrived, "1"), null);
  open().save(arrived);
  assert.deepEqual(open().readJourney(), arrived);
  assert.equal(addSteps(open().readJourney(), "1"), null);
});

test("an existing second walk keeps its first present and finishes at 15,000 steps", () => {
  const saved = '{"scene":"walk-left.md","collected":["forward.md"],"steps":9000}';
  const resumed = restoreJourney(saved);
  assert.deepEqual(resumed.collected, ["forward.md"]);
  assert.equal(currentWalk(resumed).remaining, 6000);
  const completed = addSteps(resumed, "6000");
  assert.equal(currentWalk(completed).remaining, 0);
  const gift = arrive(completed, currentWalk(completed).destination);
  assert.deepEqual(gift.collected, ["forward.md", "left.md"]);
});

test("a day needs 4,500 steps unless it completes the walk", () => {
  const start = restoreJourney("walk-left.md");
  assert.equal(addSteps(start, "4499").scene, "death.md");
  const almost = addSteps(start, "4500");
  assert.equal(currentWalk(almost).remaining, 500);
  assert.equal(addSteps(almost, "499").scene, "death.md");
  assert.equal(currentWalk(addSteps(almost, "500")).remaining, 0);
  assert.equal(currentWalk(addSteps(almost, "501")).remaining, 0);
});

test("death preserves presents and available paths across reloads and retries", async () => {
  const scenes = preloadScenes(JOURNEY_SCENES, async name =>
    parseScene(await readFile(new URL(`../docs/scenes/${name}`, import.meta.url), "utf8")));
  const start = await scenes("start.md");
  const death = await scenes("death.md");
  let state = arrive(arrive(null, "forward.md"), "start.md");
  const available = choicesFor(state, start.choices);
  for (let attempt = 0; attempt < 2; attempt++) {
    const walk = arrive(state, "walk-left.md");
    assert.equal(currentWalk(walk).remaining, 15000);
    const failed = addSteps(addSteps(walk, "9000"), "4499");
    assert.deepEqual(failed, { scene: "death.md", steps: 0, collected: ["forward.md"] });
    const resumed = restoreJourney(JSON.stringify(failed));
    assert.deepEqual(resumed, failed);
    const choices = choicesFor(resumed, death.choices);
    assert.deepEqual(choices.map(choice => choice.target), ["start.md"]);
    state = arrive(resumed, choices[0].target);
    assert.deepEqual(choicesFor(state, start.choices), available);
  }
  const completed = addSteps(arrive(state, "walk-right.md"), "15000");
  const gift = arrive(completed, currentWalk(completed).destination);
  const retry = arrive(arrive(gift, "start.md"), "walk-left.md");
  assert.equal(currentWalk(retry).remaining, 17500);
});

test("death uses the author's return link or supplies one if omitted", () => {
  const state = restoreJourney("death.md");
  const link = { label: "Go back", target: "start.md" };
  assert.deepEqual(choicesFor(state, [link]), [link]);
  assert.deepEqual(choicesFor(state, []), [{ label: "Try again", target: "start.md" }]);
});

test("invalid steps and broken saves cannot award distance", () => {
  const state = restoreJourney("walk-left.md");
  for (const input of ["", " ", "0", "-4", "1.5", "1e3", "12 miles", "9007199254740992"]) {
    assert.equal(addSteps(state, input), null);
  }
  assert.equal(restoreJourney("{broken").scene, "start.md");
  assert.equal(restoreJourney(JSON.stringify({ ...state, steps: -4 })).steps, 0);
  assert.equal(addSteps(restoreJourney("start.md"), "50"), null);
});

test("every order of the four walks reaches the right presents and ends on the last return", async () => {
  const load = async name => parseScene(await readFile(new URL(`../docs/scenes/${name}`, import.meta.url), "utf8"));
  const start = await load("start.md");
  const directions = ["forward", "left", "right", "back"];
  const expectedSteps = [5000, 15000, 17500, 20000];
  const scenes = new Map();
  for (const direction of directions) {
    scenes.set(`walk-${direction}.md`, await load(`walk-${direction}.md`));
    scenes.set(`${direction}.md`, await load(`${direction}.md`));
  }
  const ending = await load("ending.md");
  assert.equal(ending.choices.length, 0);

  function play(state, remaining) {
    if (remaining.length === 0) {
      assert.equal(state.scene, "ending.md");
      return 1;
    }
    assert.equal(state.scene, "start.md");
    const choices = choicesFor(state, start.choices);
    assert.deepEqual(choices.map(choice => choice.target), remaining.map(dir => `walk-${dir}.md`));
    let outcomes = 0;
    for (const choice of choices) {
      const walk = arrive(state, choice.target);
      const { target, destination, remaining: distance } = currentWalk(walk);
      assert.equal(target, expectedSteps[directions.length - remaining.length]);
      assert.equal(distance, target);
      assert.equal(destination, choice.target.slice("walk-".length));
      assert.equal(scenes.get(walk.scene).choices.length, 0);
      const almost = addSteps(walk, String(target - 1));
      assert.equal(currentWalk(almost).remaining, 1);
      const completed = addSteps(almost, "1");
      assert.equal(currentWalk(completed).remaining, 0);
      const gift = arrive(completed, destination);
      const resumed = restoreJourney(JSON.stringify(gift));
      assert.deepEqual(resumed, gift);
      const [back] = choicesFor(resumed, scenes.get(destination).choices);
      const next = arrive(resumed, back.target);
      outcomes += play(next, remaining.filter(dir => `${dir}.md` !== destination));
    }
    return outcomes;
  }
  assert.equal(play(restoreJourney(null), directions), 24);
});
