# 室内外空间语义强制规范（暗黑式关卡双向校验契约）

## 速查清单（必读硬约束）

先按原文的叙述对象、动作、否定与转折判断玩家实际经过何处，区分远景、拒绝项和真正场景。用 semanticClassification.spaceSegments 提交有序数组，每段写 id、label、semantics、rationale。花园庭院可为露天地形，也可为有顶温室。封闭矿井用室内空间，露天采坑用自由地形。词表只提供候选，明确语义计划优先。用同一 id 在 meta.spacePlan.segments 绑定真实 spaceId，禁止省去计划段或改换空间类型。

- **双向铁律**：森林/山谷/峡谷/河岸/荒野/露天遗迹/户外道路战斗区必须用自由地块 `terrain.surfaces`(`walkable:true`)，严禁 Room（无顶 Room、`wallHeight:0`、隐藏墙、全开边 Room 均违规）。明确建筑内部（神殿内殿/神殿内部/主殿/地下室/地宫/封闭神殿）必须用真实 Room：`spaceType:"indoor"`、`roofCoverage:"covered"`、`wallHeight>0` 完整围墙、`objects` 中 `kind:"roof"`（或上层楼板）覆盖 ≥60% 且 `baseHeight` ≥ 门高。室内段绑地形面、户外段绑 Room 均报硬错误。
- **绑定真实空间 ID**：在 `meta.spacePlan.segments` 按流程顺序写 `[{"id":"seg_forest","label":"森林","semantics":"outdoor_terrain","spaceId":"ts_forest"},{"id":"seg_temple","label":"神殿内殿","semantics":"indoor_room","spaceId":"r_temple"}]`（spaceId 必须是该段真实 `terrain.surfaces[].id` 或 `rooms[].id`）。meta.spacePlan.segments 非空时以它为准，否则看 meta.designIntent.spaceSemantics.segments；有 segments 时每段都要有 spaceId。
- **接缝可达硬校验**：相邻段在统一多层寻路下必须连通。门 doors 中点落在 Room 边线上（容差 0.08m，floorId 匹配）、width≥1.8、可开启（initial:open 或有玩家可达开门规则）；地形面延伸到门槛，室外地面高差 ≤0.45m；屋顶 baseHeight ≥ 门高不挡门洞。
- **硬错误码**：space-segment-unbound(spaceId 未填)、space-segment-id-unknown(ID 不存在)、space-outdoor-uses-room(户外用 Room)、space-indoor-not-room(室内绑地形被吞)、indoor-segment-missing-room(声明室内但无 indoor Room)、space-indoor-room-type/roof/noroof/wallless/all-open、space-seam-indoor-outdoor-unreachable/space-seam-unreachable(接缝不连通)。
- **修复原则**：只改报错区域/字段（违规 Room 区域改 terrain.surfaces、补缺失室内 Room+roof+door、补 meta.spacePlan.spaceId 或门洞几何），用 apply_patch 局部修补，不推翻整张地图，修后 validate_and_analyze 验证 0 硬错误。
- **兼容**：未声明 meta.spacePlan 且 meta.designIntent.spaceSemantics 无 segments 的旧地图不触发段绑定硬校验、不自动重构（名字像户外的 Room 仅非阻断警告 outdoor-room-name-suspect）；特例可设 `meta.allowOutdoorRooms:true`。

## 1. 双向硬规则

1. **户外流程必须用自由地块 `terrain.surfaces`（`walkable: true`）**：
   - 适用对象：森林、树林、山谷、峡谷、河岸、溪流、荒野、荒原、露天遗迹、露天废墟、自然道路与户外战斗/剧情区域，以及连接村庄与野外建筑的自然地貌。
   - **严禁用 `rooms` 替代**：包括 `spaceType:"outdoor"` 的 Room、`spaceType:"semi_outdoor"` 的大片场地，也不允许通过设 `roofCoverage:"open"`（无顶 Room）、`wallHeight:0`、隐藏墙、`openEdges`/`edgeOverrides` 全开等方式绕过规则。
   - 庭院、露天天井、阳台、门廊等有建筑归属的半室外/室外建筑构件可以按 `architectural-grammar.md` 用 Room（`spaceType:"outdoor"/"semi_outdoor"`），但它们不能冒充一整段森林/峡谷野外流程。地图标题/语义明确是森林/峡谷流程时以自由地块为准。
