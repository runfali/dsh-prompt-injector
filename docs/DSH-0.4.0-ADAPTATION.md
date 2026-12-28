# dsh 0.4.0-rc.1 适配（prompt-injector 0.4.0 适配轮）

对象：本机桌面端 `D:\DeepSeek Harness\`。判据：`resources/app.asar/dsh/package.json` 的
`name=@deepseek-ai/dsh-desktop-runtime` / `version=0.4.0-rc.1`，与同树 `@deepseek-ai/dsh`、
`@deepseek-ai/dsh-settings`、`@deepseek-ai/dsh-app-boot` 等包版本 `0.4.0-rc.1`。

本轮基线：dsh 0.3.0-rc.1（见 [DSH-0.3.0-ADAPTATION.md](DSH-0.3.0-ADAPTATION.md)）。按用户要求，
本轮只适配当前新版，**不再兼容 0.3 及更早版本**。

> 取证方式：0.4.0-rc.1 是二进制安装版，无源码 diff。经 Electron `ELECTRON_RUN_AS_NODE=1`
> 直接读取 `resources/app.asar` 内各包源码；用宿主自身的 `@deepseek-ai/dsh-app-boot`
> `evaluatePluginCompatibility` 验证版本闸；并起一个隔离 `DSH_HOME` 的 0.4 web profile 做运行时验收。

## 一、结论速览

| 面 | 0.4.0-rc.1 实测 | 本轮处理 |
|---|---|---|
| 兼容闸读取顺序 | 顶层 `engines.dsh` 存在则独自判定，忽略 peers；缺失时才遍历 `@deepseek-ai/dsh*` peers | 在 `package.json` 顶层新增 `engines.dsh`，并与 `dsh.engines.dsh`、两个 dsh peer 逐字一致 |
| 闸的 semver 模式 | `satisfies(runtime, range, { includePrerelease: true })` | 区间取 `>=0.4.0-alpha.0 <0.5.0-0`；真闸对 0.4.0-rc.1/0.4.0 PASS，对 0.5.0/0.5.0-alpha.0/0.3.0/0.3.0-rc.1 REJECT |
| `settings.configure({auto:false}, ctx.fiber)` | `dsh-settings` 签名与 presentation 策略不变；`auto:false` 仍注册为 active namespace | 逻辑不变；隔离宿主 `/api/settings/describe` 实测返回 `prompt-injector`（`autoGenerate:false`） |
| volatile 热编辑 | `schemastery` 3.21.0 仍支持 `.volatile()` / `createVolatile`；`dsh-settings` 仍经 `configEditor.edit` 原地提交 | `Config` 的 `enabled`/`skipTrivial`/`prompts` 保持 `.volatile()`，`readField` 现读 `.get()`；零改动 |
| `agent/pre-step` waterfall | `next()` 返回 `{kind:"enter",messages}`，宿主随后附加 `assembly`/`selection`/`toolStep`；下游不得丢掉这些字段 | 返回改为 `{ ...decision, kind: "enter", messages: [...decision.messages, ...reminders] }`，保留其余决策字段 |
| `agent/created` / `session/event` / `session/disposed` | 事件名、载荷与 `session.id` 形态保持；`compaction/summary` 仍由 `session.append` 写入 | 逻辑不变 |
| 聊天消息 V4 契约 | 真实 source 形状为 `{kind:"plugin:dsh-prompt-injector", form:"notice", summary}`，写盘经 V4 原生准入校验 | `src/logic.js` 的 `makePromptMessage` 保持生产者自有 kind；`test/v4-admission.test.mjs` 用宿主 v4 codec 往返验证 |
| `plugins.item` 槽位 | 0.4 插件管理页同一入口先渲染 `view:"summary"`（列表描述）、再渲染 `view:"page"`（详情配置页），详情视图不再是旧名 `detail` | 修复 `PromptInjectorCard` 条件早退导致 `useState` hooks 顺序随视图切换而变的问题：`useState` 移到 `view==="summary"` 早退之前 |
| `configForms` / `slots` / `locale` | `get(ns)` 的控制器快照含 `status/value/base/user/revision/writable`；`whileServed`、`slots.inject/register`、`locale.register/bind` 签名不变 | `lib/client.js` 的注入与注册链路保持；冒烟测试按 0.4 快照形状更新 |
| React | 宿主客户端内置 **React 19.3.1** | `react` peer 改 `^19.3.1`；代码只用 `useState`/`useSyncExternalStore`/jsx-runtime |
| `schemastery` | 宿主自带 **3.21.0** | peer 改 `~3.21.0`，devDependencies 对齐 3.21.0 |

## 二、升级契约逐条核对

- **版本声明与安装闸**：0.4 的 `dsh-app-boot` / `dsh-plugin-manager` 只读 `manifest.engines.dsh`；若无顶层
  `engines.dsh` 才回退 `@deepseek-ai/dsh*` peers。旧区间 `<0.4.0-0` 会拒绝 0.4.0-rc.1，因此必须改区间。
  本轮在 `package.json` 同时写顶层 `engines.dsh`、历史兼容元数据 `dsh.engines.dsh`、以及
  `peerDependencies["@deepseek-ai/dsh"]` / `peerDependencies["@deepseek-ai/dsh-settings"]`，四处逐字相同：
  `>=0.4.0-alpha.0 <0.5.0-0`。上界 `<0.5.0-0` 在严格与 includePrerelease 两种模式下都排除 0.5 预发布。
  真实宿主闸 `evaluatePluginCompatibility` 在 `test/entry.test.mjs` 中直接加载验证。
- **`agent/pre-step` 决策对象**：0.4 交给下游的决策在 `{kind, messages}` 之外还带 `assembly`、`selection`、`toolStep`。
  插件只替换 `messages`；改为展开原决策再覆盖 `kind`/`messages`，避免丢掉宿主字段。下游 `next()` 抛错继续原样
  上抛，不重放；插件自身异常回退原决策。本轮新增测试钉住额外字段保留。
- **设置命名空间**：`Config` 从 host 入口导出，命名空间为 cordis 行 id `prompt-injector`；`apply` 中仍通过
  `ctx.inject(['settings'], sctx => sctx.effect(() => sctx.settings.configure({auto:false}, ctx.fiber)))` 关闭宿主
  自动生成页，由客户端 `plugins.item` 卡片接管。0.4 中 `auto:false` 不影响命名空间出现在 `describe()`。
- **插件页设置卡**：0.4 `dsh-client-ui-plugin-manager` 的 `plugins.item` 同时传 `view:"summary"` 与 `view:"page"`。
  旧卡片先按 `view` 早退返回字符串、之后才调用 `useState`，在两个视图之间切换时会触发 React hooks 顺序错误。
  本轮将 `const [open, setOpen] = useState(true)` 移到 `if (props.view === "summary") return ...` 之前；两个视图均可
  渲染且 `useState` 调用次数保持稳定。
- **V4 消息与压缩事件**：注入消息来源仍为 `plugin:dsh-prompt-injector`（不带旧 `plugin` 字段）；
  `compaction/summary` 仍由 `dsh-compaction-basic` 以 `session.append` 写入，事件数据在 `event.data` 层，
  `session/event` 回调仍为 `(session, event)`。逻辑不变。
- **其余宿主服务**：`ctx.get("agents").list()`、`agent.ctx.on`、`ctx.on("agent/created")` 及 payload `{agent}`、
  `ctx.effect` 托管与销毁、`sctx.settings.configure(presentation, owner)` 的 owner fiber 参数、`ctx.configForms`、
  `ctx.slots.inject/register`、`ctx.locale.register/bind` 在 0.4.0-rc.1 均保持兼容，无需改写入参。

## 三、本轮改动清单

1. `package.json`：版本 `0.3.0` → `0.4.0`；顶层 `engines.dsh` 新增，`dsh.engines.dsh` 与两个 dsh peer 改为
   `>=0.4.0-alpha.0 <0.5.0-0`；`schemastery` peer `~3.21.0`、`react` peer `^19.3.1`；devDependencies 对齐
   `@deepseek-ai/dsh@0.4.0-rc.1`、`@deepseek-ai/dsh-settings@0.4.0-rc.1`、`schemastery@3.21.0`。
2. `src/index.js`：`agent/pre-step` 返回保留决策对象其余字段；注释同步 0.4 契约（其余逻辑零改动）。
3. `src/logic.js`：仅注释订正。
4. `lib/client.js`：修复 `PromptInjectorCard` 的 hooks 顺序（`useState` 前移）；注释同步 0.4 视图/快照语义，其余逻辑不变。
5. `cordis.patch.yml`、`README.md`、`README.zh-CN.md`：安装/兼容说明收敛为仅 0.4.x，补 0.4 验证版本与区间说明。
6. 测试：`test/entry.test.mjs` 重写为 0.4-only（strict + 宿主 includePrerelease 双列判定表、真实 semver 交叉验证、
   真实 `evaluatePluginCompatibility` 正负例、engines 优先/peers 回退、owner fiber、volatile 引用、额外决策字段保留）；
   `test/entry-smoke.mjs` 补 owner 断言与额外字段用例；`test/client-smoke.mjs` 按 0.4 快照（`revision`/`base`）更新并
   新增 `summary`/`page` 双视图与 hooks 次数稳定测试；`test/v4-admission.test.mjs` 注释同步。
7. `pnpm-workspace.yaml`：`pnpm install` 规范化 `minimumReleaseAgeExclude`，纳入 `@deepseek-ai/*@0.4.0-rc.1` 条目
   （与旧条目合并为 `||` 形式）；`package-lock.json` 同步 0.4 依赖。

## 四、验证

- `npm test` 全绿：`entry.test.mjs`（13 组，含 20 行 strict/宿主判定表与真实闸）、`v4-admission.test.mjs`（5 项 + 编解码文件）、
  `smoke.mjs`（11 项）、`entry-smoke.mjs`（6 项）、`client-smoke.mjs`（15 项）。
- 真实宿主 0.4.0-rc.1 隔离 web profile（临时 `DSH_HOME`，bundle 指向本仓 `link:`）：
  - `/` 无令牌返回 401；带启动令牌 303 下发 `dsh-auth-*` 后 `/` 返回 200 HTML；
  - HTML 的客户端模块清单包含 `@runfa.li/dsh-prompt-injector/client.js`；对应 bundle 请求 200（约 29 KB），
    开头即 `window.__ModuleLoader__.load({ id: "@runfa.li/dsh-prompt-injector", ... })`，含 `promptInjector`、`card.title`；
  - `/api/settings/describe` 返回 200 `ok:true`，命名空间含 `prompt-injector`，`autoGenerate:false`，
    `applies:"live"`，schema 为 `{enabled,skipTrivial,prompts}`（默认 `enabled:true`、`skipTrivial:true`、`prompts:[]`），
    `revision:0`、`user:{}`——证明 host 入口已加载且 `settings.configure` 生效；
  - 宿主日志无插件报错。临时目录、测试 profile 与隔离宿主进程已在验收后清理。

## 五、未做 / 边界

- 未修改真实桌面 profile（`C:\Users\Doctor\.dsh\profiles\desktop\package.json` 仍指向 npm 上的 `0.3.0`）；真实桌面
  正在运行的 Electron 宿主需由用户重新安装本版本并重启后才会加载 0.4 适配代码。隔离验收使用同一 0.4.0-rc.1
  宿主包的 web profile。
- 未在真实桌面 UI 中发起带真实模型凭据的多轮对话验证注入文本；注入与压缩代际由 `entry-smoke`/`smoke` 覆盖，
  宿主契约由源码核对、真实版本闸、真实设置 API 与真实客户端 bundle 下发验证。
- 未 commit、未 push、未发布 npm；`pnpm-lock.yaml` 为未跟踪的本地 lock（`.gitignore`），`package-lock.json` 已更新。

---

## 六、后续代码审计补丁（2026-12-27）

本轮适配完成后按用户要求独立审计，复核了 0.4 宿主真实实现（`dsh-settings`、`dsh-client-ui-settings`、`dsh-client-ui-plugin-manager`、`dsh-client-ui-renderer`、`dsh-agent`、`dsh-agent-loop`、`dsh-cordis-host-runner` 等），确认设置命名空间、volatile 活引用、`ConfigFormController`、`plugins.item` 双视图、hooks 绑定、`agent/pre-step`、`session/event`、`session/disposed` 契约均兼容；无 P0/P1。

- `lib/client.js`：`PIForm.actions().save` 捕获 `scope.set/unset` 的 Promise reject 并在 `finally` 中恢复 `saving` / `failed`，避免传输失败后页面永久停在「保存中…」；`projection().status.promptCount` 只统计启用且正文非空的提示词，与 host 注入过滤一致。
- `test/client-smoke.mjs`：新增「保存 reject 可恢复并重试」「启用计数过滤停用/空正文行」两项回归，现为 17 项。
- `test/entry.test.mjs`：`semver` 与宿主 `dsh-app-boot` 不可解析时默认失败，仅 `DSH_PI_ALLOW_MISSING_HOST_DEPS=1` 可显式跳过，避免无依赖环境假绿。
- 详情见 [AUDIT.md](AUDIT.md) 第八轮。

