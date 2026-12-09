#!/usr/bin/env node
/* global Buffer, console */
// Draws the tray menu's little icons (Lucide line icons, in a neutral mid-grey, not an app theme colour (every theme has its own), so they read on a light or a dark menu)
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

const STROKE = '#808080';
const SIZE = 16;
// menu id (tray.rs) -> Lucide icon file
const ICONS = {
  show: 'app-window',
  recall: 'brain',
  stay: 'hand',
  recording_start: 'circle-dot',
  recording_pause: 'pause',
  recording_resume: 'play',
  recording_stop: 'square',
  end_session: 'flag',
  hang_up: 'phone-off',
  toggle_mute: 'mic',
  quit: 'log-out',
};

const out = join(root, 'tauri-client/src-tauri/icons/tray');
mkdirSync(out, { recursive: true });
for (const [id, name] of Object.entries(ICONS)) {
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
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}" viewBox="0 0 24 24" fill="none" stroke="${STROKE}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  writeFileSync(
    join(out, `${id}.png`),
    await sharp(Buffer.from(svg), { density: 384 }).resize(SIZE, SIZE).png().toBuffer(),
  );
}
console.log(`wrote ${Object.keys(ICONS).length} icons to ${out}`);
