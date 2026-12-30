'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const args = process.argv.slice(2);
if (args.some(arg => arg.startsWith('--') && arg !== '--check') || args.filter(arg => !arg.startsWith('--')).length > 1) throw new Error('Usage: node sync_manual_bundle.cjs [pluginDir] [--check]');
const pluginDir = args.find(arg => !arg.startsWith('--')) || __dirname;
const mainPath = path.join(pluginDir, 'main.js');
const manifest = JSON.parse(fs.readFileSync(path.join(pluginDir, 'ghost.json'), 'utf8'));
const unit = manifest.manual?.items?.find(item => item.name === 'level-design');
if (unit?.dir !== 'manual/level-design') throw new Error('Unexpected level-design manual declaration');
const manualDir = path.join(pluginDir, unit.dir);
const files = Object.create(null);

function collect(dir, relative = '') {
  if (!fs.lstatSync(dir).isDirectory()) throw new Error('Manual directory must not be a symlink: ' + dir);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((left, right) => left.name.localeCompare(right.name, 'en'))) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(entry.name)) throw new Error('Invalid manual path: ' + entry.name);
    const next = path.join(dir, entry.name);
    const child = relative + entry.name;
    if (entry.isDirectory()) {
      collect(next, child + '/');
    } else {
      if (!entry.isFile() || !child.endsWith('.md')) throw new Error('Unexpected manual resource: ' + child);
      const bytes = fs.readFileSync(next);
      if (bytes.length > 65536 || bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))) throw new Error('Invalid Markdown bytes: ' + child);
      const content = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (!bytes.equals(Buffer.from(content, 'utf8'))) throw new Error('Markdown UTF-8 roundtrip failed: ' + child);
      files[unit.name + '/' + child] = { content, sha256: createHash('sha256').update(bytes).digest('hex') };
    }
  }
}

collect(manualDir);
if (!files['level-design/MANUAL.md']) throw new Error('Missing manual entry');
const start = '/* === Workbench manual archive (generated) === */';
const end = '/* === End Workbench manual archive === */';
const htmlStart = '/* === Workbench HTML runtime bundle (generated) === */';
const htmlEnd = '/* === End Workbench HTML runtime bundle === */';
const main = fs.readFileSync(mainPath, 'utf8');
function uniqueLineMarker(text, marker) {
  const offset = text.indexOf(marker);
  if (offset < 0 || (offset > 0 && text[offset - 1] !== '\n') || text.indexOf(marker, offset + marker.length) !== -1) throw new Error('Missing or duplicate bundle marker: ' + marker);
  return offset;
}
const mapsHeader = uniqueLineMarker(main, '/* === maps.js === */');
const mapPrefix = 'window.WORKBENCH_MAPS=';
const mapAt = uniqueLineMarker(main, mapPrefix);
const coreMarker = '/* === map-geometry.js === */';
const coreAt = uniqueLineMarker(main, coreMarker);
const upstreamAt = uniqueLineMarker(main, '/* Verbatim Awesome Gamedev Agent Skills archive');
const beginAt = uniqueLineMarker(main, start);
const endAt = uniqueLineMarker(main, end);
const htmlBeginAt = main.indexOf(htmlStart);
const htmlEndAt = main.indexOf(htmlEnd);
const brainAt = uniqueLineMarker(main, '/* === brain-entry.js === */');
if (!(mapsHeader < mapAt && mapAt < coreAt && coreAt < upstreamAt && upstreamAt < beginAt && beginAt < endAt && endAt < brainAt)) throw new Error('Bundle marker order invalid');
const maps = fs.readFileSync(path.join(pluginDir, 'lib/maps.js'), 'utf8');
const sourceMapAt = uniqueLineMarker(maps, mapPrefix);
const mapBody = maps.slice(sourceMapAt).split(/\r?\n/)[0];
if (!mapBody.endsWith(';') || !JSON.parse(mapBody.slice(mapPrefix.length, -1)) || maps.slice(sourceMapAt + mapBody.length).trim()) throw new Error('Invalid single map registry source');
const mapEnd = main.indexOf('\n', mapAt);
if (mapEnd < 0 || mapEnd >= coreAt) throw new Error('Map registry body is not a single line');
const currentMapBody = main.slice(mapAt, mapEnd).replace(/\r$/, '');
const core = fs.readFileSync(path.join(pluginDir, 'lib/core.js'), 'utf8');
if (uniqueLineMarker(core, coreMarker) !== 0) throw new Error('Core source must start with map-geometry marker');
const threeJs = fs.readFileSync(path.join(pluginDir, 'vendor/three.min.js'), 'utf8');
const artVfxJs = fs.readFileSync(path.join(pluginDir, 'lib/procedural-art-vfx.js'), 'utf8');
const view3dJs = fs.readFileSync(path.join(pluginDir, 'lib/workbench-3d.js'), 'utf8');
const htmlExporterJs = fs.readFileSync(path.join(pluginDir, 'lib/html-exporter.js'), 'utf8');
const archive = JSON.stringify({ files }).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const generated = [start, '(function (root) { root.WORKBENCH_MANUAL_ARCHIVE = ' + archive + '; })(typeof window !== "undefined" ? window : globalThis);', end].join('\r\n');
const htmlPayload = JSON.stringify({ threeJs, coreJs: core, artVfxJs, view3dJs })
  .replace(/\u2028/g, '\\u2028')
  .replace(/\u2029/g, '\\u2029')
  .replace(/\/\*/g, '\\u002f*');
