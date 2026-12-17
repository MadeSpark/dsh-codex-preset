# Codex PTC 预设（含反代提示词兼容修复）

已安装本地 bundle `@local/dsh-codex-preset`。它不再内嵌一份写死的 PTC 插件清单，而是在 Host 启动/重载时读取**当前 DSH 运行时**内置的 `ptc` 预设，只替换 persona 后注册 **Codex PTC**。PTC、技能、子智能体、计划模式和工具配置自动跟随当前 DSH 版本。**WorkBuddy 预设及其提示词已于 2026-12-15 删除**，本包现在只包含 Codex PTC。

## 2026-12-17：改为运行时派生，DSH 更新不再需要重新生成预设

**现象**：用户反馈 DSH 更新后 Codex PTC 卡片仍显示「加载失败」，且 `session-9836e629-5152-4cf0-887c-86d54532ede2` 仍无法使用。实际运行中的宿主是 `0.2.2-rc.3`，而 `cordis.patch.yml` 已在上一次修复时改成了 `0.3.0-rc.2` 的插件清单。注册表报：

```
tool-registry-ptc (@deepseek-ai/dsh-tool-registry-ptc): never started
tool-document (@deepseek-ai/dsh-tool-document): never started
```

**根因**：旧方案把官方 `ptc` 预设的整份插件列表复制进 `cordis.patch.yml`。官方预设随 DSH 包一起发布和升级，这份自定义副本不会。DSH 每次重命名或增删依赖包、改变预设配置，副本就会过时。**这是复制整份官方清单的结构性问题，不是某一次修复没做干净。** 其它官方预设在升级后仍可用，是因为它们和 DSH 一起发布；其它自定义插件通常只插入自己的少量行，不复制完整官方列表，所以没有这种同步压力。

**修复**：

- `cordis.patch.yml` 只保留宿主级 `prompt-compat` 插件，不再声明 `preset-codex-ptc`。
- `compat.js` 通过公开 API `agentPresets.readDocument('ptc')` 读取当前运行时官方预设，用 `js-yaml` 的 `JSON_SCHEMA + !!js` 方言解析，再调用 `agentPresets.register()` 注册 `codex-ptc`。
- 只替换 `@deepseek-ai/dsh-persona` 的 `prefix`/`suffix`；其余每一行（工具注册表、文档工具、文件工具、技能目录、插件管理器等）原样沿用当前 DSH 的官方 `ptc`。
- 提示词移到 `persona/prefix.md`、`persona/suffix.md`；以后改人格只改这两个文件。
- 当前版 `0.2.2-rc.3` 上派生的 `codex-ptc` 自动使用 `tool-executor-ptc` / `tool-office`；切换到 `0.3.0-rc.3` 后会使用 `tool-registry-ptc` / `tool-document`，无需改本包。

**实测（当前运行宿主 `0.2.2-rc.3`，`http://127.0.0.1:7170`）**：

| 步骤 | 结果 |
| --- | --- |
| `plugin_manager set_bundle` 重载 bundle | `application: "applied"` |
| `agentPresets/list` | `codex-ptc` 存在且无 `broken` |
| `agentPresets/read { agentPreset: "codex-ptc" }` | 含 `tool-executor-ptc`、`tool-office`，说明来自当前 `0.2.2` 官方 `ptc` |
| `session/follow { activate: true }` 目标会话 | 返回 snapshot，`agentPreset: "codex-ptc"` |
| `session/state` 目标会话 | `active: true, running: false, queue: []`，已成功恢复 |

旧的 `session-9836…` 数据本身未变；它之前用不了只是恢复时预设激活失败。此次没有向该会话发送任何消息。

## 2026-12-16：Mac 序列号 Q2QFJWDJFR 的 MCP 文件范围硬要求

**Codex PTC**（`agentPreset: "codex-ptc"`）的 persona prefix 新增一项硬要求：通过 MCP 操作序列号为 `Q2QFJWDJFR` 的 Mac 时，所有操作产物（包括日志、缓存和临时文件）必须存放在 `/Volumes/固态盘/MadeSpark/默认工作区`（即 `固态盘\MadeSpark\默认工作区`）内；若要读取、列出、修改、移动或删除该目录之外的任何文件，必须先说明具体路径和目的并取得用户明确同意。

bundle 通过目录 junction 安装，本次修改源包后由 Host 热重载；已启动的会话保留启动时的系统提示快照，新建的 Codex PTC 会话读取新规则。

