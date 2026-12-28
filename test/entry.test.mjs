/**
 * dsh-prompt-injector 宿主入口契约测试（DSH 0.4 专用）。
 *
 * 直接 import('../src/index.js')，覆盖真实加载路径、导出形状与声明面：
 * - inject 必须只命名真实存在的服务（写错服务名插件会永远 pending）；
 * - Config 必须导出且可热编辑字段必须 .volatile()（0.4 dsh-settings 按入口枚举）；
 * - 0.4 兼容闸只读顶层 engines.dsh（缺失才回退 @deepseek-ai/dsh* peers），
 *   includePrerelease=true；本仓顶层 engines.dsh 与 dsh.engines.dsh/peers 必须逐字一致；
 * - 设置卡文案与 host schema 默认值一致；pre-step 返回保留决策的其他字段。
 *
 * 只支持 DSH 0.4.x：旧 0.1/0.2/0.3 兼容段一律移除（用户要求不考虑旧版）。
 */
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'

const PASS = []
const ok = (label) => { PASS.push(label); console.log('  ✓ ' + label) }
const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

// ---------------------------------------------------------------------------
// 1. 真实入口加载（P0 守卫）
// ---------------------------------------------------------------------------
const mod = await import('../src/index.js')
const { PROMPT_INJECTOR_SOURCE_KIND } = await import('../src/logic.js')
assert.equal(typeof mod.apply, 'function', 'src/index.js 必须导出 apply 函数')
assert.equal(typeof mod.PROMPT_INJECTOR_NAMESPACE, 'string', 'src/index.js 必须导出设置命名空间常量')
assert.equal(mod.PROMPT_INJECTOR_NAMESPACE, 'prompt-injector', '设置命名空间必须是 prompt-injector（小写连字符标识符）')
assert.ok(Array.isArray(mod.inject), 'inject 必须是数组')
for (const svc of mod.inject) assert.equal(typeof svc, 'string', 'inject 项必须是字符串')
assert.deepEqual([...mod.inject].sort(), ['agents'], 'inject 面必须恰为 agents（settings 经 apply 内 ctx.inject 等待式注入，不写进顶层声明）')
assert.ok(mod.Config, 'src/index.js 必须导出 Config（0.4 settings 命名空间来源）')
for (const key of ['enabled', 'skipTrivial', 'prompts']) {
  assert.equal(mod.Config.dict?.[key]?.meta?.volatile, true, 'Config.' + key + ' 必须 .volatile()（0.4 热编辑契约）')
}
ok('宿主入口真实 import 成功（apply / 命名空间 / inject / Config 导出 + volatile 齐备）')

// ---------------------------------------------------------------------------
// 2. package.json 声明面
// ---------------------------------------------------------------------------
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
assert.equal(typeof pkg.version, 'string', 'package.json 缺 version')
assert.equal(pkg.version, '0.4.0', '本次适配 0.4 的插件版本应为 0.4.0（npm 版本独立于宿主版本）')
assert.equal(pkg.type, 'module', '必须是 ESM 包')
assert.equal(pkg.exports['.'], './src/index.js', 'exports["."] 必须指向宿主入口')
assert.equal(pkg.exports['./client'], './lib/client.js', 'exports["./client"] 必须指向 client bundle')
assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml', 'dsh.bundle.patch 必须声明（装上≠挂载：无声明不进组合树）')
assert.equal(pkg.dsh.client.platform, 'web', 'dsh.client.platform 必须是 web')
ok('package.json 入口/导出/挂载声明齐备，版本号 0.4.0')

