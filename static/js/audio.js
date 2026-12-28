// The store's sound, all synthesized: a fluorescent hum and lounge chords that are
// muffled out in the lot, the door chime, and small clicks for the movie cases.
const KEY = 'blockbuster-muted';
const VOLUME = 0.5; // master; every voice below is quiet to begin with
const CHORD_SECONDS = 4;
const CHORDS = [ // Fmaj7, Em7, Dm7, Cmaj7
  [174.61, 220, 261.63, 329.63],
  [164.81, 196, 246.94, 293.66],
  [146.83, 174.61, 220, 261.63],
  [130.81, 164.81, 196, 246.94],
];
// Ambience level and low-pass cutoff (Hz).
const INSIDE = { level: 1, cutoff: 1600 };
const OUTSIDE = { level: 0.3, cutoff: 420 };

let context = null;
let master = null;
let ambience = null;
let muffle = null;
let indoors = false;
let chord = 0;
let chordAt = 0;
let tickedAt = 0;
let muted = stored();

function stored() {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false; // storage can be blocked
  }
}

// One enveloped oscillator, from `at` for `length` seconds.
function note(out, type, frequency, at, length, peak, attack) {
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = type;
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(peak, at + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  oscillator.connect(gain).connect(out);
  oscillator.start(at);
  oscillator.stop(at + length + 0.05);
}

// Queues chords a little ahead of the audio clock, which stands still while suspended.
function scheduleMusic() {
  if (context.state !== 'running') return;
  chordAt = Math.max(chordAt, context.currentTime + 0.05);
  while (chordAt < context.currentTime + 1.5) {
    const notes = CHORDS[chord % CHORDS.length];
    for (const f of notes) note(muffle, 'triangle', f, chordAt, CHORD_SECONDS + 0.8, 0.022, 0.7);
    note(muffle, 'sine', notes[0] / 2, chordAt, CHORD_SECONDS, 0.035, 0.1);
    [2, 3, 1].forEach((n, i) => note(muffle, 'sine', notes[n] * 2, chordAt + 0.5 + i, 0.9, 0.012, 0.02));
    chord += 1;
    chordAt += CHORD_SECONDS;
  }
}

function build() {
  context = new (window.AudioContext || window.webkitAudioContext)();
  master = context.createGain();
  master.gain.value = muted ? 0 : VOLUME;
  master.connect(context.destination);

  const place = indoors ? INSIDE : OUTSIDE;
  ambience = context.createGain();
  ambience.gain.value = place.level;
  muffle = context.createBiquadFilter();
  muffle.type = 'lowpass';
  muffle.frequency.value = place.cutoff;
  muffle.connect(ambience).connect(master);

  for (const [frequency, level] of [[120, 0.005], [240, 0.0015]]) { // mains hum
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.value = level;
    oscillator.connect(gain).connect(muffle);
    oscillator.start();
  }
  setInterval(scheduleMusic, 500);
  context.addEventListener('statechange', scheduleMusic);
}

// Browsers only allow sound after a gesture, so call this from a click or key press.
export function startAudio() {
  try {
    if (!context) build();
    if (!document.hidden) context.resume().catch(() => {});
  } catch {
    context = null; // no Web Audio: the store is simply silent
  }
}

const audible = () => context?.state === 'running' && !muted;

export function setIndoors(inside) {
  if (inside === indoors) return;
  indoors = inside;
  if (!context) return;
  const place = inside ? INSIDE : OUTSIDE;
  ambience.gain.setTargetAtTime(place.level, context.currentTime, 0.5);
  muffle.frequency.setTargetAtTime(place.cutoff, context.currentTime, 0.5);
}

export function playChime() {
  if (!audible()) return;
  const at = context.currentTime;
  note(master, 'sine', 659.25, at, 0.9, 0.09, 0.01); // E5, then C5
  note(master, 'sine', 523.25, at + 0.35, 1.3, 0.09, 0.01);
}

export function playTick() {
  if (!audible() || context.currentTime - tickedAt < 0.09) return;
  tickedAt = context.currentTime;
  note(master, 'sine', 1400, tickedAt, 0.04, 0.025, 0.003);
}

export function playClick() {
  if (!audible()) return;
  note(master, 'triangle', 420, context.currentTime, 0.09, 0.08, 0.003);
  note(master, 'triangle', 250, context.currentTime + 0.05, 0.12, 0.06, 0.003);
}

export const isMuted = () => muted;

export function toggleMute() {
  muted = !muted;
  try {
    localStorage.setItem(KEY, muted ? '1' : '0');
  } catch { /* the choice just will not be remembered */ }
  master?.gain.setTargetAtTime(muted ? 0 : VOLUME, context.currentTime, 0.03);
}

export const audioState = () => ({
  context: context?.state ?? 'none', muted, indoors,
  level: ambience?.gain.value, cutoff: muffle?.frequency.value, volume: master?.gain.value,
});

// Sound carries on while paused, but not in a hidden tab.
document.addEventListener('visibilitychange', () => {
  if (!context) return;
  (document.hidden ? context.suspend() : context.resume()).catch(() => {});
});