## 2026-12-15：对齐 0.3.0-rc.2，修复「加载失败」并删除 WorkBuddy 预设

**现象**：DSH 升到 0.3.0-rc.2 后，预设选择器里 `WorkBuddy` 与 `Codex PTC` 两张卡片都显示「加载失败」。

**根因**：`agentPresets/list` 返回的 `broken` 字段直接给出原因：

```
tool-executor-ptc (@deepseek-ai/dsh-tool-executor-ptc): never started
tool-office (@deepseek-ai/dsh-tool-office): never started
```

0.3.0-rc.2 的插件面变了，而 bundle 的 roster 还是 0.2.2-rc.3 的：

| 变化 | 旧（0.2.2-rc.3） | 新（0.3.0-rc.2） |
| --- | --- | --- |
| PTC 工具注册表 | `tool-executor-ptc` (`dsh-tool-executor-ptc`) | `tool-registry-ptc` (`dsh-tool-registry-ptc`) |
| 文档工具 | `tool-office` (`dsh-tool-office`) | `tool-document` (`dsh-tool-document`) |
| 文件工具 | `tool-fs.config.applyPatch: false` | 无 config |
| 技能目录 | 无 | `skill-filesystem.config.customSkillDirs`（指向 `dsh-agent-preset/skills`） |
| 插件管理器 | `disabled: true` | `disabled: !!js "!ctx.get('profileContext')"` |

**本轮改动**：

- `cordis.patch.yml` 按 0.3.0-rc.2 内置 `ptc` 预设重新生成，只替换 persona；roster 33 行逐项与内置一致（唯一差异是 persona，由 `_tmp/diff-rc302.mjs` 校验）。
- 删除 `preset-workbuddy` 行及其 persona 提示词；`compat.js` 的 `MARKERS` 只保留 Codex 前缀；README/package.json 同步去掉 WorkBuddy 描述。
- 通过 `plugin_manager set_bundle`（`@local/dsh-codex-preset`，enabled=true）让 Host 热重载，返回 `application: "applied"`。

**热重载后实测**（`http://127.0.0.1:1360`）：

| 步骤 | 结果 |
| --- | --- |
| `agentPresets/list` | 无 `broken`；`codex-ptc` 存在；`workbuddy` 已消失 |
| `session/create { agentPreset: "codex-ptc" }` | `{"agentPreset":"codex-ptc"}` |
| `session/prompt` 发 `ping` | 约 3 秒后事件里出现 `pong` |
| 该会话事件 | 含 `You are Codex, a coding agent.`（persona 生效） |

验证会话 `session-42310cea-4081-44a7-9ec9-f6414b8e9d00` 的目录与 projcache 已删除（0.3.0-rc.2 里 `dsh-true-delete` 与 0.3 不兼容，路由 404，故直接清文件）。

## 2026-12-15：对齐 0.2.2-rc.3，Codex 模式在新版可用

**现象**：用户报告 Codex 模式在新版（DSH 0.2.2-rc.3）用不了。2026-12-14 23:56:13–23:56:24 之间连续出现 12 个 `agentPreset: "codex-ptc"` 的会话，每个只有 1 条 `session` 头记录（`session-4d6fd807`、`b4e77748`、`b3d6bff6`、`091bfdac`、`2b7ba8ff`、`61a541e1`、`667499c9`、`a0450133`、`c4278abf`、`c616301c`、`c63e14bb`、`f047a534`），没有任何 turn —— 新建后输入框发不出去。

**根因**：不是预设内容坏了，是运行中的宿主实例里还留着旧版 bundle 定义。23:26 的提交把 `preset-workbuddy` 从「裸覆盖行」改成 `insert`（因为 `@local/dsh-workbuddy-preset` 已退役），23:35 profile 的 `dependencies` / `dsh.profile.bundles` 移除了 `@local/dsh-workbuddy-preset`。这两步对运行中的实例没有生效：内存里的 `preset-workbuddy` 仍是一条没有基行的覆盖行，preset 注册表随之报错，新建的 codex-ptc 会话就停在空壳状态。23:58 重启 DSH 后新的 `insert` 定义才被加载。

**重启后实测（Web GUI，无头 Chrome + 注入浏览器会话 cookie）**：

