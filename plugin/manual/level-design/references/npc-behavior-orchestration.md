# NPC 引导、跟随与护送行为编排规范（通用底层能力）

### 同一人多次出场

同一人的带路、跟随、交谈和过场轨道共用一个 NPC 编号。交谈事件的 `from`、任务的 `guideTargetId` 和台词的 `speakerId` 对应场上的角色。避免为了换站位再生成一个同名交谈对象。重生指令会回满血量。只需换行为时使用 `set_npc_behavior`。

同一角色有多次主线交谈时，每次使用独立的对白编号。节点用 `linearLock`、`prereqs` 和 `complete_dialogue` 关联。主线交谈即使设为 `repeatable: true`，也要先满足任务前提。在线性主线上，只能在该步骤尚未完成时重复交谈。支线和独立闲谈保留各自的触发条件。用 `require: all` 组合阶段前提时，纯前提区域所有状态都设为 `interactable: false`。

从节点开测时，图台根据前置节点的登场、移动和镜头终点恢复同伴。对于前置节点明确要求完成的对白，图台按实际顺序读取对白的 `onCompleteActions`、满足条件的 `dialogue_complete` 事件及 `nextDialogueId`。例如，向导在 1 米处交谈，结束后前往 10 米处。跳到下一次见面时，他会直接出现在 10 米处，等玩家按 F。若要自动续播下一段，请明确配置对白衔接。

中途开测不会补造按键记录、重播已完成对白、模拟全部战斗或还原任选分支。验证完整流程请从头试玩。预检出现 `interaction-npc-identity` 时，核对这些编号是否确实属于不同角色。

## 快速字段速查（Agent 建图速览）

- **实体与阵营**：所有 NPC 放 `enemies[]`（tier: normal，branch: main，center:[x,z]；室内写 roomId+floorId，户外地形写 surfaceId+floorId）。`faction`:`friendly`(友方，绝不追/打玩家、不进波次热力、不被普攻误伤、绑定 interact 事件可按 F 对话)/`neutral`/`hostile`(默认；有 behavior.mode 未写 faction 时默认 friendly)。
- **behavior.mode**：`idle`待命|`lead`带路(别名 guide)|`follow`跟随|`wait`定点等待|`escort`护送|`patrol`巡逻。行为切换必须由事件动作驱动，真正改变运行时 mode 与 aiState。
- **behavior 默认值**：speed(NPC.speed 或 3.2)、routePoints(点数组)、routeId(引用 routes[].id)、toPoint/toRoomId/toSurfaceId(终点/等待点)、followDistance(2.6)、followRange(12)、waitDistance(10，玩家超过则掉队停等)、resumeDistance(约0.7*waitDistance)、arriveRadius(1.2)、timeoutSec(0 不超时)、blockTimeoutSec(3，超过触发 npc_blocked)、lagTimeoutSec(0 无限等，>0 超时判失败)、onPlayerLag("wait"|"continue")、onUnreachable("wait" 原地重寻路|"fail")、damageable(护送默认 true 其余友方默认 false)、failOnDeath(护送默认 true)、failOnHpPercent(0 关闭，如 30 表低于30%判伤退)、nextMode(完成后自动切换下一模式)。
- **运行时 7 态 aiState**：`idle`待命/`moving`移动/`following`跟随/`waiting`等待(waitReason: player_lag/stay/point_wait)/`blocked`受阻(周期重寻路，通后自恢复)/`arrived`到达/`failed`失败(failedReason: npc_dead/injured/lag_timeout/timeout/unreachable)。
- **分段停留 stay**：路点写 `{ "point":[x,z], "stay":{ "durationSec":4, "message":"对话", "cutsceneId":"cs_id", "waitFor":{"ruleId":"ev_fix"}, "onArriveActions":[...], "nextMode":"follow" } }`。waitFor 键：ruleId/triggerId(事件已触发)、activatedId、objectId+state(或 objectState:{id,state})、nodeId。
- **新增触发器（写 events[]，from 为 NPC id 数组，actions 非空；默认一次，triggerConfig.repeatable:true 反复）**：`npc_arrived`(cfg: toPoint/radius/roomId/surfaceId/mode，NPC 实际到达才触发，玩家先到不算!)、`npc_follow_range_enter` 与 `npc_follow_range_leave`(cfg: distance)、`npc_behavior_complete`(cfg: mode)、`npc_blocked`(cfg: reason)、`npc_escort_failed` 与 `npc_behavior_failed`(cfg: reason)。
- **新增动作（写 actions[]）**：`{"type":"set_npc_behavior","targetId":"npc_id","mode":"follow","followDistance":2.5}`(可带 routePoints/routeId/toPoint/speed/waitDistance 覆盖)、`{"type":"start_npc_behavior","targetId":"npc_id"}`、`{"type":"pause_npc_behavior","targetId":"npc_id"}`、`{"type":"resume_npc_behavior","targetId":"npc_id"}`、`{"type":"damage_npc","targetId":"npc_id","damage":30}`。spawn_npc 可刷出/复活回满血。
- **任务节点真实状态判定**：storyNodes[].objectives 用 `{"type":"npc_arrived","npcId":"npc_id","point":[x,z],"radius":2}`、`{"type":"escort_complete","npcId":"npc_id"}`、`{"type":"npc_behavior_complete","npcId":"npc_id","mode":"lead"}`、`{"type":"npc_alive","npcId":"npc_id"}`；节点失败配 `failOnNpcFail` 与 `onFailActions`（恢复用 spawn_npc + set_npc_behavior 重启）。护送禁止只用 enter_zone 当完成目标。
- **口语→配置**：「带我过去」→lead+routePoints+waitDistance；「让他等我」→waitDistance/onPlayerLag:wait 或 pause/resume；「断桥停下修好机关再走」→路点 stay.waitFor{ruleId/objectId+state} 或到达 pause + 修机关 resume；「到遗迹改跟随」→enter_zone 事件 set_npc_behavior(mode:follow)；「保护到终点」→escort+escort_complete+failOnNpcFail+失败事件；「到祭坛播对话」→npc_arrived(toPoint 祭坛) 事件 show_message/play_cutscene。
- **禁忌**：禁止动作 `set_state`（机关用 set_object_state 带 targetId 与 obj.states 真实 state；门用 set_door 带 targetId 与 state）；friendly 不进 spawn_wave/kill_all。

