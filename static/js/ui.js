// DOM overlay: start screen, status line, hover label and the movie modal.
export const $ = (id) => document.getElementById(id);

export function setStatus(text) {
  $('status').textContent = text;
}

export function showHoverTitle(title) {
  $('hover').hidden = title === null;
  $('hover').textContent = title ?? '';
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