// ---------------------------------------------------------------------------
// 3. 兼容区间：只覆盖 DSH 0.4.x
// ---------------------------------------------------------------------------
const range = pkg.engines && pkg.engines.dsh
assert.equal(typeof range, 'string', 'package.json 缺顶层 engines.dsh 声明（0.4 宿主闸第一优先级）')
assert.equal(pkg.engines.dsh, '>=0.4.0-alpha.0 <0.5.0-0', '顶层 engines.dsh 必须精确覆盖 0.4 预发布/正式版且排除 0.5 预发布')
assert.equal(pkg.dsh.engines.dsh, range, 'dsh.engines.dsh 必须与顶层 engines.dsh 逐字一致')
assert.equal(pkg.peerDependencies['@deepseek-ai/dsh'], range, 'peerDependencies 的 dsh 必须与 engines.dsh 逐字一致')
assert.equal(pkg.peerDependencies['@deepseek-ai/dsh-settings'], range, 'peerDependencies 的 dsh-settings 必须与 engines.dsh 逐字一致')
ok('package.json 声明了 0.4-only 兼容区间：' + range)

/** 手写 semver 比较器：只处理本仓区间用到的 >= / < 与预发布形状。 */
function parseVersion(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(String(v).trim())
  if (!m) throw new Error('unparseable version: ' + v)
  return { nums: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4] ? m[4].split('.') : [] }
}
function cmpPre(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i]; const y = b[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const nx = /^\d+$/.test(x); const ny = /^\d+$/.test(y)
    if (nx && ny) { if (Number(x) !== Number(y)) return Number(x) < Number(y) ? -1 : 1; continue }
    if (nx !== ny) return nx ? -1 : 1
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}
function compare(a, b) {
  for (let i = 0; i < 3; i += 1) if (a.nums[i] !== b.nums[i]) return a.nums[i] < b.nums[i] ? -1 : 1
  if (a.pre.length === 0 && b.pre.length === 0) return 0
  if (a.pre.length === 0) return 1
  if (b.pre.length === 0) return -1
  return cmpPre(a.pre, b.pre)
}
/** npm semver 严格模式的预发布可见性规则：预发布版本只被区间内含同 [M,m,p] 预发布的区间满足。 */
function preReleaseVisible(version, comparators) {
  if (version.pre.length === 0) return true
  return comparators.some((c) => {
    const mv = parseVersion(c.version)
    return mv.nums[0] === version.nums[0] && mv.nums[1] === version.nums[1] && mv.nums[2] === version.nums[2] && mv.pre.length > 0
  })
}
function satisfies(version, rng, includePrerelease = false) {
  const v = parseVersion(version)
  for (const group of String(rng).split('||')) {
    const parts = group.trim().split(/\s+/).filter(Boolean)
    const comparators = []
    let groupOk = true
    for (const part of parts) {
      const m = /^(>=|<=|>|<|=)?\s*(.+)$/.exec(part)
      const op = m[1] || '='
      comparators.push({ op, version: m[2] })
      const c = compare(v, parseVersion(m[2]))
      if (op === '>=' && c < 0) groupOk = false
      else if (op === '<=' && c > 0) groupOk = false
      else if (op === '>' && c <= 0) groupOk = false
      else if (op === '<' && c >= 0) groupOk = false
      else if (op === '=' && c !== 0) groupOk = false
    }
    if (groupOk && (includePrerelease || preReleaseVisible(v, comparators))) return true
  }
  return false
}

