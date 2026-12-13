import { restoreJourney, START_SCENE } from "./walking.js";

// The reading pause starts after the incoming fade has finished.
export const CHOICE_DELAY_MS = 700;
export const FADE_MS = 220;
export { START_SCENE };
const SAVE_KEY = "story-time:scene";

// Keep the story available in an open tab even if the preview server stops.
// A failed preload is retried when the reader actually needs that passage.
export function preloadScenes(names, fetchScene) {
  const scenes = new Map();
  for (const name of names) {
    scenes.set(name, fetchScene(name).catch(() => null));
  }
  return async function load(name) {
    const cached = await scenes.get(name);
    if (cached) return cached;
    const scene = await fetchScene(name);
    scenes.set(name, scene);
    return scene;
  };
}

export function createProgress(getStorage, onUnavailable) {
  function readJourney() {
    try {
      return restoreJourney(getStorage().getItem(SAVE_KEY));
    } catch {
      onUnavailable();
      return restoreJourney(null);
    }
  }

  return {
    readJourney,
    read: () => readJourney().scene,
    save(value) {
      try {
        const saved = typeof value === "string" ? value : JSON.stringify(value);
        getStorage().setItem(SAVE_KEY, saved);
      } catch {
        onUnavailable();
      }
    }
  };
}

export function createReader({ load, present, save, setBusy, leave, enter, wait, onError }) {
  let busy = false;
  let hasScene = false;

  return {
    async go(name, { restart = false } = {}) {
      if (busy) return false;
      busy = true;
      setBusy(true);
      try {
        // Fetch first: an unavailable passage must leave the current scene and save intact.
        const scene = await load(name);
        if (hasScene) await leave();
        present(scene, hasScene, restart);
        hasScene = true;
        save(scene.id);
        await enter();
        await wait(CHOICE_DELAY_MS);
        return true;
      } catch (error) {
        onError(error, name, hasScene);
        return false;
      } finally {
        busy = false;
        setBusy(false);
      }
    }
  };
}
