'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const assert = require('node:assert/strict');

const read = name => fs.readFileSync(path.join(__dirname, '../plugin', name), 'utf8');
const ctx = { console, TextEncoder, TextDecoder, Buffer };
ctx.window = ctx;
vm.runInNewContext(read('lib/maps.js'), ctx);
vm.runInNewContext(read('lib/core.js'), ctx);

const {
  WORKBENCH_MAPS,
  WorkbenchGeometry: G,
  WorkbenchValidate: V,
  WorkbenchTerrain: T,
  WorkbenchNextGen: N,
  MapGlbExporter: GLB,
  LevelPipeline: L,
} = ctx;

// 1. All 5 built-in maps must remain 100% valid and regress-free
for (const [key, map] of Object.entries(WORKBENCH_MAPS)) {
  const val = V.validate(map);
  assert.equal(val.errors.length, 0, `Built-in map ${key} has errors: ${JSON.stringify(val.errors)}`);
  const evErrs = G.validateTriggerRules(map);
  assert.equal(evErrs.length, 0, `Built-in map ${key} has event errors: ${JSON.stringify(evErrs)}`);
}
console.log('1. All 5 built-in maps validated cleanly');

// 2. Three distinct next-gen map archetypes from blank briefs + seed diversity
const briefs = [
  ['forest_valley', '自然森林溪谷 斜俯视 ARPG 关卡'],
  ['winding_cave', '包含曲折洞穴和高低差的地下关卡'],
  ['narrative_courtyard', '带庭院及室内建筑的暗黑剧情关卡'],
];
const generated = {};
for (const [expectedType, brief] of briefs) {
  const r1 = L.buildOfflineDraftFromBrief(brief, { seed: 101 });
  const r2 = L.buildOfflineDraftFromBrief(brief, { seed: 909 });
  assert.equal(r1.archetype, expectedType, `Expected ${expectedType} for ${brief}`);
  assert.equal(r1.validation.errors.length, 0, `${expectedType} validation errors: ${JSON.stringify(r1.validation.errors)}`);
  assert.equal(r1.eventErrors.length, 0, `${expectedType} event errors: ${JSON.stringify(r1.eventErrors)}`);
  assert.notEqual(JSON.stringify(r1.data.terrain), JSON.stringify(r2.data.terrain), `${expectedType} seed must alter terrain geometry`);
  assert(r1.data.terrain.surfaces.length >= 1, `${expectedType} must have terrain surfaces`);
  assert(r1.data.art.length >= 3, `${expectedType} must have procedural art`);
  assert(r1.data.vfx.length >= 2, `${expectedType} must have real-time VFX`);
  assert(r1.data.storyNodes.length >= 3, `${expectedType} must have story nodes`);
  assert(r1.data.cutscenes.length >= 1, `${expectedType} must have cutscenes`);
  // GLB export must include terrain meshes cleanly
  const glbRes = GLB.buildGlbFromMap(r1.data);
  assert(glbRes?.bytes && glbRes.bytes.byteLength > 1000, `${expectedType} GLB must build`);
  generated[expectedType] = r1.data;
}
console.log('2. All 3 next-gen archetypes generated, validated, seed-varied & GLB-exported');

// 3. Multi-layer terrain surface sampling (bridge over creek + cave bridge over abyss + elevation editing)
const forest = generated.forest_valley;
const bridge = forest.terrain.surfaces.find(s => s.id === 'ts_creek_bridge');
const bCx = (bridge.mesh.vertices[0][0] + bridge.mesh.vertices[2][0]) * 0.5;
const bCz = (bridge.mesh.vertices[0][2] + bridge.mesh.vertices[3][2]) * 0.5;
const onBridge = T.sampleSurfaceAt(forest, bCx, bCz, 1.4);
assert(onBridge && onBridge.walkable && onBridge.surfaceId === 'ts_creek_bridge' && onBridge.y > 1.2, `Expected bridge surface, got ${JSON.stringify(onBridge)}`);
const inCreek = T.sampleSurfaceAt(forest, bCx, bCz, -0.6);
assert(inCreek && inCreek.surfaceId === 'ts_valley_floor' && inCreek.y < 0.2, `Expected lower creekbed surface, got ${JSON.stringify(inCreek)}`);
const colliders = T.buildTerrainColliders(forest, 0.5);
assert(colliders.length > 0, 'Terrain cliff colliders must be generated');