// 三列：版本、严格模式（pnpm 安装期）、宿主闸模式（includePrerelease，决定能否加载）。
const TABLE = [
  ['0.4.0-alpha.0', true, true],
  ['0.4.0-beta.1', true, true],
  ['0.4.0-rc.1', true, true],
  ['0.4.0', true, true],
  ['0.4.1', true, true],
  ['0.4.99', true, true],
  // 分叉行：0.4.1-rc.1 不在区间预发布元组 0.4.0 内（严格模式拒），宿主 includePrerelease 放行
  ['0.4.1-rc.1', false, true],
  // 上界 <0.5.0-0 连 0.5 预发布一并拦住（两种模式都拒）
  ['0.5.0-0', false, false],
  ['0.5.0-alpha.0', false, false],
  ['0.5.0-rc.1', false, false],
  ['0.5.0', false, false],
  ['0.5.1', false, false],
  ['1.0.0', false, false],
  // 旧版本线全部拒绝（只适配新版）
  ['0.3.0-rc.1', false, false],
  ['0.3.0', false, false],
  ['0.2.2-alpha.0', false, false],
  ['0.2.2', false, false],
  ['0.1.8', false, false],
  ['0.1.7-rc.2', false, false],
  ['0.0.1', false, false]
]
for (const [version, expectStrict, expectHost] of TABLE) {
  assert.equal(satisfies(version, range, false), expectStrict, '严格模式对 ' + version + ' 的判定应为 ' + expectStrict + '（区间=' + range + '）')
  assert.equal(satisfies(version, range, true), expectHost, '宿主闸模式对 ' + version + ' 的判定应为 ' + expectHost + '（区间=' + range + '）')
}
ok('判定表 ' + TABLE.length + ' 行逐行通过（严格模式 + 宿主闸模式；0.4.x 放行、0.5 预发布及旧线全部拒绝）')

// 交叉验证：内置判定器与真实 semver 逐行一致（宿主不可解析则显式打印跳过，不假绿）。
const req = createRequire(import.meta.url)
function loadSemver() {
  for (const candidate of ['semver', '@deepseek-ai/dsh/node_modules/semver']) {
    try { return req(candidate) } catch { /* next */ }
  }
  try {
    const pnpmDir = join(root, 'node_modules', '.pnpm')
    for (const entry of readdirSync(pnpmDir)) {
      if (!entry.startsWith('semver@')) continue
      try { return req(join(pnpmDir, entry, 'node_modules', 'semver')) } catch { /* next */ }
    }
  } catch { /* .pnpm absent */ }
  return null
}
const semver = loadSemver()
const allowMissingHostDeps = process.env.DSH_PI_ALLOW_MISSING_HOST_DEPS === '1'
if (semver && typeof semver.satisfies === 'function') {
  for (const [version, expectStrict, expectHost] of TABLE) {
    assert.equal(semver.satisfies(version, range), expectStrict, '真实 semver（严格模式）对 ' + version + ' 的判定与内置判定表不一致')
    assert.equal(semver.satisfies(version, range, { includePrerelease: true }), expectHost, '真实 semver（includePrerelease）对 ' + version + ' 的判定与内置判定表不一致')
  }
  ok('内置判定器与真实 semver.satisfies 逐行一致（' + TABLE.length + ' 行 × 两种模式）')
} else if (allowMissingHostDeps) {
  ok('semver 不可解析，按 DSH_PI_ALLOW_MISSING_HOST_DEPS=1 显式跳过交叉验证')
} else {
  throw new Error('semver 不可解析：拒绝假绿；安装 devDependencies 或显式设置 DSH_PI_ALLOW_MISSING_HOST_DEPS=1')
}

// peer 版本对齐 0.4.0-rc.1 宿主运行时（schemastery 3.21.0、React 19.3.1）。
const peerSchema = pkg.peerDependencies['@deepseek-ai/schemastery']
assert.equal(typeof peerSchema, 'string', 'peerDependencies 缺 @deepseek-ai/schemastery')
assert.equal(peerSchema, '~3.21.0', 'schemastery peer 必须为 ~3.21.0（宿主 0.4.0-rc.1 自带 3.21.0）')
assert.equal(pkg.peerDependencies.react, '^19.3.1', 'react peer 必须为 ^19.3.1（宿主 0.4 客户端运行时 React 19.3）')
if (semver && typeof semver.satisfies === 'function') {
  assert.equal(semver.satisfies('3.21.0', peerSchema), true, 'schemastery peer 必须覆盖宿主 3.21.0')
  assert.equal(semver.satisfies('19.3.1', pkg.peerDependencies.react), true, 'react peer 必须覆盖宿主 19.3.1')
}
ok('peerDependencies 同步：schemastery ~3.21.0、react ^19.3.1')

