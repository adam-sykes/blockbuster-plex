// Entry point: nothing of the store is created or fetched until sign-in succeeds.
import { requireMember } from './auth.js';

await requireMember();
for (const id of ['start', 'mute', 'crosshair']) document.getElementById(id).hidden = false;
await import('./store.js');
