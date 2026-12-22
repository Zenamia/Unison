const preferenceKey = "unisson-stage-music";
const trackUrl = "/stage-audio/unisson-groove.mp3";
const startingVolume = 30;

function readPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(preferenceKey));
    const level = Number(saved?.volume);
    return {
      enabled: saved?.enabled === true,
      volume: Number.isFinite(level) ? Math.min(100, Math.max(0, level)) : startingVolume,
    };
  } catch {
    return { enabled: false, volume: startingVolume };
  }
}

export function setupAmbience({ mount, player }) {
  if (!mount || !player) return;

  const panel = document.createElement("div");
  panel.className = "stage-audio";
  panel.setAttribute("role", "group");
  panel.setAttribute("aria-label", "Musique d’ambiance du grand écran");
  panel.innerHTML = `
    <button class="stage-audio-toggle" type="button" aria-pressed="false">
      <span class="stage-audio-eq" aria-hidden="true"><i></i><i></i><i></i></span>
      <span>Ambiance</span>
    </button>
    <div class="stage-audio-volume">
      <button type="button" data-volume-step="-10" aria-label="Baisser la musique">−</button>
      <input type="range" aria-label="Volume de la musique d’ambiance" min="0" max="100" step="1">
      <button type="button" data-volume-step="10" aria-label="Augmenter la musique">+</button>
    </div>
    <span class="stage-audio-status" role="status"></span>`;
  mount.prepend(panel);

  const toggle = panel.querySelector(".stage-audio-toggle");
  const slider = panel.querySelector("input");
  const status = panel.querySelector(".stage-audio-status");
  const preferences = readPreferences();
  let context;
  let gain;
  let buffer;
  let load;
  let playing;
  let pausedAt = 0;
  let waiting = false;
  let failure = false;
  let started = false;

  slider.value = preferences.volume;

  function savePreferences() {
    try {
      localStorage.setItem(preferenceKey, JSON.stringify(preferences));
    } catch {}
  }

  function paint() {
    panel.dataset.state = failure ? "error" : playing ? "playing" : waiting ? "loading" :
      preferences.enabled && player.open ? "paused" : preferences.enabled ? "ready" : "off";
    const labels = {
      error: "Réessayer la musique d’ambiance",
      playing: "Couper la musique d’ambiance",
      loading: "Couper la musique d’ambiance",
      paused: "Couper la musique d’ambiance",
      ready: "Lancer la musique d’ambiance",
      off: "Activer la musique d’ambiance",
    };
    toggle.title = labels[panel.dataset.state];
    toggle.setAttribute("aria-label", labels[panel.dataset.state]);
    toggle.setAttribute("aria-pressed", String(Boolean(playing || waiting)));
    status.textContent = failure ? "Musique d’ambiance indisponible. Vous pouvez réessayer." :
      playing ? "Musique d’ambiance active." : panel.dataset.state === "paused" ? "Ambiance en pause pendant le morceau." : "";
  }

  function stop() {
    if (!playing) return;
    pausedAt = (pausedAt + context.currentTime - playing.at) % buffer.duration;
    playing.source.stop();
    playing.source.disconnect();
    playing = null;
  }

  function updateVolume(value) {
    preferences.volume = Math.min(100, Math.max(0, value));
    slider.value = preferences.volume;
    slider.setAttribute("aria-valuetext", preferences.volume + " %");
    if (gain) gain.gain.setTargetAtTime(preferences.volume / 100, context.currentTime, .018);
    savePreferences();
  }

  function openAudio() {
    if (!context) {
      const AudioEngine = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      context = new AudioEngine();
      gain = context.createGain();
      gain.gain.value = preferences.volume / 100;
      gain.connect(context.destination);
    }
    return context.resume();
  }

  function prepareBuffer() {
    if (buffer) return Promise.resolve(buffer);
    if (!load) {
      load = fetch(trackUrl)
        .then(response => {
          if (!response.ok) throw Error("Track not available");
          return response.arrayBuffer();
        })
        .then(bytes => context.decodeAudioData(bytes))
        .then(value => buffer = value)
        .finally(() => { load = null; });
    }
    return load;
  }

  async function sync(gesture = false) {
    if (!preferences.enabled || player.open) {
      stop();
      paint();
      return;
    }
    if (playing || waiting || (!gesture && !started)) {
      paint();
      return;
    }
    waiting = true;
    failure = false;
    paint();
    try {
      await openAudio();
      started = true;
      await prepareBuffer();
      if (!preferences.enabled || player.open) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      source.connect(gain);
      playing = { source, at: context.currentTime };
      source.start(0, pausedAt);
    } catch {
      failure = Boolean(preferences.enabled && !player.open);
    } finally {
      waiting = false;
      paint();
    }
  }

  function restoreOnGesture(event) {
    if (!preferences.enabled || started || player.open || panel.contains(event.target)) return;
    if (event.isTrusted) void sync(true);
  }

  toggle.addEventListener("click", () => {
    preferences.enabled = !preferences.enabled || failure || (!started && !waiting);
    if (!preferences.enabled) failure = false;
    savePreferences();
    void sync(preferences.enabled);
  });
  panel.addEventListener("click", event => {
    const button = event.target.closest("[data-volume-step]");
    if (button) updateVolume(preferences.volume + Number(button.dataset.volumeStep));
  });
  slider.addEventListener("input", () => updateVolume(Number(slider.value)));
  document.addEventListener("pointerup", restoreOnGesture);
  document.addEventListener("keydown", restoreOnGesture);
  new MutationObserver(() => { void sync(); }).observe(player, {
    attributes: true, attributeFilter: ["open"],
  });
  updateVolume(preferences.volume);
  paint();
}