## 0. 三条核心原则

1. **不另起独立移动系统**：所有 NPC（友方、中立、敌对）都放在 `enemies[]` 数组中，复用现有 `G.findNavPath` 多层 A* 寻路、`WorkbenchSpatial` 空间碰撞/地面高度查询与统一触发/事件管线。旧地图没有 `faction`/`behavior` 字段时，行为与旧版完全一致。
2. **用实际运行状态判定任务**：任务节点完成、剧情推进只看 NPC **真实位置、存活与行为状态**，绝不只看玩家是否跑进区域。玩家一个人提前跑到终点，护送不算完成。
3. **用系统目录与预检，不猜字段**：生成前先调 `plan_design_intent`，其返回中的 `capabilityCatalog`（直接从运行时校验规则生成）给出与需求相关的合法 `triggerType`、动作 `type`、必填参数与示例。预检报错时按 `fieldErrors[].correctExample` 与 `preflight.surgicalPatch` **只修出错字段**，不要重写整张地图。

## 1. 阵营 `faction`（挂在 `enemies[]` 元素上）

| 值 | 含义与运行时表现 |
|---|---|
| `friendly`（友方） | 不追击、不攻击玩家，不进 `stealth_sight` 警戒视锥，不被 `alert_npc` 惊动为敌意，不计入敌人波次（`kill_all`/`spawn_wave`/`clear_room` 统计与热力图/压力曲线 `enemyIds`），玩家普攻默认不伤及它，默认不提供“按 F 模拟击杀”（若被 `interact` 事件 `from` 引用则提供“按 F 对话/交互”）。 |
| `neutral`（中立） | 同样不主动追击/攻击玩家、不计入敌方波次与战斗热力、不触发敌意警戒；可作为护送或中立引导对象。 |
| `hostile`（敌对） | 默认阵营。沿用原有敌人逻辑：追击、攻击玩家、进波次与热力图。 |

**默认推断**：显式写 `faction` 时以它为准；未写 `faction` 但写了带合法 `mode`（或 `routePoints`/`routeId`）的 `behavior` 时，系统默认 `friendly`；两者都没写的旧实体默认 `hostile`。

## 2. 行为配置 `behavior`（挂在 `enemies[]` 元素上）与默认值

`behavior` 是一个 JSON 对象。未配置 `behavior` 的实体走旧版巡逻/警戒逻辑（`autoPatrol`、`move_npc`、`alert_npc` 等照旧）。

