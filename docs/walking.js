import { isSceneName } from "./scene.js";

// In journey order, whichever direction the reader chooses first.
export const WALKING_TARGETS = [5000, 15000, 25000, 35000];
const DAILY_MINIMUM = 4500;
export const START_SCENE = "start.md";
const DEATH_SCENE = "death.md";
const END_SCENE = "ending.md";

const walks = new Map([
  ["walk-forward.md", "forward.md"],
  ["walk-left.md", "left.md"],
  ["walk-right.md", "right.md"],
  ["walk-back.md", "back.md"],
]);
const presents = new Set(walks.values());
export const JOURNEY_SCENES = [START_SCENE, DEATH_SCENE, END_SCENE, ...walks.keys(), ...presents];

export function arrive(previous, scene) {
  const collected = previous ? [...previous.collected] : [];
  if (presents.has(scene) && !collected.includes(scene)) collected.push(scene);
  if (scene === previous?.scene) return previous;
  return { scene, collected, steps: 0 };
}

export function restoreJourney(saved) {
  // Older saves contain just a scene filename.
  if (isSceneName(saved)) return arrive(null, saved);
  let data;
  try {
    data = JSON.parse(saved);
  } catch {
    return arrive(null, START_SCENE);
  }
  if (!isSceneName(data?.scene) || !Array.isArray(data.collected)) return arrive(null, START_SCENE);
  const collected = [...new Set(data.collected.filter(name => presents.has(name)))];
  let scene = data.scene;
  if (collected.includes(walks.get(scene))) scene = START_SCENE;
  if (scene === START_SCENE && collected.length === walks.size) scene = END_SCENE;
  const state = arrive({ collected }, scene);
  if (walks.has(scene) && Number.isSafeInteger(data.steps) && data.steps > 0) {
    state.steps = data.steps;
  }
  return state;
}

export function choicesFor(state, choices) {
  if (state.scene === DEATH_SCENE && choices.length === 0) {
    return [{ label: "Try again", target: START_SCENE }];
  }
  if (state.scene === START_SCENE) {
    return choices.filter(choice => !state.collected.includes(walks.get(choice.target)));
  }
  if (presents.has(state.scene) && state.collected.length === walks.size) {
    return choices.map(choice => choice.target === START_SCENE ? { ...choice, target: END_SCENE } : choice);
  }
  return choices;
}

export function currentWalk(state) {
  const destination = walks.get(state.scene);
  if (!destination) return null;
  const target = WALKING_TARGETS[state.collected.length];
  const remaining = Math.max(0, target - state.steps);
  return { target, remaining, destination };
}

export function addSteps(state, input) {
  const walk = currentWalk(state);
  if (!walk?.remaining || !/^\d+$/.test(input.trim())) return null;
  const steps = Number(input);
  if (!Number.isSafeInteger(steps) || steps < 1) return null;
  // Each entry is one day. Reaching the destination always counts as success.
  if (steps < DAILY_MINIMUM && steps < walk.remaining) return arrive(state, DEATH_SCENE);
  const credited = Math.min(steps, walk.remaining);
  return { ...state, steps: state.steps + credited };
}