// ---------------------------------------------------------------------------
// 3b. 宿主真闸函数（真实 dsh-app-boot 的 evaluatePluginCompatibility）
// ---------------------------------------------------------------------------
function loadHostGate() {
  const candidates = ['@deepseek-ai/dsh-app-boot', '@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-app-boot']
  for (const candidate of candidates) {
    try { return req(candidate) } catch { /* next */ }
  }
  try {
    const pnpmDir = join(root, 'node_modules', '.pnpm')
    for (const entry of readdirSync(pnpmDir)) {
      if (!entry.startsWith('@deepseek-ai+dsh-app-boot@')) continue
      try { return req(join(pnpmDir, entry, 'node_modules', '@deepseek-ai', 'dsh-app-boot')) } catch { /* next */ }
    }
  } catch { /* .pnpm absent */ }
  return null
}
const gate = loadHostGate()
const OLD_RANGE = '>=0.2.2-rc.1 <0.4.0-0'
if (gate && typeof gate.evaluatePluginCompatibility === 'function' && typeof gate.getDshRuntimeVersion === 'function') {
  const runtime = gate.getDshRuntimeVersion()
  assert.match(runtime, /^0\.4\./, '开发依赖宿主版本应为 0.4.x（实际 ' + runtime + '）')
  assert.equal(gate.evaluatePluginCompatibility(pkg, {}, runtime), undefined, '宿主真闸（evaluatePluginCompatibility）拒绝了本 manifest')
  for (const bad of ['0.5.0', '0.5.0-alpha.0', '0.3.0-rc.1', '0.3.0']) {
    const rejected = gate.evaluatePluginCompatibility(pkg, {}, bad)
    assert.ok(rejected && rejected.requirements, '反证失败：宿主真闸居然放行 ' + bad + '（检查恒绿，无效）')
  }
  // 0.4 闸语义：顶层 engines.dsh 存在时优先、peers 被忽略；只有缺失时才回退 @deepseek-ai/dsh* peers。
  const enginesOverride = { ...pkg, engines: { ...pkg.engines, dsh: OLD_RANGE } }
  const rejectedByEngines = gate.evaluatePluginCompatibility(enginesOverride, {}, runtime)
  assert.ok(rejectedByEngines && rejectedByEngines.requirements, '顶层 engines.dsh 存在时必须由它单独判定（旧区间应被拒）')
  const engines = { ...pkg.engines }; delete engines.dsh
  const fallbackManifest = { ...pkg, engines }
  assert.equal(gate.evaluatePluginCompatibility(fallbackManifest, {}, runtime), undefined, '顶层 engines.dsh 缺失时应回退 peers 并放行 0.4')
  const fallbackOld = { ...fallbackManifest, peerDependencies: { ...pkg.peerDependencies, '@deepseek-ai/dsh': OLD_RANGE, '@deepseek-ai/dsh-settings': OLD_RANGE } }
  const rejectedByPeers = gate.evaluatePluginCompatibility(fallbackOld, {}, runtime)
  assert.ok(rejectedByPeers && rejectedByPeers.requirements, '顶层 engines.dsh 缺失时旧 peers 区间应被真闸拒绝')
  ok('宿主真闸（runtime=' + runtime + '）放行本 manifest；0.5/0.3 拒绝；engines.dsh 优先、缺失回退 peers 语义已钉住')
} else if (allowMissingHostDeps) {
  ok('宿主 dsh-app-boot 发包不可解析 → 按 DSH_PI_ALLOW_MISSING_HOST_DEPS=1 显式跳过真闸检查（复刻判定器已在第 3 节覆盖）')
} else {
  throw new Error('宿主 dsh-app-boot 发包不可解析：拒绝假绿（安装 devDependencies，或显式设置 DSH_PI_ALLOW_MISSING_HOST_DEPS=1）')
}

