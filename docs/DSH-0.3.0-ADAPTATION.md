# dsh 0.3.0-rc.1 适配（本仓 0.3.0 适配轮）

对象：本机桌面端 `D:\DeepSeek Harness\`。
判据（两处，只有这两处作数）：`resources/app.asar/dsh/package.json` 的
`name=@deepseek-ai/dsh-desktop-runtime` / `version=0.3.0-rc.1`，与同树
`@deepseek-ai/dsh-app-boot` 包版本 `0.3.0-rc.1`。

> 安装根目录下的 `version` 文件是 Electron 版本，**不是 dsh 版本**；别再拿它跟 package.json 比。

本仓适配基线：dsh 0.2.2-rc.1（见 [DSH-0.2.2-ADAPTATION.md](DSH-0.2.2-ADAPTATION.md)）。

> 取证方式：0.3.0-rc.1 是二进制安装版，无源码 diff。本轮经 Electron `ELECTRON_RUN_AS_NODE=1`
> 感知层直接读 `resources/app.asar` 内各包（普通 pwsh 看不到 asar 内文件），并在进程内
> 解析 `@deepseek-ai/dsh-app-boot` 的 `evaluatePluginCompatibility` 对新旧区间各判一次。

## 一、结论速览

| 面 | 0.3.0-rc.1 实测 | 结论 |
|---|---|---|
| 判定闸读取顺序 | 顶层 `engines.dsh` 存在则独自判定，否则逐条 peer | **未变**（`dsh-app-boot/lib/index.js:7991-7995`） |
| 闸的 semver 模式 | `satisfies(rt, range, { includePrerelease: true })` | **未变**（`:7987-7988`） |
| 旧区间判 0.3.0-rc.1 | 宿主闸 **PASS** / 严格模式 **FAIL** | 与 0.2.1、0.2.2 同因：补段修 pnpm 安装期，不是加载 |
| 新区间判 0.3.0-rc.1 / 0.3.0 | 两模式均 **PASS** | 本轮目标达成 |
| 新区间判 0.4.0 | 两模式均 **REJECT**（两 peer 都报） | 上界 `<0.4.0` 生效 |
| `agent/pre-step`、`agent/created`、`session/event` | 事件名与载荷形态仍在（`dsh-agent-loop`/`dsh-agent`/`dsh-session` 内计数核实） | **未变** |
| `settings.configure({auto:false}, fiber)` | `configure` 仍在 `dsh-settings/lib/index.js` | **未变** |
| volatile 热编辑 | `_commitVolatile` 字符串在 0.3 宿主内 **0 命中**；契约经 `createVolatile`（schemastery 3.20）+ `configEditor.edit`（dsh-settings）保留 | 契约在、实现改名；插件只读活引用，**零改动**（仅订正注释里的旧名） |
| `plugins.item` 槽位 | `dsh-client-ui-settings` 等包内仍在；`whileServed` 接线形态不变 | **未变** |
| `@deepseek-ai/schemastery` | 宿主自带 **3.20.0**；本仓 peer 原为 `~3.18.4 || ~3.19.0` | **补 `~3.20.0`** |
| `react` peer | 宿主 0.3 客户端运行时 **React 19.3**（0.2.x 为 18.3）；本仓代码只用 `useState`/`useSyncExternalStore` + jsx-runtime，无已移除 API | **声明 `^19.3.1`，代码零改动** |
| `src/*`、`lib/client.js` 业务逻辑 | — | **零改动** |

## 二、升级指南逐条核对（宿主 `docs/upgrade-guide/README.md`）

- `v0.2.3-alpha.4/agent-creation-registry`：agent 列表收敛到 `ctx.agents`。本插件只读 `ctx.agents` 枚举做 backfill，从不建 agent → **无影响**。
- `v0.2.3-alpha.3/cordis-listener-removal-snapshot` 与 `cordis-emit-error-isolation`：本插件监听器自包含 try/catch，不 dispose 他人监听、不吞 emit 错误 → **无影响**。
- `v0.2.3-alpha.2/react-19-client-runtime`：要求插件声明 `react`/`react-dom` `^19.3.1`。本插件无 `react-dom` peer（代码不用），`react` 已改 `^19.3.1` → **声明级**。
- `general-settings-group-slots`：只挪了内置 general 页的行；本插件用 `plugins.item` → **无影响**。
- `client-packages-dynamic-plugins`：建议改用各包 `/client` 动态入口，根入口在浏览器仍可用。本插件 client 只 `require("react")` 并经宿主注入的 `ctx` 服务工作 → **根入口照常**，改动态入口留待宿主根入口真正下线时再做。
- `bundle-row-package-selection`、`conversation-focus-kinds`：本插件无 View Definition → **无影响**。

## 三、本轮改动清单

1. `package.json`：版本 `0.2.2-rc.1` → `0.3.0-rc.1`；区间三处（peer dsh、peer dsh-settings、嵌套 `dsh.engines.dsh`）追加 `|| >=0.3.0-alpha.0 <0.4.0` 并保持逐字一致；schemastery peer 增 `~3.20.0`；react peer `^18.0.0` → `^19.3.1`；devDependencies 对齐 `0.3.0-rc.1` / schemastery `3.20.0`。
2. `test/entry.test.mjs`：判定表新增 0.3.0 三行（alpha/rc/正式版全放行），分叉行与排除行前移到 `0.4.0-rc.1` / `0.4.0`；新增旧六段区间反证（`OLD_SIX_CLAUSE`）；peer 覆盖断言增 0.3.0-rc.1，并钉住 schemastery `~3.20.0` 段与 react `^19.3.1` 字面；真闸真负例由 `0.3.0` 改判 `0.4.0`；注释行号同步到 0.3.0-rc.1 实装。
3. `src/index.js`：仅注释订正——`_commitVolatile`（0.3 宿主已无此符号）改为 `configEditor.edit`。逻辑零改动。
4. `README.md` / `README.zh-CN.md`：区间字面、验证版本、上界语义（`<0.4.0`）、三轮成因说明、schemastery/react peer 说明同步。
5. `pnpm-workspace.yaml`：`minimumReleaseAgeExclude` 按 0.2.2 轮同法增补 `@deepseek-ai/*@0.3.0-rc.1`（与 `@0.2.2-rc.1` 逐条配对）。

## 四、验证

- `npm test` 全绿（entry 含判定表双列、旧六段反证、peer 覆盖；smoke/entry-smoke/client-smoke/v4-admission 沿用）。
- Electron 探针：宿主真闸对新区间判 `0.3.0-rc.1`/`0.3.0` PASS、`0.4.0` REJECT；对旧区间判 `0.3.0-rc.1` PASS（证成因是 pnpm 严格模式）。
- 本地 `pnpm install` 后 entry 测试的真闸分支自动启用（校验 `runtime === pkg.version`）。

## 五、未做 / 边界

- 客户端未改用各包 `/client` 动态入口（根入口当前仍可用）；`lib/client.js` 零改动。
- 区间上界取 `<0.4.0`（与历年同惯例：放行当期正式版）；`0.4.0-*` 预发布仍会被宿主闸放行，是 semver 既定语义，如需全拦改 `<0.4.0-0`。
- 未 push（本地提交 + tag `v0.3.0-rc.1`），等明确指令再推。
