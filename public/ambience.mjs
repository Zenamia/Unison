import {mixLevel,stageMix} from "./check-music.mjs";

const preferenceKey = "unisson-stage-music";
const trackUrl = "/stage-audio/unisson-groove.mp3";
const startingVolume = 30;
const clampVolume = value => Math.min(100, Math.max(0, Math.round(value)));

function readPreferences() {
  let saved;
  try { saved = JSON.parse(localStorage.getItem(preferenceKey)); } catch {}
  const volume = Number.isFinite(saved?.volume) ? clampVolume(saved.volume) : startingVolume;
  // Default on, gated by a real browser gesture. Merely visiting the screen
  // must never save a choice on the host's behalf.
  return { enabled: saved?.enabled !== false && volume > 0, volume };
}

export function setupAmbience({ mount, player, getContext }) {
  if (!mount || !player) return () => {};
  const panel = document.createElement("div");
  panel.className = "stage-audio";
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", "Musique d’ambiance du grand écran");
  panel.innerHTML = `
    <button class="stage-audio-toggle" type="button" aria-pressed="false">
      <span class="stage-audio-icon" aria-hidden="true">►</span>
      <span class="stage-audio-label">Musique</span>
    </button>
    <div class="stage-audio-volume">
      <button type="button" data-volume-step="-10" aria-label="Baisser la musique">−</button>
      <input type="range" aria-label="Volume de la musique d’ambiance" min="0" max="100" step="1">
      <button type="button" data-volume-step="10" aria-label="Augmenter la musique">+</button>
    </div>
    <span class="stage-audio-status" role="status"></span>`;
  mount.prepend(panel);

  const toggle = panel.querySelector(".stage-audio-toggle");
  const icon = panel.querySelector(".stage-audio-icon");
  const label = panel.querySelector(".stage-audio-label");
  const slider = panel.querySelector("input");
  const status = panel.querySelector(".stage-audio-status");
  const preferences = readPreferences();
  let lastVolume = preferences.volume || startingVolume;
  let context, buffer, playing;
  let level = mixLevel(null);
  let offset = 0;
  let armed = false;
  let loading = false;
  let failure = false;
  const interrupted = () => player.open || document.hidden;

  function save() {
    try { localStorage.setItem(preferenceKey, JSON.stringify(preferences)); } catch {}
  }

  function paint() {
    const state = !preferences.enabled ? "off" : interrupted() ? "paused" :
      failure ? "error" : playing ? "playing" : loading ? "loading" : "ready";
    const actions = {
      off: "Activer la musique d’ambiance",
      ready: "Lancer la musique d’ambiance",
      loading: "Annuler le chargement de la musique",
      playing: "Couper la musique d’ambiance",
      paused: "Musique en pause",
      error: "Réessayer la musique d’ambiance",
    };
    panel.dataset.state = state;
    toggle.title = actions[state];
    toggle.setAttribute("aria-label", actions[state]);
    toggle.setAttribute("aria-pressed", String(state === "playing" || state === "loading"));
    icon.textContent = state === "playing" ? "II" : state === "loading" ? "…" : "►";
    label.textContent = state === "error" ? "Réessayer" : "Musique";
    status.textContent = state === "error" ? "Musique indisponible. Réessayez." :
      state === "playing" ? "Musique d’ambiance active." : state === "paused" ? "Musique en pause." : "";
    slider.value = preferences.volume;
    slider.title = preferences.volume + " %";
    slider.setAttribute("aria-valuetext", slider.title);
  }

  function stop() {
    if (!playing) return;
    const { mix, gain } = playing;
    const now = context.currentTime;
    offset = (offset + Math.max(0,now - mix.at)) % buffer.duration;
    // Avoid a click on mute or when the full-screen player opens.
    gain.gain.setTargetAtTime(0, now, .006);
    mix.stop(now + .03);
    playing = null;
  }

  function start() {
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.loop = true;
    gain.connect(context.destination);
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(preferences.volume / 100, context.currentTime, .035);
    source.onended = () => { source.disconnect(); gain.disconnect(); };
    playing = { mix:stageMix(context,source,gain,offset,level), gain };
  }

  async function prepare() {
    loading = true;
    try {
      const response = await fetch(trackUrl, { signal: AbortSignal.timeout(15000) });
      if (!response.ok) throw Error("Track not available");
      buffer = await context.decodeAudioData(await response.arrayBuffer());
    } catch {
      failure = preferences.enabled;
    } finally {
      loading = false;
      sync();
    }
  }

  // A blocked resume() may never settle. Never wait on it or claim to be
  // playing until the context is running. The next gesture can retry.
  function sync(resume = false) {
    if (!armed || !preferences.enabled || interrupted() || failure) {
      stop();
      paint();
      return;
    }
    try {
      if (!context || context.state === "closed") {
        const Engine = globalThis.AudioContext ?? globalThis.webkitAudioContext;
        context = getContext ? getContext() : new Engine();
        context.addEventListener("statechange", () => sync());
      }
      if (context.state !== "running") {
        stop();
        if (resume) context.resume().catch(() => {
          if (context.state !== "running") paint();
        });
      } else if (!buffer && !loading) void prepare();
      else if (buffer && !playing) start();
    } catch {
      failure = true;
    }
    paint();
  }

  function updateVolume(value) {
    preferences.volume = clampVolume(value);
    if (preferences.volume) lastVolume = preferences.volume;
    preferences.enabled = preferences.volume > 0;
    if (playing) playing.gain.gain.setTargetAtTime(preferences.volume / 100, context.currentTime, .018);
    failure = false;
    armed = true;
    save();
    sync(true);
  }

  toggle.addEventListener("click", () => {
    if (playing || (loading && preferences.enabled)) {
      preferences.enabled = false;
      save();
      sync();
    } else updateVolume(lastVolume);
  });
  panel.addEventListener("click", event => {
    const button = event.target.closest("[data-volume-step]");
    if (button) updateVolume(preferences.volume + Number(button.dataset.volumeStep));
  });
  slider.addEventListener("input", () => updateVolume(Number(slider.value)));

  function unlock(event) {
    if (!event.isTrusted || !preferences.enabled || failure || playing || panel.contains(event.target)) return;
    if (event.type === "keydown" && (event.repeat || !["Enter", " "].includes(event.key))) return;
    if (event.target.closest?.("a")) return;
    armed = true;
    // The host may enter straight into a projected song. In that case
    // the first mix starts when the player closes, never over a song.
    if (event.target.closest?.("[data-action='play']") || player.open) return;
    sync(true);
  }
  document.addEventListener("click", unlock, true);
  document.addEventListener("keydown", unlock, true);
  document.addEventListener("visibilitychange", () => sync(true));
  window.addEventListener("pageshow", () => sync(true));
  new MutationObserver(() => sync(true)).observe(player, { attributes: true, attributeFilter: ["open"] });
  paint();
  return function updateAmbience(state) {
    level = mixLevel(state);
    playing?.mix.update(level);
  };
}