| 字段 | 类型 / 默认值 | 说明 |
|---|---|---|
| `mode` | `idle`（默认无路线时）/ `lead` / `follow` / `wait` / `escort` / `patrol` | 初始行为模式。`guide` 会自动归一化为 `lead`（带路）。`idle`=待命；`lead`=带路（沿路线走、玩家掉队则等）；`follow`=跟随玩家；`wait`=定点等待；`escort`=护送；`patrol`=巡逻（兼容旧逻辑）。 |
| `speed` | 正数，默认 `NPC.speed` 或 `3.2` | 移动速度 m/s。 |
| `routePoints` | 数组，默认 `[]` | 路线点列表。每项可为 `[x,z]`、`[x,z,y]` 或对象 `{ point:[x,z], stay:{...}, roomId?, surfaceId? }`。也接受别名 `route: [...]`。 |
| `routeId` | 字符串（`routes[].id`），默认无 | 引用已有 `routes` 中一条路线作为行进路线（无需重复抄坐标）。 |
| `toPoint` / `toRoomId` / `toSurfaceId` | 坐标 / 房间 id / 地形面 id，默认无 | 目标点（或终点、定点等待点）。若同时有 `routePoints`，目标点会追加为最后一个路点（距最后路点 >0.5m 时）。 |
| `followDistance` | 米，默认 `2.6` | `follow` 模式保持间距：玩家距离大于 `followDistance + 0.6` 时寻路追赶，进入间距内停下并朝向玩家。 |
| `followRange` | 米，默认 `12` | `npc_follow_range_enter` / `npc_follow_range_leave` 未指定 `triggerConfig.distance` 时的默认判定距离。 |
| `waitDistance` | 米，默认 `10` | 带路/护送掉队阈值：玩家与 NPC 距离 > `waitDistance` 时 NPC 停止前进进入 `waiting`（`waitReason:"player_lag"`）。 |
| `resumeDistance` | 米，默认 `max(2.2, waitDistance*0.7)` 且小于 `waitDistance` | 掉队后玩家回到此距离以内，NPC 自动继续带路/护送（`moving`）。 |
| `arriveRadius` | 米，默认 `1.2` | 判定到达路点/终点的水平距离半径。 |
| `timeoutSec` | 秒，默认 `0`（不超时） | 当前行为超时秒数；`>0` 超时判失败（`reason:"timeout"`），除非 `onTimeout:"wait"`。 |
| `blockTimeoutSec` | 秒，默认 `3.0` | 持续受阻/不可达多少秒后触发 `npc_blocked` 事件；若 `onUnreachable:"fail"` 则此时长后进入 `failed`。 |
| `lagTimeoutSec` | 秒，默认 `0`（一直等） | 玩家掉队等待累计超过该秒数判失败（`reason:"lag_timeout"`，护送常用如 `60`）。 |
| `onPlayerLag` | `wait`（默认）/ `continue` | 玩家掉队时 NPC 停下等待还是继续走。 |
| `onUnreachable` | `wait`（默认）/ `fail` | 寻路暂不可达（如机关未开、门关）：`wait` 进入 `blocked`、原地不穿墙不瞬移并周期重试寻路，通路恢复后自动继续；`fail` 超时判失败。 |
| `damageable` | 布尔，护送默认 `true`，其余友方默认 `false` | 是否承受敌方预警圈/范围伤害与陷阱伤害（受到伤害真实扣血）。玩家普攻默认只打敌对单位，不误伤友方（配 `damage_npc` 可显式扣血测试受伤/死亡）。 |
| `failOnDeath` | 布尔，护送默认 `true`，其余默认 `false` | NPC 死亡是否进入 `failed` 并派发 `npc_escort_failed` / `npc_behavior_failed`。无论此项如何，死亡的 NPC 都不能满足任务节点 NPC 到达目标。 |
| `failOnHpPercent` | 0–100，默认 `0`（关闭） | 生命低于该百分比时以 `reason:"injured"` 判失败（护送受伤失败条件）。 |
| `nextMode` | 模式字符串，默认无 | 当前行为到达/完成后自动切换到的下一模式（例如带路到村口后 `nextMode:"follow"`；不带 `nextMode` 则停在 `arrived` 状态等待事件切换）。 |
| `storyNodeId` | `storyNodes[].id`，默认无 | 关联任务节点，节奏模型会把该行为估计阶段与对应节点关联。 |

### 2.1 运行时统一行为状态 `aiState`（共 7 态，实时可读）

试玩与调试接口（`view3d.playtestState.npcs[]` 及 `view3d.debug.getNpcBehaviorState(npcId)`）中可读取每个 NPC 的：