// ---------------------------------------------------------------------------
// 4. apply 端到端：真入口 + 最小桩，断言 0.4 接线与默认语义
// ---------------------------------------------------------------------------
function makeCtx() {
  const seen = { listeners: new Map(), injects: [], configure: 0, autoPolicy: undefined, owner: undefined }
  const settingsStub = {
    configure(presentation, owner) {
      seen.configure += 1
      seen.autoPolicy = presentation && presentation.auto
      seen.owner = owner
      return () => {}
    }
  }
  const ctx = {
    logger: { debug: () => {}, info: () => {}, warn: () => {} },
    fiber: { id: 'test-fiber' },
    effect: (fn) => { fn(); return () => {} },
    on: (evt, fn) => { seen.listeners.set(evt, fn); return () => {} },
    inject: (services, cb) => { seen.injects.push(services); cb({ settings: settingsStub, effect: ctx.effect, on: ctx.on, fiber: ctx.fiber }); return () => {} }
  }
  return { ctx, seen }
}

// 4a. 未配置（config 空对象）→ 默认 enabled/skipTrivial=true，prompts 空 = 零注入
{
  const { ctx, seen } = makeCtx()
  mod.apply(ctx, {})
  assert.equal(seen.configure, 1, 'apply 必须经 ctx.inject(["settings"]) 调 settings.configure 一次')
  assert.equal(seen.autoPolicy, false, '必须注册 {auto:false}（关闭宿主自动默认页，卡片由 client 半提供）')
  assert.equal(seen.owner, ctx.fiber, 'settings.configure 第二个参数必须是插件插件 owner fiber（0.4 展示策略归属）')
  assert.deepEqual(seen.injects, [['settings']], 'apply 内必须等待式注入 settings 服务')
  const agent = { id: 'session-1', ctx: { on: (evt, fn) => { seen.listeners.set('agent:' + evt, fn); return () => {} } } }
  seen.listeners.get('agent/created')({ agent })
  const preStep = seen.listeners.get('agent:agent/pre-step')
  assert.equal(typeof preStep, 'function', 'agent 上应挂 pre-step handler')
  const out = await preStep({ messages: [{ source: { kind: 'user' }, content: [{ type: 'text', text: '帮我改代码' }] }] }, async () => ({ kind: 'enter', messages: [{ id: 'm0' }] }))
  assert.equal(out.messages.length, 1, '默认空提示词列表 ⇒ 不注入任何提醒（开源默认：只留机制）')
  ok('apply 端到端：默认空列表 = 零注入（未配置不产生噪音）')
}

// 4b. 显式空数组 → 保持空（删光即停注，不偷偷回退默认）
{
  const { ctx, seen } = makeCtx()
  mod.apply(ctx, { enabled: true, skipTrivial: true, prompts: [] })
  const agent = { id: 'session-2', ctx: { on: (evt, fn) => { seen.listeners.set('agent:' + evt, fn); return () => {} } } }
  seen.listeners.get('agent/created')({ agent })
  const preStep = seen.listeners.get('agent:agent/pre-step')
  const out = await preStep({ messages: [{ source: { kind: 'user' }, content: [{ type: 'text', text: '帮我改代码' }] }] }, async () => ({ kind: 'enter', messages: [{ id: 'm0' }] }))
  assert.equal(out.messages.length, 1, '显式空数组必须保持空（P1 历史缺陷回归）')
  ok('apply 端到端：显式空数组保持为空（删光不回落默认）')
}

