// Live shoppers: sends where the visitor is, and glides everyone else to where the
// server last saw them. The store plays on as usual if the socket never connects.
import * as THREE from 'three';
import { createAvatar, drawAvatars, removeAvatar } from './avatars.js';
import { camera } from './scene.js';
import { $ } from './ui.js';

const SEND_MS = 100;
const EPSILON = 0.02; // metres, and radians
const GLIDE = 12; // how quickly a shopper closes on the latest position
const SNAP = 4; // metres; further than this is a jump, not a walk
const FIRST_RETRY_MS = 1000, MAX_RETRY_MS = 30000;
const FINAL_CODES = [4401, 4403]; // signed out, or refused: retrying cannot help

const shoppers = new Map(); // id -> { name, avatar, x, z, yaw, target, phase, stride }
const positioned = []; // those with a position, rebuilt each frame
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
let socket = null;
let ownId = null; // until welcomed
let sent = null;
let sentAt = 0;
let retry = null;
let attempts = 0;

// The shortest way round from one angle to another.
const turnBetween = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

function showCount() {
  $('online').hidden = !shoppers.size;
  $('online').textContent = `${shoppers.size + 1} shoppers`;
}

function place(shopper, { x, z, yaw }) {
  if (x === null) return; // joined, but not heard from yet
  if (!shopper.target) Object.assign(shopper, { x, z, yaw });
  shopper.target = { x, z, yaw };
}

function add({ id, name, ...pose }) {
  const avatar = createAvatar(id, name);
  if (!avatar) return;
  const shopper = { name, avatar, x: 0, z: 0, yaw: 0, target: null, phase: 0, stride: 0 };
  place(shopper, pose);
  shoppers.set(id, shopper);
}

function remove(id) {
  const shopper = shoppers.get(id);
  if (!shopper) return;
  removeAvatar(shopper.avatar);
  shoppers.delete(id);
}

function clear() {
  for (const id of [...shoppers.keys()]) remove(id);
  positioned.length = 0;
  drawAvatars([]);
  showCount();
}

function send(now) {
  if (ownId === null || socket.readyState !== WebSocket.OPEN) return;
  const { x, z } = camera.position;
  const { y: yaw } = euler.setFromQuaternion(camera.quaternion);
  if (sent && (now - sentAt < SEND_MS || (Math.hypot(x - sent.x, z - sent.z) < EPSILON
      && Math.abs(turnBetween(sent.yaw, yaw)) < EPSILON))) return;
  sent = { x, z, yaw };
  sentAt = now;
  socket.send(JSON.stringify({ type: 'move', x, z, yaw }));
}

function receive(message) {
  if (message.type === 'welcome') {
    ownId = message.id;
    attempts = 0;
    sent = null;
    message.shoppers.forEach(add);
    send(performance.now()); // now, as a hidden tab draws no frames
  } else if (message.type === 'join') {
    add(message.shopper);
  } else if (message.type === 'leave') {
    remove(message.id);
  } else if (message.type === 'state') {
    for (const pose of message.shoppers) {
      const shopper = shoppers.get(pose.id);
      if (shopper) place(shopper, pose);
    }
    return;
  }
  showCount();
}

function open() {
  clearTimeout(retry);
  const scheme = location.protocol === 'https:' ? 'wss:' : 'ws:';
  let current;
  try {
    current = new WebSocket(`${scheme}//${location.host}/ws/store`);
  } catch {
    return;
  }
  socket = current;
  current.addEventListener('message', (event) => {
    if (current === socket) receive(JSON.parse(event.data));
  });
  current.addEventListener('close', (event) => {
    if (current !== socket) return;
    ownId = null;
    clear();
    if (FINAL_CODES.includes(event.code)) return;
    const delay = Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** attempts);
    attempts += 1;
    retry = setTimeout(open, delay * (0.75 + Math.random() * 0.25)); // spread out after a restart
  });
}

export function connectMultiplayer() {
  open();
  // A page kept in the back/forward cache must not stay in the room.
  addEventListener('pagehide', () => {
    clearTimeout(retry);
    const leaving = socket;
    socket = null;
    ownId = null;
    leaving?.close();
    clear();
  });
  addEventListener('pageshow', (event) => {
    if (event.persisted) open();
  });
}

// Where everyone else is, for the store directory. `color` is their shirt's.
export const getShoppers = () => [...shoppers.values()]
  .filter((shopper) => shopper.target)
  .map(({ name, x, z, avatar }) => ({ name, x, z, color: avatar.colors.shirt }));

// Called every frame. Returns where the other shoppers are, so doors open for them.
export function updateMultiplayer(time, delta) {
  if (!socket) return positioned;
  send(time);
  const ease = 1 - Math.exp(-GLIDE * delta);
  positioned.length = 0;
  for (const shopper of shoppers.values()) {
    const { target } = shopper;
    if (!target) continue;
    let dx = target.x - shopper.x, dz = target.z - shopper.z;
    const far = Math.hypot(dx, dz);
    const step = far > SNAP ? 1 : ease;
    dx *= step;
    dz *= step;
    shopper.x += dx;
    shopper.z += dz;
    shopper.yaw += turnBetween(shopper.yaw, target.yaw) * step;
    const walked = far > SNAP ? 0 : Math.hypot(dx, dz);
    shopper.phase += walked * 4.5; // radians of stride per metre
    shopper.stride = THREE.MathUtils.damp(shopper.stride, far > 0.03 && far <= SNAP ? 1 : 0, 10, delta);
    positioned.push(shopper);
  }
  drawAvatars(positioned);
  return positioned;
}