- `aiState`（英文状态码，固定 7 种之一）与 `aiStateLabel`（中文标签）：
  - `idle`（待命）：原地待命，或被 `pause_npc_behavior` 暂停（暂停时 `paused:true`）。
  - `moving`（移动）：沿路线/向目标点移动（带路、护送行进、前往等待点途中）。
  - `following`（跟随）：`follow` 模式正常执行中（含贴近玩家后驻留等待，读 `movingNow` 区分是否在迈步）。
  - `waiting`（等待）：`wait` 模式定点等待、玩家掉队停下等待、路点 `stay` 停留等机关/演出中（读 `waitReason`: `player_lag` / `stay` / `point_wait` / `timeout_wait`）。
  - `blocked`（受阻）：寻路失败或行进被动态门/闸门/障碍挡住，正在等待并自动重寻路；恢复可达后自动切回 `moving`/`following`。
  - `arrived`（到达）：已抵达当前行为最终目标点（未被 `nextMode` 立即接走时保持此状态，并写入 `arrivalLog` 与 `lastArrivedAt`）。
  - `failed`（失败）：死亡/受伤阈值/掉队超时/总超时/不可达判失败，读 `failedReason`（`npc_dead`/`injured`/`lag_timeout`/`timeout`/`unreachable`）。
- 其他可观测字段：`behaviorMode`（当前模式）、`faction`、`speed`、`followDistance`、`waitDistance`、`routeIndex`、`moveIdx`、`movingNow`、`paused`、`hp`、`alive`、`hidden`、`routeLengthM`。

### 2.2 分段行动（`stay`：途中停留、对话、等机关、播演出再继续）

路点对象形式为 `{ "point": [x, z], "stay": { ... } }`，也可以在最外层 `behavior.stay` 配置终点/等待点的停留规则：

```json
{
  "point": [28, 12],
  "stay": {
    "durationSec": 4,
    "message": "村民：断桥还没修好，我们在这等机关！",
    "speaker": "村民",
    "cutsceneId": null,
    "waitFor": { "objectId": "gate_bridge", "state": "open" },
    "onArriveActions": [
      { "type": "show_message", "text": "前方断桥需要修复机关" }
    ],
    "nextMode": null,
    "estimatedWaitSec": 10
  }
}
```

- 到达带 `stay` 的路点时，NPC 进入 `aiState:"waiting"`（`waitReason:"stay"`），立即执行 `onArriveActions`（可复用全部合法动作：开门 `set_door`、切机关 `set_object_state`、字幕 `show_message`、过场 `play_cutscene`、开关特效 `set_vfx`、切换 NPC 行为 `set_npc_behavior` 等）；若有 `message` 则显示对话字幕；若有 `cutsceneId` 则播放该演出。
- **继续条件**（同时满足才算完）：
  - 若设了 `durationSec > 0`：停留时间必须达到 `durationSec`；若有 `waitFor` 还要 `waitFor` 条件也满足（两者同时配置时两者都需满足，避免演出未播完就走开）。
  - 若只设了 `waitFor`：条件一满足就继续。
  - 若只设了 `durationSec`：时间到就继续。
  - 若只有 `message`/`cutsceneId`/`onArriveActions` 而没设 `durationSec`/`waitFor`：默认等待 `durationSec=0` 当帧执行完即继续（播了 `cutsceneId` 时会等该演出播放结束再继续）。
- `waitFor` 支持的键（可多个，全部满足）：
  - `ruleId` 或 `triggerId`：指定事件/连线已被触发过（`firedRules` 包含它，或延迟队列已结算）。
  - `activatedId`：指定交互物/触发源已被激活（`activated` 集合包含它）。
  - `objectId` + `state`（或 `objectState: { "id": "gate_bridge", "state": "open" }`）：指定门或机关当前 override/初始状态等于 `state`（门为 `open`/`closed`，机关为 `states[].id`）。
  - `nodeId`：指定任务节点已完成（`story.completed`）。
- 停留结束后：若不是最后路点则 `routeIndex` 前进并重新寻路到下一个路点；若是最后路点则进入 `arrived` 并完成当前行为。若 `stay.nextMode` 有值则切换到该模式。

## 3. 扩展的事件触发器 `triggerType`（写在 `events[]` 中）

> 注意：**NPC 行为编排事件请放在 `events[]`（非空 `from` + 非空 `actions`）**，而不是只靠 `links.to`。`links[]` 适合直接做「触发源 → 门/物件状态」连线。

所有 NPC 触发器的 `from` 都是 **NPC 实体 ID 数组**（`enemies[]` 中的 `id`）。多 NPC 时用 `require: "all" | "any"`。默认只触发一次，设 `triggerConfig.repeatable: true` 可反复触发。支持通用 `triggerConfig.delaySec` 延迟触发。