// 4c. 配置条目 → 注入 notice 行（summary 只放标题，不带 UI 前缀）
// 0.4：volatile 字段经 apply 收到 {get()} 活引用——同时验证解引用。
{
  const { ctx, seen } = makeCtx()
  const volatileOf = (v) => ({ get: () => v })
  mod.apply(ctx, { enabled: volatileOf(true), skipTrivial: volatileOf(true), prompts: volatileOf([{ id: 'a', title: 'Pre-check', text: 'body', enabled: true }]) })
  const agent = { id: 'session-3', ctx: { on: (evt, fn) => { seen.listeners.set('agent:' + evt, fn); return () => {} } } }
  seen.listeners.get('agent/created')({ agent })
  const preStep = seen.listeners.get('agent:agent/pre-step')
  const out = await preStep({ messages: [{ source: { kind: 'user' }, content: [{ type: 'text', text: '帮我改代码' }] }] }, async () => ({ kind: 'enter', messages: [{ id: 'm0' }] }))
  assert.equal(out.messages.length, 2, '应注入一条 notice 行')
  const notice = out.messages[1]
  assert.equal(notice.role, 'user', 'notice 必须是 user 角色消息')
  assert.equal(notice.source.kind, PROMPT_INJECTOR_SOURCE_KIND, 'source.kind 必须是生产者自有 kind（V4 契约）')
  assert.equal(notice.source.kind, 'plugin:dsh-prompt-injector', '取 plugin:<包名> 命名空间形态')
  assert.equal(notice.source.plugin, undefined, 'V4 不再使用 V3 的 plugin 字段')
  assert.equal(notice.source.form, 'notice', "source.form 必须是 'notice'（漏了就失去折叠注入行形态）")
  assert.equal(notice.source.summary, 'Pre-check', 'summary 只放标题，前缀由 UI 自动拼')
  ok('apply 端到端：注入形态 = user / kind:plugin:<包名> / form:notice / summary=标题')
}

// 4d. 注入链路健壮性：下游抛错不重放（next 只调一次）、非 enter / 缺 messages 直接回退
// 0.4：waterfall 决策对象携带额外字段（如 assembly/selection/toolStep）时只替换 messages。
{
  const { ctx, seen } = makeCtx()
  mod.apply(ctx, { enabled: true, skipTrivial: true, prompts: [{ id: 'a', title: 'T', text: 'body', enabled: true }] })
  const agent = { id: 'session-4', ctx: { on: (evt, fn) => { seen.listeners.set('agent:' + evt, fn); return () => {} } } }
  seen.listeners.get('agent/created')({ agent })
  const preStep = seen.listeners.get('agent:agent/pre-step')
  let calls = 0
  const boom = new Error('downstream failed')
  await assert.rejects(
    () => preStep({ messages: [{ source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] }] }, async () => { calls += 1; throw boom }),
    /downstream failed/,
    '下游抛错必须向上传播'
  )
  assert.equal(calls, 1, '下游链节只能执行一次（重放会双副作用）')
  const passthrough = await preStep({ messages: [] }, async () => ({ kind: 'enter' }))
  assert.deepEqual(passthrough, { kind: 'enter' }, 'decision 无 messages 时必须原样回退')
  const rejected = await preStep({ messages: [{ source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] }] }, async () => ({ kind: 'reject' }))
  assert.equal(rejected.kind, 'reject', 'kind 非 enter 时必须原样回退')
  const extra = await preStep(
    { messages: [{ source: { kind: 'user' }, content: [{ type: 'text', text: '帮我看一下这个报错' }] }] },
    async () => ({ kind: 'enter', messages: [{ id: 'm0' }], assembly: { id: 'asm' }, selection: { provider: 'deepseek' }, toolStep: 2 })
  )
  assert.equal(extra.kind, 'enter')
  assert.deepEqual(extra.assembly, { id: 'asm' }, '必须保留决策的 assembly 字段')
  assert.deepEqual(extra.selection, { provider: 'deepseek' }, '必须保留决策的 selection 字段')
  assert.equal(extra.toolStep, 2, '必须保留决策的 toolStep 字段')
  assert.equal(extra.messages.length, 2, '注入后 messages 为原消息 + 提醒')
  ok('注入链路健壮性：next 单次调用 / 非 enter 原样回退 / 0.4 额外决策字段保留')
}

