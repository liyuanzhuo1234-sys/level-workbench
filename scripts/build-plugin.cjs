'use strict';
// Canonical build of plugin/main.js from sources:
//   - Non-brain embedded blocks (maps, core, manual archive, HTML runtime) via official plugin/sync_manual_bundle.cjs
//   - Brain logic from src/brain-entry.js (canonical editable source — edit THIS file, never edit main.js directly!)
// Safety: validates JS syntax before writing main.js; verifies sync_manual_bundle.cjs --check afterwards.
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const rootDir = path.resolve(__dirname, '..');
const pluginDir = path.join(rootDir, 'plugin');
const mainPath = path.join(pluginDir, 'main.js');
const brainPath = path.join(rootDir, 'src', 'brain-entry.js');

const brainSrc = fs.readFileSync(brainPath, 'utf8').replace(/\r\n/g, '\n');
// Syntax-check brain source in isolation before touching main.js
new Function(brainSrc);

// Step 1: run official bundler for maps / core / manual archive / HTML runtime (it preserves existing brain slice).
execFileSync(process.execPath, [path.join(pluginDir, 'sync_manual_bundle.cjs'), pluginDir], { stdio: 'pipe' });

// Step 2: splice in canonical brain slice with line-start marker check.
let main = fs.readFileSync(mainPath, 'utf8');
const brainMarker = '/* === brain-entry.js === */';
const idx = main.indexOf(brainMarker);
if (idx < 0 || main.indexOf(brainMarker, idx + 1) >= 0) throw new Error('brain-entry marker missing or duplicated');
const nextMain = main.slice(0, idx).replace(/\s*$/, '') + '\r\n\r\n' + brainSrc.replace(/\s*$/, '') + '\n';

// Pre-write full-file syntax check!
new Function(nextMain);
fs.writeFileSync(mainPath, nextMain, 'utf8');

// Post-write parity checks (official script checks maps/core/manual/htmlRuntime parity; brain is untouched by it).
execFileSync(process.execPath, [path.join(pluginDir, 'sync_manual_bundle.cjs'), pluginDir, '--check'], { stdio: 'inherit' });
console.log('Built plugin/main.js OK:', Buffer.byteLength(nextMain, 'utf8'), 'bytes');
