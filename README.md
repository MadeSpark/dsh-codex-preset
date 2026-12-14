# Codex PTC 与 WorkBuddy 反代兼容修复

已安装本地 bundle `@local/dsh-codex-preset`。新增 **Codex PTC** 预设，并为现有 **WorkBuddy** 预设加入同一项定向修复。PTC、技能、子智能体、计划模式和工具配置保持原有能力；只增加一个作用于这两个预设的提示词插件。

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

- `cordis.patch.yml` 用 `insert` **创建两个预设**：`preset-codex-ptc` 与 `preset-workbuddy`。两者 roster 同构（23 行，逐项一致），只有 persona 不同，内容一并维护在本目录。
- `compat.js` **挂在宿主层**，监听 `system-prompt/assemble` waterfall，在两个预设的最终装配结果里删掉 `context:file-reference` 这一个 section，其他预设不做任何改动（用它们自己的人格前缀识别归属）。不改消息历史、不改 LLM 请求序列化、不禁用任何插件；工具 schema、PTC SDK、团队策略、工具提示全部保留。详见下面「2026-10-27 23:2x 定位」。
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
| bundle 安装 | `application: restart-required`（`restartReason: unmanaged-plugin`）——宿主层监听器要重启后才挂上 |
| 真实提示词删段后上游 | 200，3/3 稳定（69,470 字符） |
| 预设激活（重启前） | 预览作用域下两预设均可 `acquireScope()`，无「加载失败」 |

剩下这一步只能由重启后的真实会话完成：本次没有在浏览器界面里跑真实多轮对话，也没有验证桌面下拉框渲染。真实会话通过后，删段逻辑才算端到端成立。


## 使用与维护

**重启 DSH** 后新建会话，预设选择 **Codex PTC**（或者继续选已修复的 **WorkBuddy**），模型继续使用 WorkBuddy 供应商下的 `deepseek-v4.1-flash`。本次修复不要求改走 CCS。旧会话仍持有启动时的预设版本和已记录提示词，应使用新会话验证。

这是一项配置与 Host 插件变更，不涉及 Web 资源构建。实际下拉框渲染未通过浏览器自动化验证；图标和中英文元数据已检查本地资源。

本包**创建**两个预设，不再依赖别的 bundle 先建行。因此调整任一人格都以本目录的 `cordis.patch.yml` 为准；修改后通过 `plugin_manager install_bundle` 重新安装该本地目录；若返回 restart-required，按返回提示重启。

### 2026-12-13：`@local/dsh-workbuddy-preset` 退役

原先 `preset-workbuddy` 的行由 workbuddy bundle 用 `insert` 创建，本包只写一条同 id 的**覆盖行**。patch 方言里没有 insert 的条目只改写已存在的行，**匹配不到行会被警告并跳过**，所以那个 bundle 一旦移除，WorkBuddy 预设会直接消失，只装本包的人则根本拿不到它。

现在两行都是 `insert`，本包自足。workbuddy bundle 已从 profile 的 `dependencies` 与 `dsh.profile.bundles` 移除，仓库本身留在工作区作归档。

同时迁走了它唯一的全局副作用：`system-prompt` 的 `includeHarnessIdentity: false` 已写进 profile 的 `cordis.patch.yml`（`dsh-purge-community` 也声明了同样的值，两处一致）。全局开关不再由任何预设 bundle 携带。

- **卸载语义：** 卸载本 bundle，Codex PTC 与 WorkBuddy **两个预设一起消失**，`prompt-compat` 监听器一并移除。不再存在"卸一个、另一个悄悄退化"的情况。
- 回滚：把 workbuddy bundle 加回 profile 的 `dsh.profile.bundles` 即可恢复它自己的声明（与现在这份内容等价）。
