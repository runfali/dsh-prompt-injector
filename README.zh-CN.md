# dsh-prompt-injector

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A522-green.svg)](package.json)
[![Platform](https://img.shields.io/badge/platform/DeepSeek%20Harness-orange)](https://deepseek.com)

[English](README.md) | 简体中文

面向 [DeepSeek Harness (dsh)](https://github.com/deepseek-ai/deepseek-harness)
桌面端与 web profile 的**通用每轮上下文注入插件**。在设置页维护一份提示词清单，每一轮对话开始时，把每条启用中的提示词以一行紧凑的折叠提醒注入模型上下文（行首「上下文注入」前缀由界面自动添加，行标题即你的提示词标题）——记忆插件所用的同款注入机制，改为可配置复用：任何想约束模型执行的纪律，都能加一条提示词，不必为每条规则单独写插件。

```text
[上下文注入 | plugin:dsh-prompt-injector] 图谱·Wiki 提醒  ← 每条启用提示词一行，
[上下文注入 | plugin:dsh-prompt-injector] 回复结构 1-2-3   ← 「上下文注入」前缀自动添加，
[上下文注入 | plugin:dsh-prompt-injector] 安全红线清单     ← 来源段 = 注入消息的 source.kind
```

> [!IMPORTANT]
> **设计意图。** 插件只**提醒**、从不**执行**：它不调用任何工具、不做任何检查。一条好的提示词应该写清楚「什么时候该查、什么时候跳过、具体跑什么命令」——判断权始终在模型手里。参见[编写好的提示词](#编写好的提示词)。

以标准 dsh bundle 插件交付：`dsh plugin add` 安装、`dsh plugin remove`
卸载，**不改任何 dsh 源码**。

---

## 目录

- [为什么](#为什么)
- [特性](#特性)
- [工作原理](#工作原理)
- [环境要求](#环境要求)
- [安装](#安装)
- [配置](#配置)
- [编写好的提示词](#编写好的提示词)
- [开发与测试](#开发与测试)
- [许可](#许可)

## 为什么

只写在人设/系统层的规则并不可靠：模型在长会话中会稳定地漏执行，哪怕规则写得再明确（"编码前刷新图谱""事实问题先查 wiki"——实测多次新会话仍然不触发）。

而每轮注入能**每一轮**把提醒送进模型上下文，并在 UI 上渲染成可见的提醒行（折叠摘要一眼可读）——这正是 dsh-mem0-plugins 记忆召回提醒所用的机制。本插件把它**通用化**：记忆、代码图谱、wiki 检索、安全红线、回复风格……任何纪律都变成设置页里的一条提示词，不用再为每条规则写一个新插件。

## 特性

| 能力 | 行为 |
|---|---|
| **每轮注入** | `agent/pre-step` 事件，本轮携带新的真人输入时，把每条启用中的提示词追加为本轮上下文的一部分——`form:'notice'` 插件消息，一条提示词一行「上下文注入」提醒。 |
| **触发模式** | 每条提示词可选 `everyTurn`（默认，每轮注入）或 `postCompaction`：上下文压缩发生后的下一轮实义输入注入一次（按会话统计已提交的 `compaction/summary` 事件；同一次压缩不重复；零 LLM 成本）。 |
| **总开关** | `enabled` 全局开/关注入（设置页或配置均可）。 |
| **琐碎轮过滤** | `skipTrivial`（默认开）：纯问候/确认/继续（好的、嗯、收到、继续、ok、thanks…）不注入，避免打扰；有实义内容的输入（如「继续帮我看看那个报错」）照常注入。 |
| **提示词管理界面** | 设置页随增随删随改：每条标题 + 正文 + 行开关 + 删除按钮。 |
| **只提醒、不执行** | 插件不调用任何工具、不做任何检查；判断权在模型。 |
| **零侵入** | 不改 dsh 源码；host 逻辑零运行时依赖；标准 bundle 安装/卸载。 |

## 工作原理

- **注入点**：`agent/pre-step` → 向 `decision.messages` 追加（与 dsh-mem0-plugins 同一钩子链）。每条启用提示词一条消息，`role: user`，`source: { kind: 'plugin:dsh-prompt-injector', form: 'notice', summary: '<标题>' }`——UI 折叠显示为「上下文注入 | 插件名 | 标题」，摘要无需展开即见。
- **来源 kind（V4 契约）**：`kind` 必须是「生产者自有的 kind」。V4 原生准入拒绝 `kind: 'plugin'`（V3 旧包装，另带一个 `plugin` 字段），报 `format v4 message requires a producer-owned source kind`；这条校验在**写盘路径**上，旧形态会让整轮失败。本插件用 `plugin:<包名>` 命名空间——这正是平台自己把第三方插件 source 迁移到 V4 时采用的形态。
- **挂载**：监听 `agent/created` 覆盖新 agent，插件启动时 backfill 已有 agent（`WeakSet` 幂等防双触发）。
- **琐碎判定**：问候/确认/继续词表（移植自 dsh-mem0-plugins，其源头为 hermes `is_trivial_prompt`，MIT）+ 斜杠命令形态；带真实内容的输入绝不误判。
- **压缩代际**：插件级 `session/event` 监听按会话统计已提交的 `compaction/summary` 事件；`postCompaction` 行每代至多注入一次（按提示词记录已应用代际，`session/disposed` 即清）。旧配置无 `trigger` 字段 = `everyTurn`，零迁移。
- **持久化**：提示词存 dsh 设置存储（用户层），设置页即改即存，无需重启。

![注入效果——每条启用提示词的展开提醒行](docs/screenshot/Plugin_Presentation_Mode.png)

## 环境要求

- DeepSeek Harness (dsh) **0.4.x**（桌面端与 web profile；已在 **0.4.0-rc.1** 实测），Node.js `^22.19.0 || >=24.0.0`。本版本只支持当前 0.4 线，0.3 及更早版本有意不再支持。机器可读区间为 `">=0.4.0-alpha.0 <0.5.0-0"`，顶层 `engines.dsh`、`dsh.engines.dsh` 与 `peerDependencies` 的 `@deepseek-ai/dsh` / `@deepseek-ai/dsh-settings` 逐字一致。上界 `<0.5.0-0` 在严格模式与宿主 `includePrerelease` 模式下都排除 0.5 预发布与正式版。

  > **0.4 宿主闸读取规则**：`dsh-app-boot` 用 `semver.satisfies(runtime, range, { includePrerelease: true })` 判定；从 0.4 运行时开始，**顶层 `engines.dsh` 存在时单独判定**，忽略 peers；只有顶层字段缺失时才回退到 `@deepseek-ai/dsh*` peers。本包所有声明逐字一致，`test/entry.test.mjs` 已用真实 `evaluatePluginCompatibility` 钉住 0.4 放行、0.5/0.3 拒绝，以及 engines 优先 / peers 回退两条路径。`>=0.4.0-alpha.0` 覆盖 0.4.0 预发布与正式版；严格 semver 对未来的 0.4.x 预发布仍遵循 npm 的预发布元组规则，而宿主闸会放行。
- 运行时依赖：**无**。仅声明四个 peer（`@deepseek-ai/dsh`、`@deepseek-ai/dsh-settings`、`@deepseek-ai/schemastery` `~3.21.0`、`react` `^19.3.1`），全部由 dsh 宿主自身提供，版本与 0.4.0-rc.1 桌面运行时一致。
- 安全与失败边界：无网络访问、无子进程、无文件写；注入全路径 try/catch 包裹，插件故障不破坏对话轮次；注入文本永不执行。
- 提示词正文里引用的命令（图谱服务、wiki 检索等）属于你自己的环境——它们只是文本，插件不执行任何东西。
- 0.4 适配证据与契约矩阵：[docs/DSH-0.4.0-ADAPTATION.md](docs/DSH-0.4.0-ADAPTATION.md)。

## 安装

```bash
# DSH 桌面端 profile（web profile 请改用 `--profile web`）：
dsh plugin --profile desktop add /path/to/dsh-prompt-injector
# 重启 dsh
```

卸载：`dsh plugin --profile desktop remove dsh-prompt-injector`

重启后到 设置 → 插件 →「上下文注入」管理提示词。提示词列表**初始为空**——不自带任何内容，添加后才注入。

## 配置

![设置卡——总开关、琐碎轮过滤、可编辑提示词列表](docs/screenshot/Plugin_Configuration_Page.png)

| 键 | 类型 | 默认 | 含义 |
|---|---|---|---|
| `enabled` | boolean | `true` | 总开关。 |
| `skipTrivial` | boolean | `true` | 琐碎轮（问候/确认/继续）跳过注入。 |
| `prompts` | array | `[]`（空） | 提示词列表：`[{ id, title, text, enabled, trigger }]`；`trigger` 取 `everyTurn`（默认）或 `postCompaction`。 |

设置页直接编辑；用户层优先于组合默认值。也可在 profile patch 中覆盖：

```yaml
# ~/.dsh/profiles/desktop/cordis.patch.yml（web profile 用 profiles/web）
- insert:
    - id: prompt-injector
      name: dsh-prompt-injector
      config:
        enabled: true
        skipTrivial: true
        prompts:
          - id: my-rule
            title: My rule
            text: |
              [my-rule] Before answering, judge: does this round need it?
              ...
            enabled: true
```

### 提示词示例（非内置）

插件自带列表为**空**——机制是通用的，内容由你定。以下两条来自真实部署，可直接复制改造。「图谱·Wiki 提醒」（`everyTurn`；代码图谱 + wiki 先查）示范「先判断再执行」的写法：

```text
[graph-wiki requirement] 本轮开始，先判断是否需要查图谱/Wiki，再决定是否执行——不是每轮都要查：
① 编码任务（本轮要改代码）→ 消费图谱：目标仓库先 `code-review-graph update` 刷新（无图谱则自动建库），然后 `crg search/impact/stats` 查询（多仓库自动发现：--repo <别名|路径> > 当前目录 .git 根 > 兜底 mem0_falkordb；`crg xsearch` 全仓搜索），深层结构用 graphify 查询（graphify-mcp 5566）。只改文档/纯叙述/无代码改动则跳过刷新。
② 技术事实类问题（版本/行为/配置/术语/流程步骤）→ 先 `gmcp search '{"query":"..."}'` 查 wiki（score≥0.45 取前 3 页，读页后再答，标注 [[wikilink]] 来源）。
③ 纯闲聊、纯算术、无事实成分的简单操作 → 跳过，直接回答。
若不确定属于哪类：宁可查一次（gmcp 或 crg 成本低），不要凭记忆给过时答案。
```

其中引用的命令（`crg`、`graphify`、`gmcp`）属于该部署自建的图谱/wiki 工具链——请替换为你环境里实际可用的命令。

「压缩后提醒」（`postCompaction`）在每次压缩后的下一轮注入一次——早期原文已不可恢复：

```text
[上下文已压缩] 本轮之前发生过 compaction，早期原文不可恢复。
涉及历史事实、报错原文、文件路径、此前决定时，先 mem0_search 或重读相关文件核实，勿凭印象引用。
```

## 编写好的提示词

插件的价值取决于每条提示词的**写法**。实践检验过的建议：

1. **写判断条件，而不仅是动作。** 「编码前刷新图谱」单独出现会过度触发；补上跳过分支：「…除非本轮只动文档/叙述」。
2. **显式允许跳过。** 不含事实内容、不涉代码的轮次应该被告知「直接回答即可」——否则一条听起来强制的提示词每轮都在烧 token 和注意力。
3. **给不确定性一个兜底。** 「不确定属于哪类时，查一次很便宜——不要凭记忆给过时答案」。
4. **保持简短。** 每条一屏以内；长篇大论会被扫读而非遵守。
5. **考虑频率。** `everyTurn` 提示词**每轮**注入。规则只对特定任务类型相关也没问题（模型按判断文本过滤），但别堆叠太多长提示词；只在上下文压缩后才有意义的规则请选 `postCompaction`。

## 开发与测试

```bash
npm test                              # 下面全部按序运行
node --test test/entry.test.mjs       # 真宿主入口加载 + 0.4 区间/兼容闸 + 三处键集合一致（先跑）
node --test test/v4-admission.test.mjs # 真实 V4 准入/编解码校验注入消息
node --test test/smoke.mjs            # host 逻辑：默认值/归一化/注入决策/压缩代际
node --test test/entry-smoke.mjs      # host 入口加载 + pre-step/compaction 端到端
node test/client-smoke.mjs            # client bundle：slot 契约/翻译/summary+page 双视图/trigger 下拉
```

结构：

- `src/index.js` — 插件入口：导出 `Config`（volatile 字段），经 `ctx.inject(['settings'])` 调 `settings.configure({ auto: false }, fiber)`；`agent/pre-step` 注入 + agent hooks/backfill。
- `src/logic.js` — 零依赖纯逻辑（默认提示词 / `normPrompts` / `isTrivialPrompt` / `makePromptMessage` / `shouldInject` / `selectPrompts` 代际选择器）。
- `lib/client.js` — 设置卡（总开关 + 琐碎过滤 + 提示词列表编辑器），在 `plugins.item` 注册并结合 0.4 的 `summary`（描述）与 `page`（表单）双视图，`PInj_` 前缀样式防冲突。

## 许可

[MIT](LICENSE)