| 步骤 | 结果 |
| --- | --- |
| `agentPresets/list` | 11 个预设，均无 `broken` |
| 新会话界面选 `Codex PTC` → 发 `ping` | 4 秒回复 `pong`，会话标题 `Ping`，`agentPreset: "codex-ptc"` |
| 该会话系统提示词 | 含 `You are Codex, a coding agent.`（persona 生效），94.4K tok |
| 「切换模式」mod：Codex PTC → 标准模式 | HTTP 200 `{"preset":"standard","previous":"codex-ptc","changed":true,"cacheCleared":true}` |
| 「切换模式」mod：标准模式 → Codex PTC | HTTP 200 `{"preset":"codex-ptc","previous":"standard","changed":true,"cacheCleared":true}` |

**本轮改动**（工作区未提交）：

- `cordis.patch.yml` 的两个预设 roster 对齐 rc.3 内置 ptc 预设，只保留 persona 差异：
  - `present` 与 `tool-plugin-manager` 之间新增 `tool-office`（`@deepseek-ai/dsh-tool-office`）；
  - `tool-subagent-control` 增加 `config: { interrupt: false }`。
- 对比脚本 `_tmp/diff-roster.mjs` / `_tmp/diff-workbuddy.mjs`：本地 33 行 vs rc.3 内置 33 行，逐项一致，唯一差异是 persona。

生效方式不变：bundle 走 `link:`，**重启 DSH** 后新定义才会进内存；旧会话保留启动时的预设版本，请在新会话里验证。

## 本次确认的问题

不是只换人格开场白就能解决。失败会话的完整系统提示词有 96,475 个字符，其中还包含宿主插件贡献的源码目录及 Web GUI 开发说明。使用相同模型 `deepseek-v4.1-flash`、相同反代端点和工具定义做对照：

| 请求条件 | 实测结果 |
| --- | --- |
| Codex 实际使用的 117 字符基础提示词 | HTTP 200，返回 OK |
| 原始 WorkBuddy 系统提示词、工具和运行时消息 | HTTP 400，上游 code 11128 |
| 只换成 Codex 开头，保留其余原始系统指令 | HTTP 400，上游 code 11128 |
| Codex 基础提示词 + 完整 PTC SDK + 原运行时消息 | HTTP 200，返回 OK |
| 保留原 WorkBuddy 人格、SDK、工具和运行时消息，只去掉两段开发说明 | HTTP 200，返回 OK |

该对照证明这组开发说明在本次请求中与阻断有关；尚未判定上游匹配的是哪个单词或句子，也不能据此保证上游永远接受任意后续内容。

Codex 基础提示词取自本机真实成功会话及模型目录，而不是编造身份文案：

```
You are Codex, a coding agent. You and the user share the same workspace and collaborate to achieve the user's goals.
```

## 实现

- `cordis.patch.yml` 只插入宿主级 `prompt-compat` 行；**Codex PTC 预设由 `compat.js` 在运行时读取当前 DSH 内置的 `ptc` 派生并注册**，因此不再保存一份会过期的 PTC 插件清单。`preset-workbuddy` 及其提示词已于 2026-12-15 删除。
- `compat.js` **挂在宿主层**，同时负责提示词兼容：监听 `system-prompt/assemble` waterfall，在该预设的最终装配结果里删掉 `context:file-reference` 这一个 section，其他预设不做任何改动（用 Codex 的人格前缀识别归属）。不改消息历史、不改 LLM 请求序列化、不禁用任何插件；工具 schema、PTC SDK、团队策略、工具提示全部保留。详见下面「2026-10-27 23:2x 定位」。
- Codex persona 的 `prefix` 与 `suffix` 分别保存在 `persona/prefix.md`、`persona/suffix.md`。修改人格只改这两个文件，不要再把整份 PTC 插件列表复制回 `cordis.patch.yml`。
- 不再使用 `persona.complete: true`，保留动态生成的 PTC SDK 和 `run_code` 说明；不改变权限判断、文件策略、模型路由或密钥。
- Codex PTC 的人格包含分派指南路径；用户要求分派或智能体自行判断需要分派时，必须先读最新文件，无法读取则不得分派。未内嵌指南正文。
- Codex 是工作流风格名称；suffix 要求查询模型时报告实际配置的模型，不能把所选 DeepSeek 模型声称为 OpenAI 模型。

### 为什么不是「在预设里覆盖同名 section」

两次失败的思路留作记录，避免重走：

