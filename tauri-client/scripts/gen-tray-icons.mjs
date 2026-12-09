#!/usr/bin/env node
/* global Buffer, console */
// Draws the tray menu's little icons (Lucide line icons) into src-tauri/icons/tray/*.png: neutral grey, so they read on a light or a dark menu and do not depend on an app theme (every theme has its own colour), with colour only for the status you are in and for recording.
// into src-tauri/icons/tray/*.png. Run from the repo root after `npm install`: node tauri-client/scripts/gen-tray-icons.mjs
// The PNGs are committed; this only needs running to change an icon. 16 px is the size a menu draws at 100% scale.
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const require = createRequire(join(root, 'package.json'));
const sharp = require('sharp');
const lucide = join(root, 'node_modules/lucide-react/dist/esm/icons');

const SIZE = 16;
const GREY = '#808080';
// Colour is kept for what carries meaning: the status you are in, and recording. Everything else is grey.
const GREEN = '#2ea043';
const AMBER = '#d29922';
const RED = '#e5534b';
// file name -> [Lucide icon, stroke colour, fill colour]
const ICONS = {
  show: ['app-window'],
  recall: ['brain'],
  stay: ['hand'],
  recording_start: ['circle-dot'],
  recording_pause: ['pause'],
  recording_resume: ['play'],
  recording_stop: ['square'],
  end_session: ['flag'],
  hang_up: ['phone-off'],
  // The icon shows what the item will do, as Hang Up does: Mute shows a crossed mic, Unmute a plain one.
  mute: ['mic-off'],
  unmute: ['mic'],
  quit: ['log-out'],
  // Status is the same dot in three colours, as in other chat apps: filled for the one you are in, a ring for the others.
  status_online: ['circle', GREEN, GREEN],
  status_online_ring: ['circle', GREEN],
  status_away: ['circle', AMBER, AMBER],
  status_away_ring: ['circle', AMBER],
  status_offline: ['circle', GREY, GREY],
  status_offline_ring: ['circle', GREY],
  // The recording row: a red dot while recording, a grey ring when not, an amber pause while paused.
  recording_on: ['circle', RED, RED],
  recording_off: ['circle'],
  recording_paused: ['pause', AMBER],
};

const out = join(root, 'tauri-client/src-tauri/icons/tray');
mkdirSync(out, { recursive: true });
for (const [id, [name, stroke = GREY, fill = 'none']] of Object.entries(ICONS)) {
  const { __iconData } = await import(pathToFileURL(join(lucide, `${name}.mjs`)).href);
  const shapes = __iconData.node;
  const body = shapes
    .map(([tag, attrs]) => {
      const a = Object.entries(attrs)
        .filter(([k]) => k !== 'key')
        .map(([k, v]) => `${k}="${v}"`)
        .join(' ');
      return `<${tag} ${a}/>`;
    })
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 24 24" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  writeFileSync(
    join(out, `${id}.png`),
    await sharp(Buffer.from(svg), { density: 384 }).resize(SIZE, SIZE).png().toBuffer(),
  );
}
console.log(`wrote ${Object.keys(ICONS).length} icons to ${out}`);