// ---------------------------------------------------------------------------
// 5. 三处键集合一致性（host schema ↔ client FIELDS ↔ 实际生效语义）
// ---------------------------------------------------------------------------
{
  const hostSrc = readFileSync(join(root, 'src', 'index.js'), 'utf8')
  const clientSrc = readFileSync(join(root, 'lib', 'client.js'), 'utf8')
  const logicSrc = readFileSync(join(root, 'src', 'logic.js'), 'utf8')
  const configBlock = /const Config = z\.object\(\{([\s\S]*?)\n\}\)/.exec(hostSrc)
  assert.ok(configBlock, 'src/index.js 里找不到 Config schema（键集合守卫失效）')
  const hostKeys = [...configBlock[1].matchAll(/^\s{2}([A-Za-z_][\w]*):/gm)].map((m) => m[1]).sort()
  assert.deepEqual(hostKeys, ['enabled', 'prompts', 'skipTrivial'], 'host Config 键集合漂移')
  const fieldsBlock = /const FIELDS = \[([\s\S]*?)\n    \]/.exec(clientSrc)
  assert.ok(fieldsBlock, 'lib/client.js 里找不到 FIELDS（键集合守卫失效）')
  const clientKeys = [...fieldsBlock[1].matchAll(/key:\s*"([^"]+)"/g)].map((m) => m[1]).sort()
  assert.deepEqual(clientKeys, hostKeys, 'client FIELDS 键集合必须与 host Config 键集合逐键相等')
  const promptBlock = /const PromptSchema = z\.object\(\{([\s\S]*?)\n\}\)/.exec(hostSrc)
  assert.ok(promptBlock, 'src/index.js 里找不到 PromptSchema')
  const promptKeys = [...promptBlock[1].matchAll(/^\s{2}([A-Za-z_][\w]*):/gm)].map((m) => m[1]).sort()
  assert.deepEqual(promptKeys, ['enabled', 'id', 'text', 'title', 'trigger'], 'PromptSchema 键集合漂移')
  for (const [label, src] of [['src/index.js', hostSrc], ['src/logic.js', logicSrc], ['lib/client.js', clientSrc]]) {
    assert.ok(src.includes('postCompaction'), label + ' 缺 postCompaction 字面量（trigger 枚举漂移）')
    assert.ok(src.includes('everyTurn'), label + ' 缺 everyTurn 字面量（trigger 枚举漂移）')
  }
  assert.ok(/p\.trigger === 'postCompaction' \? 'postCompaction' : 'everyTurn'/.test(logicSrc), 'logic.js trigger 归一化方向漂移')
  assert.ok(/trigger:\s*p && p\.trigger === "postCompaction" \? "postCompaction" : "everyTurn"/.test(clientSrc), 'client trigger 归一化方向漂移')
  ok('三处键集合逐键相等（host Config ↔ client FIELDS ↔ PromptSchema）+ trigger 枚举三处一致')
}

// ---------------------------------------------------------------------------
// 6. 依赖卫生（无安装脚本副作用 / 无原生编译 / 零 runtime dependencies）
// ---------------------------------------------------------------------------
{
  const scripts = pkg.scripts || {}
  for (const key of ['preinstall', 'install', 'postinstall', 'prepare', 'prepublishOnly']) {
    assert.equal(scripts[key], undefined, '包内不得声明安装类脚本副作用：' + key)
  }
  assert.equal(pkg.dependencies, undefined, '本插件零运行时 dependencies（只声明 peerDependencies）')
  assert.equal(pkg.optionalDependencies, undefined, '不得声明 optionalDependencies')
  ok('依赖卫生：无安装脚本、无 runtime dependencies（peer-only）')
}

console.log('\n全部通过: ' + PASS.length + ' 组、断言 ' + TABLE.length + ' 行判定表交叉验证')
