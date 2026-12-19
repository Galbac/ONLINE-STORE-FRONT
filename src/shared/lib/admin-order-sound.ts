export interface AdminOrderSoundSettings {
  enabled: boolean;
  volume: number;
}

export const ADMIN_ORDER_SOUND_SETTINGS_CHANGED_EVENT = "admin-order-sound-settings-changed";
export const ADMIN_ORDER_AUDIO_CHANGED_EVENT = "admin-order-audio-changed";
const VOLUME_KEY = "grocery-admin-order-device-volume";

let audioContext: AudioContext | null = null;
let bufferPromise: Promise<AudioBuffer> | null = null;
let source: AudioBufferSourceNode | null = null;
let deviceVolume = 1;
let bufferLoaded = false;
let playbackGeneration = 0;

export const getAdminOrderAudioState = (): { ready: boolean; volume: number } => {
  try {
    const saved = localStorage.getItem(VOLUME_KEY);
    if (saved !== null && saved.trim() && Number.isFinite(Number(saved))) {
      deviceVolume = Math.min(1, Math.max(0, Number(saved)));
    }
  } catch {
    // Keep the device choice in memory when storage is unavailable.
  }
  return { ready: audioContext?.state === "running" && bufferLoaded, volume: deviceVolume };
};

const notify = (): void => {
  window.dispatchEvent(new Event(ADMIN_ORDER_AUDIO_CHANGED_EVENT));
};

export const stopAdminOrderSound = (): void => {
  playbackGeneration++;
  source?.stop();
  source = null;
};

export const setAdminOrderDeviceVolume = (volume: number): void => {
  if (!Number.isFinite(volume)) return;
  deviceVolume = Math.min(1, Math.max(0, volume));
  try {
    localStorage.setItem(VOLUME_KEY, String(deviceVolume));
  } catch {
    /* Session-only choice. */
  }
  stopAdminOrderSound();
  notify();
};

const loadSound = (context: AudioContext, signal?: AbortSignal): Promise<AudioBuffer> => {
  if (bufferPromise) return bufferPromise;
  const timeout = AbortSignal.timeout(15_000);
  bufferPromise = fetch("/sounds/new-order.mp3", {
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  })
    .then((response) => {
      if (!response.ok) throw new Error("Order sound unavailable");
      return response.arrayBuffer();
    })
    .then((bytes) => context.decodeAudioData(bytes))
    .then((buffer) => {
      bufferLoaded = true;
      return buffer;
    })
    .catch((error: unknown) => {
      bufferPromise = null;
      bufferLoaded = false;
      throw error;
    });
  return bufferPromise;
};

export const enableAdminOrderSound = async (signal?: AbortSignal): Promise<boolean> => {
  if (typeof window === "undefined" || signal?.aborted) return false;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    audioContext ??= new AudioContext();
    audioContext.onstatechange = notify;
    if (audioContext.state !== "running") {
      await Promise.race([
        audioContext.resume(),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error("Audio activation timed out")), 3000);
        }),
      ]);
    }
    if (audioContext.state !== "running" || signal?.aborted) return false;
    await loadSound(audioContext, signal);
    if (signal?.aborted) return false;
    notify();
    return audioContext.state === "running";
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
};

export const playAdminOrderSound = async (volume: number): Promise<boolean> => {
  const context = audioContext;
  if (!context || context.state !== "running" || !Number.isFinite(volume) || volume <= 0)
    return false;
  if (getAdminOrderAudioState().volume <= 0) return false;
  const generation = playbackGeneration;
  try {
    const buffer = await loadSound(context);
    const currentVolume = getAdminOrderAudioState().volume;
    if (context.state !== "running" || currentVolume <= 0 || generation !== playbackGeneration)
      return false;
    stopAdminOrderSound();
    const node = context.createBufferSource();
    const gain = context.createGain();
    node.buffer = buffer;
    gain.gain.setValueAtTime(Math.min(1, volume) * currentVolume, context.currentTime);
    node.connect(gain);
    gain.connect(context.destination);
    node.onended = () => {
      node.disconnect();
      gain.disconnect();
      if (source === node) source = null;
    };
    source = node;
    node.start(context.currentTime);
    return true;
  } catch {
    return false;
  }
};