| `triggerType` | `triggerConfig` 可选过滤 | 触发时机 |
|---|---|---|
| `npc_arrived` | `toPoint:[x,z]`、`radius`（默认 `arriveRadius` 或 2）、`roomId`、`surfaceId`、`mode` | NPC 实际进入指定点/房间/地形面范围时触发（沿途途经点也支持，不要求在路点终点！）；未设空间过滤时，在 NPC 到达当前行为终点（`arrived`）时触发。**与玩家位置无关**。 |
| `npc_follow_range_enter` | `distance`（默认取 `followRange` 或 `waitDistance`）、`radius` 别名 | 玩家进入该 NPC 判定距离时触发（初始状态不计一次进入，避免开局误触）。 |
| `npc_follow_range_leave` | `distance`、`radius` 别名 | 玩家离开（超出）该 NPC 判定距离时触发（掉队提醒等）。 |
| `npc_behavior_complete` | `mode`（限定完成的行为模式） | 当前一段带路/护送到达终点、或 `wait` 条件达成、或分段任务完成时触发一次（在切 `nextMode` 之前触发）。 |
| `npc_blocked` | `reason`（可选） | NPC 连续处于 `blocked` 状态达到 `blockTimeoutSec` 时触发（每次进入受阻 episodes 触发一次，避免刷屏）。 |
| `npc_escort_failed` | `reason`：`npc_dead` / `injured` / `lag_timeout` / `timeout` / `unreachable` | 护送失败时触发（死亡、受伤低于阈值、掉队超时、总超时、不可达判失败），用于失败剧情/失败提示/重试机关。 |
| `npc_behavior_failed` | `reason`（同上） | 任意行为进入 `failed` 时触发（护送失败时会同时派发 `npc_escort_failed` 与此事件）。 |

示例（护送 NPC `npc_scholar` 真正抵达祭坛坐标 `[46, 18]` 附近 2m 后，才完成护送任务节点并播对话）：

```json
{
  "id": "ev_scholar_reach_altar",
  "name": "学者真正抵达祭坛",
  "triggerType": "npc_arrived",
  "from": ["npc_scholar"],
  "triggerConfig": { "toPoint": [46, 18], "radius": 2.0 },
  "actions": [
    { "type": "complete_node", "nodeId": "sn_escort_altar" },
    { "type": "show_message", "text": "学者：我们终于到了……让我检查一下封印。" },
    { "type": "play_cutscene", "cutsceneId": "cs_altar_reveal" }
  ]
}
```

示例（失败处理：护送失败时给提示；玩家后续通过开关可重试——`spawn_npc` 复活 + `resume_npc_behavior` 或 `set_npc_behavior`）：

```json
[
  {
    "id": "ev_escort_fail_notice",
    "triggerType": "npc_escort_failed",
    "from": ["npc_scholar"],
    "actions": [{ "type": "show_message", "text": "护送失败！学者倒下了或与你失散。可在营地开关重新召唤。" }]
  },
  {
    "id": "ev_retry_escort",
    "triggerType": "interact",
    "from": ["o_camp_beacon"],
    "triggerConfig": { "repeatable": true },
    "actions": [
      { "type": "spawn_npc", "targetId": "npc_scholar" },
      { "type": "set_npc_behavior", "targetId": "npc_scholar", "mode": "escort", "toPoint": [46, 18], "waitDistance": 12 }
    ]
  }
]
```

## 4. 扩展的事件动作（写在 `actions[]` 中）

### NPC 行为控制动作（新增）
| `type` | 必填 | 可选与说明 |
|---|---|---|
| `set_npc_behavior` | `targetId`（NPC id） | `mode`（`idle`/`lead`/`follow`/`wait`/`escort`/`patrol`，兼容 `guide`）及上表任意 `behavior` 参数（`routePoints`、`routeId`、`toPoint`、`toRoomId`、`speed`、`followDistance`、`waitDistance`、`arriveRadius`、`timeoutSec`、`lagTimeoutSec`、`onUnreachable`、`stay` 等，也可放 `behaviorPatch` 对象里）。**真正切换运行时 mode 与 aiState**、重置计时器并立即按新配置寻路执行。 |
| `start_npc_behavior` | `targetId` | 不传 `mode` 时按 NPC 自身 `behavior` 配置从头/当前位置启动；传 `mode` 时带参启动。用于让开局 `idle` 的村民在对话后出发带路。 |
| `pause_npc_behavior` | `targetId` | 立即原地停下（清当前移动步进），`aiState` 变为 `idle`、`paused:true`，冻结 `timeoutSec`/`lagTimeoutSec`/`blockTimeoutSec` 计时并保留 `routeIndex`。 |
| `resume_npc_behavior` | `targetId` | 解除暂停：继续原模式剩余路线/目标；对存活但处于 `failed`/`arrived` 的 NPC 若传或不传模式会按其配置重新向未完成目标寻路（死亡 NPC 需先用 `spawn_npc` 复活）。 |
| `damage_npc` | `targetId` | `damage`（默认 25）。真实扣 NPC 的 HP；扣到 0 触发死亡与护送失败逻辑；配了 `failOnHpPercent` 时扣血低于阈值触发 `injured` 失败。 |