// Terrain edit + automatic regrounding
const beforeArtY = forest.art.find(a => a.id === 'art_shrine_altar').position[2];
const editRes = T.applyTerrainEdit(forest, { type: 'sculpt_elevation', id: 'ts_valley_floor', at: [49, 17], radius: 6, delta: 1.2 });
assert(editRes.ok);
const afterArtY = forest.art.find(a => a.id === 'art_shrine_altar').position[2];
assert(afterArtY > beforeArtY + 0.5, `Shrine altar should reground after sculpt (${beforeArtY} -> ${afterArtY})`);
console.log('3. Multi-layer terrain sampling, colliders & terrain sculpt auto-reground passed');

// 4. Cutscene sequencer interpolation & idempotent skip signal commit
const cs = forest.cutscenes[0];
const midEval = N.evaluateCutsceneAt(cs, 2.6);
assert(midEval.camera && midEval.subtitle && midEval.vfxStates.some(v => v.targetId === 'vfx_shrine_circle' && v.active));
const fired = new Set();
const skipSigs = N.collectCutsceneSignals(cs, 0.5, cs.duration, fired, { isSkip: true });
assert.equal(skipSigs.length, 1);
skipSigs.forEach(s => fired.add(s.trackIndex));
const skipAgain = N.collectCutsceneSignals(cs, 0.5, cs.duration, fired, { isSkip: true });
assert.equal(skipAgain.length, 0, 'Skipped signals must never fire twice');
console.log('4. Cutscene interpolation & idempotent skip passed');

// 5. Story node review invalidation on map patch (approved -> needs_recheck)
const courtyard = generated.narrative_courtyard;
const patched1 = G.applyAiPatch(courtyard, {
  upsertStoryNodes: [{ id: 'sn_courtyard_fight', review: { status: 'approved', memo: 'Reviewed OK' } }],
}, { autoSnap: false }).data;
assert.equal(patched1.storyNodes.find(n => n.id === 'sn_courtyard_fight').review.status, 'approved');
// Editing an enemy inside sn_courtyard_fight must flip approved -> needs_recheck!
const patched2 = G.applyAiPatch(patched1, {
  upsertEnemies: [{ id: 'e_court_guard_1', hp: 150 }],
}, { autoSnap: false }).data;
assert.equal(patched2.storyNodes.find(n => n.id === 'sn_courtyard_fight').review.status, 'needs_recheck');
// Unrelated node must stay pending
assert.equal(patched2.storyNodes.find(n => n.id === 'sn_approach').review.status, 'pending');
console.log('5. Story node review invalidation on related patch passed');

// 6. Safety validation rejects arbitrary JS/script fields and excessive particle budgets
const unsafeMap = JSON.parse(JSON.stringify(courtyard));
unsafeMap.art.push({ id: 'art_bad', kind: 'prop', position: [5, 5, 0], code: 'alert(1)' });
unsafeMap.vfx.push({ id: 'vfx_huge', kind: 'particles', position: [5, 5, 0], count: 9999 });
const badVal = V.validate(unsafeMap);
assert(badVal.errors.some(e => e.code === 'art-unsafe-code'), 'Must reject unsafe code in art');
assert(badVal.errors.some(e => e.code === 'vfx-particle-limit'), 'Must reject excessive particle count');
console.log('6. Procedural art/VFX safety & budget validation passed');

console.log('ALL NEXTGEN CORE TESTS PASSED!');