2. **明确的室内建筑空间必须用真实 Room（不能被地形吞掉，也不能被漏掉）**：
   - 适用对象：神殿内殿、神殿/神庙/圣殿内部、主殿/正殿/大殿、城堡内部、室内大厅、地下室、地下大厅、地宫、地牢、密室、封闭神殿。
   - 必须用 `rooms[]` 中 `spaceType:"indoor"` 的房间表示；不能只画一大块 `terrain.surfaces` 就算“神殿内部”（即使地形上有几根柱子，没有顶盖和墙体围合也不是室内 Room）。`spaceType:"outdoor"` 的 Room 也不能冒充室内。
   - 室内 Room 结构要求：
     - `spaceType: "indoor"`，`roofCoverage: "covered"`（特殊半顶室内最多 `"partial"`，新空间段绑定要求 `covered`）。
     - 屋顶几何真实存在：在 `objects[]` 放置 `{ "kind":"roof", "floorId":"1F", "baseHeight":<净高>, "height":0.3, "solid":true, "points":[[...]...] }` 覆盖室内多边形（或有上层楼板覆盖 ≥60%，校验要求 `resolveRoomCover().ratio >= 0.45`，新图请做到 1.0 全覆盖）。
     - 实体围墙：`wallHeight` > 0（用楼层高或显式如 `4.2`），不得 `wallless`、不得四边全开。出入口通过 `doors[]`（推荐）或个别 `openEdges` 开口衔接。
3. **设计阶段每段流程必须绑定真实空间 ID，并检查接缝可达**：
   - 在 `plan_design_intent` 阶段，Agent 根据 brief 自行识别每段空间的室内外属性（工具返回 `spaceSemantics.segments` 与 `spatialProgram`），不需要用户额外叮嘱“请使用自由地块”。
   - 建图时把段绑定写进地图 `meta.spacePlan.segments`（推荐，优先级最高；或直接把 `spaceId` 填进 `meta.designIntent.spaceSemantics.segments`）：

```json
"meta": {
  "spacePlan": {
    "indoorOutdoorMix": true,
    "segments": [
      { "id": "seg_forest", "label": "森林", "semantics": "outdoor_terrain", "spaceId": "ts_forest" },
      { "id": "seg_canyon", "label": "峡谷", "semantics": "outdoor_terrain", "spaceId": "ts_canyon" },
      { "id": "seg_temple", "label": "古代神殿内殿", "semantics": "indoor_room", "spaceId": "r_temple_sanctum" }
    ]
  }
}
```

   - `spaceId` 必须是地图里**真实存在**的 `terrain.surfaces[].id`（当 `semantics` 为 `outdoor_terrain`）或 `rooms[].id`（当 `semantics` 为 `indoor_room`）。
   - `meta.spacePlan.segments` 非空时以它为准；否则使用 `meta.designIntent.spaceSemantics.segments`。两者有 segments 时就开启严格硬校验。
   - 旧地图（两者都没有）**保持兼容**：不触发段绑定硬错误，不自动重构存量几何；仅对名字像自然户外却用 Room 的房间给出非阻断警告 `outdoor-room-name-suspect`。如确为建筑庭院特例，可设 `meta.allowOutdoorRooms: true` 显式豁免。

## 2. 室内外接缝连续拼接规范（共用寻路/碰撞/触发/NPC 行为）

1. **门洞与边界对齐**：在 Room 外墙上放 `doors[]`：
   - `points` 是 `[ [x1,z1], [x2,z2] ]` 两端点，中点必须落在该 Room 的边线上（容差 0.08m），`floorId` 等于该 Room 的 `floorId`，`width` ≥ 1.8m（建议 2.4–3.0m 便于 NPC 与玩家同行通过）。
   - 门默认 `initial: "open"`；若门需要锁钥/机关开启，必须存在玩家可达的开启规则（`links` 或 `events` 的 `set_door`），否则既触发 `door-closed-unlinked` 硬警告，也会让 `space-seam-*-unreachable` 在检查可通行性时报错或要求修复路径。