1. **在预设作用域里注册同名空 section**（第一版，22 项）：由预设自己挂载的插件注册的 section 与兼容插件**同一作用域**，同名注册抛错，整个预设激活失败 → 两个预设同时显示「加载失败」。
2. **缩到 11 项「宿主级」名字**：不再抛错，但**完全不生效**。因为真正的元凶 section 是插件通过 `agent.ctx.inject()` 注册的**每 Agent 层**（`dsh-file-reference-local` 的 `installPrompt(agent)`），而 Agent 层优先于预设层——预设里的空 section 永远盖不掉它。名字也记错了：实际叫 `context:file-reference`，不是 `dsh-context:prompt-prefix`。

宿主层的 waterfall 监听器能收到所有后代作用域的装配事件（和 `dsh-context` 用宿主层 `agent/pre-step` 监听器改写每 Agent 消息是同一手法），所以改在这里一定命中。


指南路径是**本机绝对路径**（自用预设，刻意写死）：

```
D:\DevelopmentFolder\默认工作区\子智能体分派指南\DSH子智能体分派指南.md
```

改动指南位置时，同步改 `cordis.patch.yml` 里的两处（persona prefix 与 `<subagent_dispatch>` 段）。读不到就不得分派。

## 2026-12-13 任务进度：Codex PTC 必须维护 todo 列表

会话 `session-b9688c32…`（Codex PTC）里用户要求「显示 dsh 的任务进度」，模型把这句话当成停下来的信号，回了一句就结束回合，todo 面板从没更新。根因不在工具：`tool-todo` 一直挂在这个预设里，缺的是提示词里的一条硬性要求。

现在 `preset-codex-ptc` 的 persona prefix 里多了一段进度纪律，要点：

- 需要多于一次工具调用的任务，回合开头先写一次 `todo_write`，把具体步骤列出来；
- 回合结束前保持列表真实：正在做的项是 `in_progress`，做完立即改 `completed`，范围变了就整表重写；
- 「显示任务进度 / 让我看到进度」是在要这份列表，不是暂停、收工或请求确认的信号 —— 一边执行一边更新；
- 只有不需要任何工具调用的单步回答才可以不建列表。

参照的是内置「创造模式」（`preset-cordis`）的写法：一句身份 + 一条明确的工作纪律，短、可执行、不和 PTC SDK 抢篇幅。WorkBuddy 预设没有改动。

生效方式：bundle 通过 `link:` 指向本目录，重启 DSH 后新的 persona 才会被读进系统提示词；旧会话持有启动时的预设版本，请在**新会话**里验证。验证时随便下一个多步任务，看头部进度面板是否在第一步工具调用前就出现条目。

## 2026-10-27 复测：上游规则变化，修复已扩大

用户报告会话 `session-0811cba2…` 在 Codex PTC 与 WorkBuddy 两种预设下都失败，而外部 Codex 仍可用。抓取该会话真实日志（13,982 事件、1,362 步）后确认：

- 第 9 轮失败时系统提示词 78,762 字符；第 10 轮已把预设切到 `workbuddy`、系统提示词换了，仍然 400；两次都在 step 1、0 token 立即失败 → 与人格和路由无关。
- 把第 9 轮的系统提示词**单独**发上游即可复现 400（3/3 稳定，非抖动）；把它补填充到同样 73,593 字符但换成中性文本则 200（3/3）→ **不是长度阈值**。
- 只保留「人格 + PTC 规则 + 生成的 SDK」时 200（3/3），且 SDK 单独 64,444 字符也 200；反之只保留其余第一方指引（无 SDK）则 400（3/3）→ 触发点全在第一方指引，SDK 无害。
- 逐段删除后仍被拦，当时误判为「上游按累计可疑度评分」；23:2x 用真实提示词重做后才定出唯一触发段（见下一节），上一轮的推断作废。

上一轮据此在预设作用域里整体移除这类指引的尝试失败（不生效），原因见「为什么不是『在预设里覆盖同名 section』」。本轮改为宿主层删段，只删 408 字符，其余保留。

本次改动需重启 DSH 才生效（插件管理器返回 `restart-required`）。重启后请在该会话或新建会话复测；旧会话持有启动时的预设版本，应优先用新会话验证。

## 2026-10-27 23:2x 定位：只有一个 section 有问题

用户报告新会话 `session-30fd1ac8…`（Codex PTC，prompt `codex-ptc`，模型 `tx/deepseek-v4.1-flash`）发「几点了」仍被 400 拦截。抓该会话真实日志后拿到**真实**系统提示词 69,878 字符，直接对它做上游对照（`deepseek-v4.1-flash`、`reasoningEffort: max`，3 轮重复）：

