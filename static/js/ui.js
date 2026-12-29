// DOM overlay: start screen, status line, hover label, movie modal and sound button.
import { isMuted, playClick, playTick, startAudio, toggleMute } from './audio.js';
import { isTouch } from './device.js';

export const $ = (id) => document.getElementById(id);

export function setStatus(text) {
  $('status').textContent = text;
}

export function showHoverTitle(title) {
  $('hover').hidden = title === null;
  $('hover').textContent = title ?? '';
  if (title !== null) playTick();
}

export const isModalOpen = () => !$('modal').hidden;

export function hideScreens() {
  $('start').hidden = true;
  $('modal').hidden = true;
}

export function showStart() {
  $('modal').hidden = true;
  $('start').hidden = false;
}

export function showModal(movie) {
  playClick();
  $('title').textContent = movie.title;
  $('meta').textContent = [
    movie.year,
    movie.runtime && `${movie.runtime} min`,
    movie.content_rating,
    movie.rating != null && `\u2605 ${movie.rating.toFixed(1)}/10`,
  ].filter(Boolean).join(' \u00b7 ');
  $('summary').textContent = movie.summary || 'No synopsis available.';
  $('poster').hidden = !movie.poster;
  if (movie.poster) $('poster').src = movie.poster;
  $('watch').href = movie.plex_url;
  $('modal').hidden = false;
}

function showMute() {
  $('mute').textContent = `Sound: ${isMuted() ? 'off' : 'on'}${isTouch ? '' : ' (M)'}`;
  $('mute').setAttribute('aria-pressed', String(isMuted()));
}

function flipMute() {
  startAudio();
  toggleMute();
  showMute();
}

for (const id of ['enter', 'close']) $(id).addEventListener('click', startAudio);
$('mute').addEventListener('click', flipMute);
if (isTouch) {
  $('help').textContent = 'Hold the arrows to walk, drag to look, tap a movie to inspect it, Map for the floor plan.';
  // There is no Enter click here, so any touch unlocks sound (iOS wants the finger lifting).
  for (const type of ['pointerdown', 'touchend']) document.addEventListener(type, startAudio, true);
}
document.addEventListener('keydown', (event) => {
  if (event.code === 'KeyM' && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey) flipMute();
});
showMute();