const generatedHtml = [
  htmlStart,
  htmlExporterJs.trimEnd(),
  '(function (root) { root.WORKBENCH_HTML_RUNTIME = ' + htmlPayload + '; })(typeof window !== "undefined" ? window : globalThis);',
  htmlEnd,
].join('\r\n');
const actual = main.slice(beginAt, endAt + end.length);
const hasHtmlBlock = htmlBeginAt > endAt && htmlEndAt > htmlBeginAt && htmlEndAt < brainAt;
const actualHtml = hasHtmlBlock ? main.slice(htmlBeginAt, htmlEndAt + htmlEnd.length) : '';
const mapsOk = currentMapBody === mapBody;
const coreOk = main.slice(coreAt, upstreamAt) === core.trimEnd() + '\n\n';
const manualOk = actual === generated;
const htmlRuntimeOk = hasHtmlBlock && actualHtml === generatedHtml;
const betweenEndAndBrain = hasHtmlBlock
  ? main.slice(endAt + end.length, htmlBeginAt) + generatedHtml + main.slice(htmlEndAt + htmlEnd.length)
  : '\r\n\r\n' + generatedHtml + '\r\n\r\n' + main.slice(brainAt);
const rebuilt = main.slice(0, mapAt) + mapBody + main.slice(mapAt + currentMapBody.length, coreAt) + core.trimEnd() + '\n\n' + main.slice(upstreamAt, beginAt) + generated + betweenEndAndBrain;
if (args.includes('--check')) {
  if (!mapsOk || !coreOk || !manualOk || !htmlRuntimeOk || rebuilt !== main) throw new Error('Embedded resources out of sync: ' + JSON.stringify({ mapsOk, coreOk, manualOk, htmlRuntimeOk }));
} else if (rebuilt !== main) {
  fs.writeFileSync(mainPath, rebuilt, 'utf8');
}
console.log(JSON.stringify({ files: Object.keys(files).length, characters: Object.values(files).reduce((total, file) => total + file.content.length, 0), mapsOk: rebuilt.includes(mapBody), coreOk: rebuilt.includes(core.trimEnd() + '\n\n'), manualOk: rebuilt.includes(generated), htmlRuntimeOk: rebuilt.includes(generatedHtml), parity: true, changed: rebuilt !== main, checkOnly: args.includes('--check') }));