2. **室外地面延伸到门槛**：让 `terrain.surfaces` 多边形覆盖到 Room 门口外侧（允许地形面延伸到 Room 墙外甚至门口内侧边缘——`sampleUnifiedGround` 对同一高度层（差 <0.22m）会合并房间地面与地形层），确保门外 `0.72m` 处（导航门侧节点位置）有连续可行走地面。
3. **高差与净空**：室内外两侧地面高差必须 ≤ `0.45m`（玩家 `stepHeight` 内），更大高差请用缓坡 `terrain.surfaces`（`kind:"slope"`）、楼梯 `stairs[]` 或坡道衔接；门口上方净空 ≥ `2.2m`（Room `ceilingHeight`/屋顶 `baseHeight` 高于门高，门 `height` 如 `3.0` 且屋顶 `baseHeight` ≥ `3.0` 以免顶盖挡住门洞上半部——**门的碰撞/净空以 `resolveDoorClearHeight` 与屋顶底面 `baseHeight` 为准，屋顶 `baseHeight` 请设为室内净高如 `3.6`–`4.2`，不要压到门洞**）。
4. **主线与触发连续**：`routes[kind="main"]` 依次穿过各段空间内部与门口（不要跨实墙拉直线）；触发器 `enter_zone` 可以绑房间 id 或地形面 id；NPC 的 `routePoints` 可直接横跨室外地形与室内房间（多层统一 A* 自动通过门洞进出）。
5. **接缝硬校验**：校验器使用 `WorkbenchSpatial.findUnifiedMultiLayerNavPath` 在每对相邻段真实代表点之间做包含墙体、关闭门（及可开启门候选）、地形地面与坡度的寻路：
   - 不可达时报 `space-seam-indoor-outdoor-unreachable`（室内外接缝）或 `space-seam-unreachable`（同类型段接缝），并明确指出是哪两个 `spaceId` 之间断裂及修复方法。
   - 绑定错误会报：`space-segment-unbound`（未写 `spaceId`）、`space-segment-id-unknown`（ID 不存在）、`space-outdoor-uses-room`（户外段绑了 Room）、`space-outdoor-surface-unwalkable`、`space-indoor-not-room`（室内段绑了地形面，室内被吞）、`space-indoor-room-type`（室内段绑了非 indoor Room）、`space-indoor-room-roof` / `space-indoor-room-noroof`（没顶）、`space-indoor-room-wallless` / `space-indoor-room-all-open`（没墙/全开绕过）、`space-segment-no-walkable-ground`。

## 3. 最小可运行混合拼接示例（森林自由地块 → 神殿内殿 Room）

```json
{
  "floors": [{ "id": "1F", "name": "1F", "elevation": 0, "height": 4.5 }],
  "terrain": {
    "surfaces": [
      {
        "id": "ts_forest", "name": "黑松林", "kind": "ground", "floorId": "1F", "walkable": true, "solid": true, "layer": 0,
        "borderStyle": "open", "elevation": 0, "maxSlopeDeg": 32,
        "points": [[-18, -12], [2, -12], [2, 12], [-18, 12]],
        "material": { "color": "#5c7450" }
      }
    ]
  },
  "rooms": [
    {
      "id": "r_sanctum", "name": "古代神殿内殿", "floorId": "1F", "status": "planned",
      "spaceType": "indoor", "roofCoverage": "covered", "wallHeight": 4.0, "ceilingHeight": 3.8,
      "points": [[2, -7], [14, -7], [14, 7], [2, 7]]
    }
  ],
  "doors": [
    { "id": "d_sanctum_gate", "name": "神殿正门", "floorId": "1F", "width": 2.8, "height": 3.2, "initial": "open", "points": [[2, -1.4], [2, 1.4]] }
  ],
  "objects": [
    { "id": "o_sanctum_roof", "name": "神殿屋顶", "kind": "roof", "floorId": "1F", "solid": true, "baseHeight": 3.8, "height": 0.4, "points": [[2, -7], [14, -7], [14, 7], [2, 7]] }
  ],
  "routes": [{ "id": "rt_main", "name": "森林至内殿主线", "kind": "main", "floorId": "1F", "points": [[-14, 0, 0], [0, 0, 0], [2, 0, 0], [8, 0, 0]] }]
}
```
注意上例地形面 `ts_forest` 东边界 `x=2` 正好贴在神殿西墙 `x=2` 门口外侧（门槛两侧都有地面），门 `d_sanctum_gate` 中点 `[2, 0]` 精确落在房间西边上，屋顶 `baseHeight: 3.8` 高于门高 `3.2` 不挡门洞。若再加峡谷段，可用第二块 `terrain.surfaces`（`kind:"slope"` 或不同 elevation 的 `ground`）与森林地块相邻搭接（共用边、开放边或 `borderStyle:"open"` 边缘连续，使导航格点跨面连通）。

## 4. 离线生成器与 Agent 工具链行为

- `plan_design_intent`：返回并持久化 `designIntent.spaceSemantics`（含解析出的 `segments` 与 `hardRule`），同时自动附带本文件（`references/indoor-outdoor-space-semantics.md`）与 `craft/natural-terrain.md` 供精读。
- `buildGenerationPrompt` / `buildCoDesignPrompt` / `spatialProgram`：包含双向空间硬规则与 `meta.spacePlan` 写法。
- 离线生成器（`composeProceduralLevelFromBrief`）：对“森林/峡谷/荒野/河岸 + 进入神殿/内殿”类需求，按解析出的空间段生成多段自由地块与室内神殿 Room（含屋顶几何、门、平齐地面），自动生成 `meta.spacePlan.segments` 绑定真实 `spaceId` 与对应 `storyNodes`，并通过接缝寻路自检。
- 返修提示（`buildRepairPrompt` / `validate_and_analyze`）：返回 `preflight`（含 `fieldErrors[].correctExample` 与 `surgicalPatch`），要求**只改出错字段/对应区域**，不要推翻重建整张地图。
