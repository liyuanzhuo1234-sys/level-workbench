# Craft Module: Interactive Narrative, Quest Flows & Real-Time Cutscenes

Load when designing story beats, quest progression nodes, in-world real-time cutscenes, camera handoffs, planner review checklists, or linear vs. branching narrative stages.

## 1. Provenance & Evidence Scope
- **Abstract / metadata scope**:
  - Harrison Pink, *GDC 2024: The View from Above: Designing Compelling Quests for Diablo IV* (official GDC Vault abstract & metadata: balancing worldbuilding with personal, emotionally legible quest beats from an isometric camera).
- **Upstream & local modules paired**: `camera-systems`, `craft/quest-and-pacing.md`, `craft/environmental-storytelling.md`, `craft/visual-guidance.md`.

## 2. Story Flows Are Reactive Graphs, Not Fixed Timelines
- Players move at different speeds, linger to inspect props, or take side branches. Never hardcode absolute wall-clock timers for quest beats.
- Model progression via `data.storyNodes[]`:
  - `id`, `step`, `title`, `kind` (`intro`|`explore`|`combat`|`interact`|`dialogue`|`boss`|`cutscene`|`branch`|`finale`), `branch` (`main`|`side`), `description`, `position: [x, z, y]`, `roomId` or `surfaceId`, `triggerRadius`, `prereqs: [nodeId,...]`, `linearLock` (true only when design intent requires strict linear gating), `objectives[]` (`enter_zone`, `kill_enemies`, `activate_trigger`, `complete_cutscene`), `cutsceneId`, `onEnterActions[]`, `onCompleteActions[]`.
- **Two distinct test modes**:
  - *Continuous play* (`startStoryFromStart()` or `startStoryFromNode(id)`): marks earlier prereqs complete so designers can test from any mid-story node seamlessly through subsequent nodes.
  - *Single-node preview* (`previewStoryNode(id)`): isolates evaluation to the selected node without accidentally triggering downstream beats.

## 3. Unified Real-Time Cutscene Sequencer (`data.cutscenes[]`)
Cutscenes execute directly inside the live 3D level—referencing real map entities, terrain, procedural art, and VFX by stable ID (never separate videos or disconnected scripts):
- **Core fields**: `id`, `name`, `duration` (`0 < s <= 300`), `skippable: true|false`, `once: true|false`, `returnControl: true`, `tracks[]`.
- **Supported tracks**:
  - `camera`: `keyframes: [{ t, pos: [x, z, y], lookAt: [x, z, y], fov, ease: "linear"|"easeInOut"|"easeIn"|"easeOut"|"step", cut?: true }]`
  - `entity_transform`: `{ targetId: "player"|enemyId|artId, keyframes: [{ t, pos, rotY, scale, action, ease }] }`
  - `vfx`: `{ targetId: vfxId, t, endT, action: "start"|"stop"|"burst" }`
  - `light`: `{ targetId: artId, keyframes: [{ t, intensity, color, ease }] }`
  - `subtitle`: `{ t, endT, speaker, text, mood: "normal"|"alert" }`
  - `signal`: `{ t, onceOnSkip: true, actions: [...] }` (unified event actions: `set_door`, `set_object_state`, `spawn_npc`, `alert_npc`, `set_vfx`, `complete_node`, `show_message`, etc.)

## 4. Idempotent Skip & Control-Handoff Discipline (Hard Rule)
- Skipping a cutscene (`Space` / `Esc` / button) MUST:
  1. Execute every unfired `signal` track with `onceOnSkip !== false` **exactly once** so doors open, bosses spawn/alert, and VFX ignite cleanly.
  2. Never duplicate rewards, double-spawn enemies, or leave `cutscene.active === true`.
  3. Immediately restore player control in whichever view (`first_person` or `isometric_arpg`) was active before the cutscene, with smooth camera continuity.
- Editor preview (`previewOnly: true`) plays, pauses, scrubs, and stops without mutating permanent playtest completion flags.

## 5. Planner Review Lifecycle & Auto-Invalidation
- Each `storyNodes[].review` stores `{ status: "pending"|"approved"|"needs_revision"|"needs_recheck", memo, updatedAt, fingerprint }`.
- Whenever an edit (`apply_patch` or interactive terrain/entity edit) modifies terrain, rooms, enemies, objects, art, VFX, or cutscenes affecting an `approved` node's fingerprint, `WorkbenchNextGen.invalidateAffectedStoryReviews` automatically transitions it to `needs_recheck` so stale approvals never hide regressions.
## 6. 主动视觉编排与需求表（Story Cutscene Feedback Loop）

剧情演出要与任务节点和触发器闭环，而不是孤立的镜头片段：

