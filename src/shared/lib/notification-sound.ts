export const NOTIFICATION_SOUND_CHANGED = "grocery-notification-sound-changed";
const STORAGE_KEY = "grocery_notification_sound_enabled";
let context: AudioContext | null = null;
let enabled = false;
let ring: AudioBuffer | null = null;

export const getNotificationSoundState = (): { enabled: boolean; ready: boolean } => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) enabled = saved === "true";
  } catch {
    // Keep the choice in memory when storage is unavailable.
  }
  return { enabled, ready: context?.state === "running" };
};

const notify = (): void => {
  window.dispatchEvent(new Event(NOTIFICATION_SOUND_CHANGED));
};

export const playNotificationSound = (): void => {
  if (!getNotificationSoundState().enabled || context?.state !== "running") return;
  if (ring) {
    const source = context.createBufferSource();
    source.buffer = ring;
    source.connect(context.destination);
    source.start();
    return;
  }
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const now = context.currentTime;
  oscillator.frequency.setValueAtTime(880, now);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(0.5, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.onended = () => {
    oscillator.disconnect();
    gain.disconnect();
  };
  oscillator.start(now);
  oscillator.stop(now + 0.2);
};

export const enableNotificationSound = async (preview = true): Promise<boolean> => {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    context ??= new AudioContext();
    context.onstatechange = notify;
    if (context.state !== "running") {
      await Promise.race([
        context.resume(),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(() => reject(new Error("Audio activation timed out")), 3000);
        }),
      ]);
    }
    if (context.state !== "running") return false;
    if (!ring && typeof fetch === "function" && typeof context.decodeAudioData === "function") {
      const audio = context;
      void fetch("/sounds/new-order.mp3").then(res => res.arrayBuffer())
        .then(data => audio.decodeAudioData(data)).then(buffer => { ring = buffer; }).catch(() => {});
    }
    enabled = true;
    try {
      localStorage.setItem(STORAGE_KEY, "true");
    } catch {
      /* Session-only choice. */
    }
    notify();
    if (preview) playNotificationSound();
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
};

export const disableNotificationSound = (): void => {
  enabled = false;
  try {
    localStorage.setItem(STORAGE_KEY, "false");
  } catch {
    /* Session-only choice. */
  }
  notify();
};