### 常用搭配动作（既有，注意正确拼写与必填参数）
- `set_door`：`{ "type":"set_door", "targetId":"<doors[].id>", "state":"open"|"closed"|"toggle" }`（`state` 缺省为 `open`）。
- `set_object_state`：`{ "type":"set_object_state", "targetId":"<objects[].id>", "state":"<该物件 states[] 中的真实 id>" }`（或用 `"toggle"` 轮换切换）。**不存在 `set_state` 动作**：预检会报错并给出 `correctExample`。
- `show_message`：`{ "type":"show_message", "text":"..." }`（字幕/对话文本）。
- `play_cutscene`：`{ "type":"play_cutscene", "cutsceneId":"<cutscenes[].id>" }`。
- `spawn_npc`：`{ "type":"spawn_npc", "targetId":"<enemies[].id>" }`（解除 `initialHidden`；若已死亡则复活并回满血）。
- `spawn_wave`：`{ "type":"spawn_wave", "enemyIds":["<敌对敌人 id>"] }`（只能放 `hostile` 敌人，友方混入会在预检报错）。
- `complete_node` / `unlock_node`：`{ "type":"complete_node", "nodeId":"<storyNodes[].id>" }`（也接受 `targetId`）。
- `damage_area`：`{ "type":"damage_area", "at":[x,z], "radius":3, "damage":18, "telegraphSec":0.9 }`（预警圈也会对 `damageable:true` 的非敌对 NPC 造成波及伤害）。

## 5. 与任务节点 `storyNodes` 联动（防止“玩家先跑终点就算赢”）

`storyNodes[].objectives[]` 新增以下真实 NPC 状态目标（可与 `prereqs`、`linearLock` 组合）：

- `{ "type": "npc_arrived", "npcId": "npc_x", "point": [x, z], "radius": 2.0, "roomId": "...", "surfaceId": "...", "mode": "escort" }`：检查 NPC 存活且 `arrivalLog`（或当前位置）到达指定地点/房间/地形面；不带 `point`/`roomId`/`surfaceId` 时检查 NPC 已到 `arrived` 或已有到达记录。
- `{ "type": "npc_behavior_complete", "npcId": "npc_x", "mode": "lead" }`：该 NPC 已完成过对应行为（`completedModes` 记录）。
- `{ "type": "escort_complete", "npcId": "npc_x" }`（别名 `npc_escort_complete` 作为输入同义处理请统一写 `escort_complete`）：NPC 存活且完成护送抵达（`escortCompleted` 或护送模式到达）。
- `{ "type": "npc_alive", "npcId": "npc_x" }`：NPC 存活且未处于 `failed`。

节点失败联动：
- 在 `storyNode` 上配置 `"failOnNpcFail": "npc_x"`（或数组 `["npc_x"]`）：当该 NPC 进入 `failed`（死亡/超时/掉队超时等）时，任务节点立即进入失败集合 `story.failed`（`getStorySnapshot().failed` 可见）、显示“任务失败”横幅、执行 `node.onFailActions`（如有），且之后不会因为玩家踩点而自动完成。若之后通过事件复活并重启该 NPC 行为（`set_npc_behavior`/`start_npc_behavior`/`resume_npc_behavior`），该失败标记会清除，实现失败→重试恢复路径。
- 含 NPC 类 `objectives` 的节点即使玩家不在 `node.position` 半径内也会持续追踪完成状态（首次 `activeNodeId` 指向它、已 `entered`/`unlocked` 或 `prereqs` 已满足即开始判定）；而纯旧式 `enter_zone` 节点仍保持原有玩家进圈规则，保证旧地图不变。

## 6. 常见自然语言 → 配置映射（Agent 内部对照，无需用户知道术语）