| 变体 | 字符数 | 结果 |
| --- | --- | --- |
| 原文 | 69,878 | 400（code 11128） |
| 只删 `context:file-reference` 那一段 | 69,470 | **200**（3/3） |
| 只删团队策略块（保留文件引用段） | 68,022 | 400 |
| 删文件引用段 + 全部工具使用提示 | 67,178 | 200（3/3） |
| 只留人格 + 团队策略 + 工具提示（无 SDK、无文件引用段） | 4,357 | 200 |

结论：**触发器是 `context:file-reference` 这一段**（「Tokens prefixed with @ are paths the user explicitly referenced…」，408 字符），与其他内容无关。人格、`team:policy` 团队策略、11 段工具使用提示、6.5 万字符的生成 SDK 都实测无害。

顺带纠正上一轮的错误结论：22:57 的「复测」用的是 `agentPresets.acquireScope()` 预览作用域，那个作用域**不含每 Agent 注册的 section、SDK 也少 2.5 万字符**，所以那次 40,604 字符 200 的结论不能替代真实会话验证——它只证明了「预设能激活、上游能通」，没证明真实提示词干净。真实结论以本表为准。

复现脚本：工作区根目录 `probe4.mjs`、`probe5.mjs`；真实提示词 `fail3-system.txt`，去掉该段后的版本 `variant-minus-ref.txt`。

## 安装后验证

| 项 | 结果 |
| --- | --- |
| bundle 重载 | `plugin_manager set_bundle` 返回 `application: "applied"` |
| 预设注册 | `agentPresets/list` 中 `codex-ptc` 存在且无 `broken` |
| 派生内容 | `agentPresets/read` 中的工具行与当前 DSH 官方 `ptc` 一致，persona 为 Codex |
| 目标会话恢复 | `session/follow` 返回 snapshot；`session/state` 为 `active: true, running: false` |
| 真实提示词删段后上游 | 只删 `context:file-reference` 后 HTTP 200，3/3 稳定（详见下方 2026-10-27 的对照） |


## 使用与维护

启用后在预设选择器选择 **Codex PTC**。DSH 升级后**不需要重新生成** `cordis.patch.yml`：bundle 启动或重载时，`compat.js` 会从当前运行时的官方 `ptc` 重新派生。

本包通过公开 API `agentPresets.readDocument` / `agentPresets.register` 注册预设；`cordis.patch.yml` 只负责把 `prompt-compat` 宿主插件挂起来。修改人格请改 `persona/prefix.md`、`persona/suffix.md`，不要把官方插件列表再复制回来。修改源码后可通过 `plugin_manager set_bundle` 把 `@local/dsh-codex-preset` 先禁用再启用，以触发 Host 重载；该插件依赖 `js-yaml`，安装 bundle 时需要正常安装 npm 依赖。

仅当未来 DSH 改动预设注册表公开接口本身（例如 `readDocument` / `register` 的签名或 `!!js` 方言）时，本包才需要适配；单纯重命名或增删官方依赖包已不会影响它。

### 2026-12-13：`@local/dsh-workbuddy-preset` 退役

原先 `preset-workbuddy` 的行由 workbuddy bundle 用 `insert` 创建，本包只写一条同 id 的**覆盖行**。patch 方言里没有 insert 的条目只改写已存在的行，**匹配不到行会被警告并跳过**，所以那个 bundle 一旦移除，WorkBuddy 预设会直接消失，只装本包的人则根本拿不到它。

现在两行都是 `insert`，本包自足。workbuddy bundle 已从 profile 的 `dependencies` 与 `dsh.profile.bundles` 移除，仓库本身留在工作区作归档。

同时迁走了它唯一的全局副作用：`system-prompt` 的 `includeHarnessIdentity: false` 已写进 profile 的 `cordis.patch.yml`（`dsh-purge-community` 也声明了同样的值，两处一致）。全局开关不再由任何预设 bundle 携带。

- **卸载语义：** 卸载本 bundle，Codex PTC 与 WorkBuddy **两个预设一起消失**，`prompt-compat` 监听器一并移除。不再存在"卸一个、另一个悄悄退化"的情况。
- 回滚：把 workbuddy bundle 加回 profile 的 `dsh.profile.bundles` 即可恢复它自己的声明（与现在这份内容等价）。