- **`cutsceneId` 不自动播放**：`storyNodes[].cutsceneId` 在 3D 运行时只是关联字段，进入节点不会自动播放；必须在 `onEnterActions` 里显式写 `{ type: "play_cutscene", cutsceneId }`（`composeArtVfxForMap` 会自动补齐这一动作）。
- **四类演出职责**：封印解除、NPC 施法、关键道具出现、环境变化归 `story_performance`；区域解锁与机关启动的短促反馈归 `gameplay_feedback`；安静对话或纯探索观景段落不强制加爆发法阵，但可保留克制的运镜与字幕。
- **轨道与动作绑定**：视觉占位必须同时用 `type: "vfx"` 轨道（`t` / `endT`，在编辑器 `previewOnly` 预览与正式试玩中都生效）和末尾 `signal` 轨道（`onceOnSkip: true` 内放 `set_vfx active:false` 或 `set_art_visible`，保证正式播放跳过与正常结束收敛到同一状态）。关键道具显现道具可预先 `visible: false`，由 `signal` 或 `onEnterActions` 的 `set_art_visible visible:true` 点亮；纯预览模式跳过 signal 以保护试玩状态。
- **时长与需求表**：被演出轨道覆盖的条目在需求表中 `durationSec.estimated = false`（取轨道窗口或 `duration`），而跨节点持续的状态光效用 `estimated = true` 并写明动态原因。每条需求支持「▶ 预览演出」（`playCutscene(id, { previewOnly: true, force: true })`）直接审查意图与节奏。字段与预算契约见 `references/art-vfx-orchestration.md`。


## 对白与主线指引

收到流程先用 flowSource 独立保存原文要求，再生成 meta.flowManifest 和事件。flowSource.text 必须按文档顺序逐字保留所有对白原句及重复出现次数。逐句核对原文覆盖，查看 sourceCoverage.uncovered 中的行号及字符范围。混合叙述中无法归属的内容须人工复核，禁止从已生成的清单反推原文。普通 HTML 默认排除原文和审查清单，保留实际台词。仅当用户明确要求内部调试保留原件时，同时设 includeDebugTools:true 和 includeFlowAudit:true。地图 JSON 仍含原文。items 每项记录 id、kind、required。对白另给 verbatimLines、已指定的 triggerType 和 sourceId。不要从成品反推原文。预检只证明静态连接。实际触发后调用 view3d.getFlowPlayback()，交给 validate_and_analyze 的 flowPlayback。核对 flowAudit.status 和 pending，只有 verified 代表提交的需求和实播记录一致。无清单、无原件、调试预览或未播完都不能声明完整。

完整流程或原话须先逐项提取到 meta.flowManifest.items[]，每项 {id,kind:interaction|dialogue|cutscene|state_change|beat,summary,status:"implemented",bindings:{eventIds,dialogueIds,cutsceneIds,storyNodeIds,actionIds}}，只填写相关真实 ID 数组。对白逐句保留 verbatimLines:[{speaker,text}]，禁止缩写漏句。用 dialogues:[{id,lines:[{speaker,speakerId?,text,durationSec?}],advanceMode:"duration"或"interact",walkAndTalk,onCompleteActions,nextDialogueId?}] 和 play_dialogue(dialogueId)，dialogue_complete.from=[对白ID]，目标 complete_dialogue(dialogueId)。无法实现标 status:"missing" + missingReason，列出 flowAudit.missingRequired。主线任务/剧情/交互主动编排 storyNodes(branch:"main",step,prereqs,position,objectives)，HTML 默认隐藏路线并开启 meta.questGuide 动态寻路虚线，每步 guideTargetId 指向实际交互物/NPC/门，retryTargetId 指向失败救援点。用 upsertDialogues/upsertStoryNodes 局部修补。

每个交互、对白、演出和状态变化分别登记。required 默认 true。interaction 绑定 interact 事件，dialogue 绑定 dialogueIds，演出绑定 cutsceneIds。每项原文与绑定序列按顺序、说话人与标点逐字比对。先保存原始清单，再生成运行时内容，禁止根据已生成的台词倒推清单。静态检查后试玩，每个必需事件核对 firedRules、dialogueHistory、任务状态和现场变化。

示例：{"id":"dlg_1","trigger":{"type":"interact","sourceId":"guard"},"lines":[{"speaker":"守卫","speakerId":"guard","text":"跟紧我。","durationSec":3}],"walkAndTalk":true,"advanceMode":"duration","onCompleteActions":[{"type":"set_door","targetId":"gate","state":"open"}]}。trigger 也可选 npc_arrived、enter_zone、node_enter 或省略后从事件 actions 调用 {"type":"play_dialogue","dialogueId":"dlg_1"}，不要重复绑定。interact 推进按 F；nextDialogueId 接下一段，禁止循环。

当需求提到 MMO、找路、任务文档或分段剧情，主动逐步设计可达目标。先定位玩家必须操作的机关，再把开门、过桥或护送目的地作为下一步。用 interact 或 activate_trigger 的 targetId，剧情用 position，跟随移动人物用 guideTargetId。失败补救用 retryTargetId。目标不可达时隐藏虚线，避免穿墙。主线完成后隐藏，侧线不抢导航；仅明确要求关闭时设 meta.questGuide:false。


## 常驻任务物件与提示特效

绞盘、祭坛、泉水等常驻机关必须有 objects 实体和 visual 模型。休眠或使用后用 states[].interactable:false 禁用交互，present 保持 true。只关闭提示特效，重新可用时设 interactable:true。仅确需移除的物件用 present:false。

例如绞盘的 states 为 [{"id":"idle","present":true,"interactable":false},{"id":"ready","present":true,"interactable":true}]。到达任务阶段用 set_object_state 切到 ready，交互后切回 idle。实测待机、可用、已用和重置四阶段，关掉特效时仍要能看见道具。移动轨迹和主线任务指引是两个独立的显示开关。