| 策划原话 | 映射方案 |
|---|---|
| “这个人带我过去 / 村民带路” | `faction:"friendly"`, `behavior:{ mode:"lead", routePoints:[[...],...] 或 routeId, waitDistance:10 }`。若要求对话后才出发：初始 `behavior:{ mode:"idle" }`（或初始 mode lead 由事件驱动）+ `events` 用 `triggerType:"interact", from:[npcId]` 或 `enter_zone` 触发 `set_npc_behavior { targetId, mode:"lead", routePoints:[...] }`。 |
| “让他等我 / 玩家掉队时村民等待” | 带路/护送时设 `waitDistance`（如 10）与 `onPlayerLag:"wait"`，玩家回到 `resumeDistance` 内自动继续；或关卡事件 `triggerType:"interact"` / `npc_follow_range_leave` 调 `pause_npc_behavior`，开关/接近事件调 `resume_npc_behavior`。 |
| “走到断桥就停下来，玩家修好机关后村民继续前进” | 方式 A（纯行为分段，最稳）：`mode:"lead"`，`routePoints` 中断桥前放 `{ point:[断桥前x,z], stay:{ message:"桥断了，等修好机关…", waitFor:{ ruleId:"ev_repair_bridge" } } }`（或 `waitFor:{ objectId:"bridge_gate", state:"open" }` / `waitFor:{ activatedId:"o_bridge_winch" }`），断桥后放剩余路点——到断桥自动 `waiting`，玩家修好机关触发事件/状态后自动继续。方式 B：`npc_arrived`（`toPoint` 断桥前）事件触发 `pause_npc_behavior`，修机关事件触发 `resume_npc_behavior`。 |
| “跟他走 / NPC 跟随玩家实时移动” | `mode:"follow"`, `followDistance:2.5`。途中绕障/多层寻路由 `findNavPath` 自动完成。 |
| “进入遗迹后村民改为跟随玩家” | 在遗迹区域放一个 `trigger-zone` 物件或用地形面/房间 id，`events` 写 `triggerType:"enter_zone", from:["<遗迹区域id>"]` → `actions:[{ type:"set_npc_behavior", targetId:"npc_villager", mode:"follow", followDistance:2.6 }]`。 |
| “保护他直到抵达目的地 / 护送” | `mode:"escort"`, `toPoint` 或 `routePoints`（目的地），`waitDistance`（如 12），按需 `lagTimeoutSec`（如 60）或 `timeoutSec`，`damageable:true`（默认），配 `npc_arrived` 事件完成目标节点 + `npc_escort_failed` 事件处理失败。任务节点 `objectives` 用 `[{ "type":"escort_complete", "npcId":"npc_x" }]` 或 `npc_arrived`，并配 `failOnNpcFail:"npc_x"`。 |
| “到达祭坛后播放对话” | `events`：`triggerType:"npc_arrived", from:[npcId], triggerConfig:{ toPoint:祭坛坐标, radius:2 }` → `actions:[{ type:"show_message", text:"..." }, { type:"play_cutscene", cutsceneId:"cs_..." }]`（字幕/对话文本或带字幕轨道的过场演出）。 |
| “途中停留、对话、等机关开启、播演出再继续” | 用路点对象 `{ point:[x,z], stay:{ durationSec, message, cutsceneId, waitFor, onArriveActions } }`（见 §2.2），一段 `lead`/`escort` 路线内自由串联多段停留。 |

## 7. 校验、节奏估计与编辑器

- **静态校验（硬约束，阻断保存/导出，除非显式 `allowDraft`）**：
  - 非法 `faction`、`mode`、负距离/速度/到达半径；`routeId`/`toRoomId`/`toSurfaceId`/`waitFor`/`storyNode` 引用不存在；点位超出 `meta.bounds`；路点或出生点不在可行走地面/房间地板（`npc-waypoint-unwalkable`）。
  - 路线相邻段在多层寻路（`findNavPath` 统一空间导航）下不可达：若在所有门打开后仍不可达 → `npc-route-unreachable`；若初始被门/闸门挡住、全开后可达，但这些门/闸门没有任何玩家可触发的开启规则或交互 → `npc-gate-no-opener`。
  - `npc_*` 触发器 `from` 不是 NPC ID、`kill_all` 全为非敌对、`spawn_wave.enemyIds` 混入友方 NPC、`storyNode` 引用不存在的 `npcId`。
