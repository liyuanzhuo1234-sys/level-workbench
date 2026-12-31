'use strict';
// Assemble modular section sources into lib/core.js:
//   lib/art-vfx-orchestration.js -> section after /* === art-vfx-orchestration.js === */ at end of lib/core.js
// Keeps lib/core.js self-contained for editor <script>, brain main.js bundle, and standalone HTML runtime.
const fs = require('node:fs');
const path = require('node:path');

const pluginDir = path.resolve(__dirname, '../plugin');
const corePath = path.join(pluginDir, 'lib', 'core.js');
const sectionMarker = '/* === art-vfx-orchestration.js === */';

const core = fs.readFileSync(corePath, 'utf8');
const director = fs.readFileSync(path.join(pluginDir, 'lib', 'art-vfx-orchestration.js'), 'utf8').trimEnd();
const eol = core.includes('\r\n') ? '\r\n' : '\n';
const normDirector = director.replace(/\r?\n/g, eol);

const idx = core.indexOf(sectionMarker);
let nextCore;
if (idx >= 0) {
  nextCore = core.slice(0, idx) + sectionMarker + eol + normDirector + eol + eol;
} else {
  nextCore = core.trimEnd() + eol + eol + sectionMarker + eol + normDirector + eol + eol;
}
// Compile the geometry contracts in their lexical scope, shared by editor, tools and offline export.
for (const [file, name, after] of [
  ['spatial-route', 'findUnifiedMultiLayerNavPath', 'analyzeUnifiedTerrainReachability'],
  ['dialogue-validation', 'validateDialogues', 'validateTriggerRules'],
  ['flow-audit', 'auditFlowManifest', 'validateDialogues'],
  ['space-intent', 'parseSpaceSemanticsForBrief', 'resolveSpacePlanSegments'],
  ['space-validation', 'validateSpacePlanSemantics', 'collectSpaceSemanticWarnings']
]) {
  const marker = '  function '+name+'(';
  const start = nextCore.indexOf(marker), end = nextCore.indexOf('  function '+after+'(',start);
  const parts = file === 'dialogue-validation' ? [file,'interaction-audit'] : [file];
  const source = parts.map(part => fs.readFileSync(path.join(pluginDir,'lib',part+'.js'),'utf8').trimEnd()).join('\n\n');
  if (start<0 || end<=start || !source.startsWith(marker) || nextCore.lastIndexOf(marker)!==start) throw Error('Invalid section '+file);
  new Function(source);
  nextCore = nextCore.slice(0,start) + source.split(/\r?\n/).join(eol) + eol + eol + nextCore.slice(end);
}
new Function(nextCore);
const changed = nextCore !== core;
if (process.argv.includes('--check')) {
  if (changed) throw new Error('lib/core.js out of sync with module sources — run node scripts/build-core.cjs');
} else if (changed) {
  fs.writeFileSync(corePath, nextCore, 'utf8');
}
console.log(JSON.stringify({ ok: true, changed, directorChars: director.length }));
