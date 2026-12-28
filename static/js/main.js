// Entry point: nothing of the store is created or fetched until sign-in succeeds.
import { requireMember } from './auth.js';
import './device.js'; // marks touch devices before the sign-in card shows

await requireMember();
for (const id of ['start', 'mute', 'crosshair']) document.getElementById(id).hidden = false;
await import('./store.js');