- **运行时表现**：寻路用多层 A*（支持房间、门、楼梯、坡道、自由地形高度层、桥梁与不规则地形），每帧子步进用与玩家一致的统一碰撞线段推离与 `groundHeightAt` 地面高度贴合，**不穿墙、不悬空、不瞬移**。机关关闭时路径被挡 → `blocked` 等待并周期重寻路，机关打开后自动恢复。
- **节奏与热力**：热力图与压力曲线只取 `hostile` 敌人；`follow`/`lead` 普通同行不产生战斗热力。`pacingSummary` 新增 `npcCompanionSummary`（含 `routeLengthM`、`estimatedTravelSec`、`fixedStaySec`、`estimatedDynamicWaitSec`、`durationEstimated`）和 `factionCounts`，带 NPC 阶段的 `stages[]` 含 `companionMeta` 与 `durationEstimated:true`（动态等待时长明确标注为估计值）。路线变长、移速改变、`stay` 等待条件变化会实时改变这些阶段时长估计。
- **编辑器**：选中 `enemies[]` 实体（NPC/敌人统一）在右侧检查器可编辑 `faction`、`behavior.mode`、`speed`、`followDistance`、`waitDistance`、`arriveRadius`、`timeoutSec`、`lagTimeoutSec`、路线来源（`routeId` 或 `routePoints` 坐标文本）与失败策略；2D 与 3D 编辑视图绘制其路线与路点标记（友方绿色、中立蓝色、敌对红色）。新建 `routePoints` 路点可点选在任何房间或自由地形上。


## 对白与主线指引

收到流程先用 flowSource 独立保存原文要求，再生成 meta.flowManifest 和事件。flowSource.text 必须按文档顺序逐字保留所有对白原句及重复出现次数。逐句核对原文覆盖，查看 sourceCoverage.uncovered 中的行号及字符范围。混合叙述中无法归属的内容须人工复核，禁止从已生成的清单反推原文。普通 HTML 默认排除原文和审查清单，保留实际台词。仅当用户明确要求内部调试保留原件时，同时设 includeDebugTools:true 和 includeFlowAudit:true。地图 JSON 仍含原文。items 每项记录 id、kind、required。对白另给 verbatimLines、已指定的 triggerType 和 sourceId。不要从成品反推原文。预检只证明静态连接。实际触发后调用 view3d.getFlowPlayback()，交给 validate_and_analyze 的 flowPlayback。核对 flowAudit.status 和 pending，只有 verified 代表提交的需求和实播记录一致。无清单、无原件、调试预览或未播完都不能声明完整。

完整流程或原话须先逐项提取到 meta.flowManifest.items[]，每项 {id,kind:interaction|dialogue|cutscene|state_change|beat,summary,status:"implemented",bindings:{eventIds,dialogueIds,cutsceneIds,storyNodeIds,actionIds}}，只填写相关真实 ID 数组。对白逐句保留 verbatimLines:[{speaker,text}]，禁止缩写漏句。用 dialogues:[{id,lines:[{speaker,speakerId?,text,durationSec?}],advanceMode:"duration"或"interact",walkAndTalk,onCompleteActions,nextDialogueId?}] 和 play_dialogue(dialogueId)，dialogue_complete.from=[对白ID]，目标 complete_dialogue(dialogueId)。无法实现标 status:"missing" + missingReason，列出 flowAudit.missingRequired。主线任务/剧情/交互主动编排 storyNodes(branch:"main",step,prereqs,position,objectives)，HTML 默认隐藏路线并开启 meta.questGuide 动态寻路虚线，每步 guideTargetId 指向实际交互物/NPC/门，retryTargetId 指向失败救援点。用 upsertDialogues/upsertStoryNodes 局部修补。

每个交互、对白、演出和状态变化分别登记。required 默认 true。interaction 绑定 interact 事件，dialogue 绑定 dialogueIds，演出绑定 cutsceneIds。每项原文与绑定序列按顺序、说话人与标点逐字比对。先保存原始清单，再生成运行时内容，禁止根据已生成的台词倒推清单。静态检查后试玩，每个必需事件核对 firedRules、dialogueHistory、任务状态和现场变化。

示例：{"id":"dlg_1","trigger":{"type":"interact","sourceId":"guard"},"lines":[{"speaker":"守卫","speakerId":"guard","text":"跟紧我。","durationSec":3}],"walkAndTalk":true,"advanceMode":"duration","onCompleteActions":[{"type":"set_door","targetId":"gate","state":"open"}]}。trigger 也可选 npc_arrived、enter_zone、node_enter 或省略后从事件 actions 调用 {"type":"play_dialogue","dialogueId":"dlg_1"}，不要重复绑定。interact 推进按 F；nextDialogueId 接下一段，禁止循环。

当需求提到 MMO、找路、任务文档或分段剧情，主动逐步设计可达目标。先定位玩家必须操作的机关，再把开门、过桥或护送目的地作为下一步。用 interact 或 activate_trigger 的 targetId，剧情用 position，跟随移动人物用 guideTargetId。失败补救用 retryTargetId。目标不可达时隐藏虚线，避免穿墙。主线完成后隐藏，侧线不抢导航；仅明确要求关闭时设 meta.questGuide:false。
