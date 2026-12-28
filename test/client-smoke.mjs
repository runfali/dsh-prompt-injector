/**
 * dsh-prompt-injector client bundle 结构加载测试。
 *
 * 运行：node test/client-smoke.mjs
 * 构造最小 window.__ModuleLoader__ + require stub，加载 lib/client.js，
 * 执行 apply，验证：
 * 1. bundle id 与包名一致（dsh-client-modules 契约）
 * 2. locale 词典注册（zh/en 键集合一致、覆盖全部 label/hint/UI 文案）
 * 3. configForms.get 绑定 namespace=prompt-injector（0.4 ConfigFormController）
 * 4. plugins.item 槽位注册：id/locale 正确，inject() 提供 hooks+actions
 * 5. 0.4 双视图：summary 只返回描述、page 渲染完整卡片，且 hooks 调用次数稳定
 * 6. 卡片渲染：展开态包含「添加提示词」按钮、布尔字段、提示词行
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const PASS = []
const ok = (label) => { PASS.push(label); console.log('  ✓ ' + label) }

function makeElement(type, props, ...children) {
  return { type, props: props || {}, children: children.flat().filter((c) => c !== null && c !== undefined) }
}
let renderDepth = 0
function renderTree(node) {
  if (node === null || node === undefined || typeof node === 'string' || typeof node === 'number') return
  if (typeof node.type === 'function') {
    renderDepth += 1
    if (renderDepth > 50) throw new Error('component tree too deep — likely infinite recursion')
    const children = node.type(node.props)
    renderTree(children)
    renderDepth -= 1
    return
  }
  for (const child of node.children || []) renderTree(child)
}
let elementCount = 0
let useStateCalls = 0
const reactStub = {
  useState: (init) => { useStateCalls += 1; return [typeof init === 'boolean' ? true : (typeof init === 'function' ? init() : init), () => {}] },
  useSyncExternalStore: (subscribe, getSnapshot) => {
    subscribe(() => {})
    return getSnapshot()
  }
}
const jsxStub = (type, props) => {
  elementCount += 1
  const pc = props && props.children
  const children = pc === undefined || pc === null ? [] : (Array.isArray(pc) ? pc : [pc])
  return makeElement(type, props, ...children)
}
const jsxsStub = (type, props) => {
  elementCount += 1
  const pc = props && props.children
  const ch = pc === undefined || pc === null ? [] : (Array.isArray(pc) ? pc : [pc])
  return makeElement(type, props, ...ch)
}

const primitivesStub = new Proxy({}, { get: (target, name) => function Icon() {} })

let bundleFactory = null
let bundleId = null
globalThis.window = {
  __ModuleLoader__: {
    load({ id, factory }) {
      bundleId = id
      bundleFactory = factory
    }
  }
}

const requireStub = (specifier) => {
  if (specifier === 'react') return reactStub
  if (specifier === 'react/jsx-runtime') return { jsx: jsxStub, jsxs: jsxsStub }
  if (specifier === '@deepseek-ai/dsh-client-ui-primitives') return primitivesStub
  throw new Error('unexpected require: ' + specifier)
}

new Function('code', 'return eval(code)')(
  readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
)

console.log('== bundle 加载 ==')
assert.equal(bundleId, '@runfa.li/dsh-prompt-injector', 'bundle id 必须等于包名'); ok('bundle id = @runfa.li/dsh-prompt-injector')
assert.ok(bundleFactory, 'factory 存在')

const exportsRef = bundleFactory(requireStub)
assert.equal(exportsRef.inject.length, 3, 'inject 服务数'); ok('exports.inject = [slots, locale, configForms]')

// ---- 桩环境：configForms + locale + slots ----
const localeDicts = {}
let boundNamespace = null
const scopeListeners = new Set()
const scopeState = {
  status: 'ready',
  writable: true,
  revision: 1,
  base: { enabled: true, skipTrivial: true, prompts: [] },
  value: { enabled: true, skipTrivial: true, prompts: [{ id: 'g1', title: '图谱·Wiki 提醒', text: '正文', enabled: true }] },
  user: {}
}
const scopeStub = {
  getSnapshot: () => scopeState,
  subscribe(fn) { scopeListeners.add(fn); return () => scopeListeners.delete(fn); },
  set: async (key, value) => {
    scopeState.user[key] = value
    scopeState.value = Object.assign({}, scopeState.value, { [key]: value })
    scopeListeners.forEach((fn) => fn())
    return true
  },
  unset: async (key) => {
    delete scopeState.user[key]
    scopeState.value = Object.assign({}, scopeState.value)
    delete scopeState.value[key]
    scopeListeners.forEach((fn) => fn())
    return true
  }
}
let slotEntry = null
const slotsStub = {
  // 0.4 契约：inject(key, callback) —— callback 返回 disposer（注册即返回值）
  inject(slot, callback) {
    const reg = callback()
    slotEntry = { slot, reg }
    return () => {}
  },
  register(def, component) { return { def, component } }
}
// 0.4 configForms 契约：get(ns) 返回 ConfigFormController（快照含 status/value/base/user/revision/writable）；
// whileServed(namespaces, register) 在命名空间被服务时执行 register 回调。
const configFormsStub = {
  get(ns) { boundNamespace = ns; return scopeStub },
  whileServed(namespaces, register) { register(); return () => {} }
}
const ctxStub = {
  effect(fn) { return fn() },
  locale: {
    register(ns, dict) { localeDicts[ns] = dict },
    // label thunk 经 locale.bind(NS) 现读（插件列表/配置页标题随 locale 刷新）
    bind(ns) { return (key, params) => { const d = localeDicts[ns] || {}; let v = d[key] || key; if (params && typeof params.n === 'number') v = v.replace('{n}', String(params.n)); return v } }
  },
  configForms: configFormsStub,
  slots: slotsStub
}

exportsRef.apply(ctxStub)

console.log('== locale ==')
const zh = localeDicts['prompt-injector'].zh
const en = localeDicts['prompt-injector'].en
assert.ok(zh, 'zh 词典存在')
assert.ok(en, 'en 词典存在')
for (const key of Object.keys(zh)) {
  assert.ok(Object.prototype.hasOwnProperty.call(en, key), 'en 应含 zh 全部键: ' + key)
}
ok('zh/en 键集合一致 (' + Object.keys(zh).length + ' 键)')
for (const key of ['card.title', 'card.promptCount', 'field.enabled', 'hint.enabled', 'field.skipTrivial', 'hint.skipTrivial', 'field.prompts', 'hint.prompts', 'prompt.add', 'prompt.delete', 'prompt.titlePlaceholder', 'prompt.textPlaceholder', 'prompt.emptyBodyWarn', 'prompt.triggerLabel', 'prompt.triggerEveryTurn', 'prompt.triggerPostCompaction', 'group.general', 'group.prompts']) {
  assert.ok(zh[key], 'zh 翻译键缺失: ' + key)
}
ok('关键翻译键齐全')

console.log('== configForms.get(ns) ==')
assert.equal(boundNamespace, 'prompt-injector', 'namespace 必须 = prompt-injector')
ok('configForms.get 绑定 namespace = prompt-injector')

console.log('== slot ==')
assert.equal(slotEntry.slot, 'plugins.item', 'slot 类型（0.4 设置卡位于插件页 plugins.item）')
const injected = slotEntry.reg
assert.equal(injected.def.name, 'plugins.item')
assert.equal(injected.def.id, 'prompt-injector', '注册 id 必须 = 行 id（ItemDetail 表单按 id 匹配 ns）')
assert.equal(injected.def.locale, 'prompt-injector')
assert.ok(typeof injected.def.label === 'function', 'label thunk 必须提供（列表页标题）')
assert.ok(injected.def.order !== undefined, 'order 必须提供（列表页排序）')
const payload = injected.def.inject()
assert.ok(payload.hooks && payload.hooks.promptInjector, 'hooks.promptInjector 提供')
assert.equal(typeof payload.edit, 'function')
assert.equal(typeof payload.save, 'function')
assert.equal(typeof payload.discard, 'function')
ok('slot 注册契约完整 (hooks.usePromptInjector + actions)')

console.log('== 卡片渲染 ==')
const Card = injected.component
const CardWithHooks = (props) => Card(Object.assign({}, props, {
  usePromptInjector: payload.hooks.promptInjector.getSnapshot
}))
renderTree(jsxStub(CardWithHooks, { t: (k) => zh[k] || k }))
// 收集渲染树文案
const texts = []
function collectText(node) {
  if (node === null || node === undefined) return
  if (typeof node === 'string') { texts.push(node); return }
  if (node.props && typeof node.props.value === 'string' && node.props.value) texts.push(node.props.value)
  if (typeof node.type === 'function') { collectText(node.type(node.props)); return }
  for (const child of node.children || []) collectText(child)
}
collectText(jsxStub(CardWithHooks, { t: (k) => zh[k] || k }), 0)
const joined = texts.join(" ")
for (const needle of ['上下文注入（通用提示词）', '启用注入', '琐碎输入跳过', '提示词列表', '添加提示词', '图谱·Wiki 提醒', '删除', '保存', '触发', '每轮注入']) {
  assert.ok(joined.includes(needle), '渲染文案应含: ' + needle)
}
ok('卡片渲染包含全部控件文案（含提示词行与添加按钮）')

console.log('== 0.4 双视图（plugins.item summary / page） ==')
// 宿主插件页对同一插件分别以 view:'summary'（列表描述）与 view:'page'（配置页，带 form）渲染。
// summary 也必须无条件调用 React hooks，否则视图切换时 hooks 次数变化会触发 React 报错。
const summaryHooksBefore = useStateCalls
const summaryText = CardWithHooks({ t: (k) => zh[k] || k, view: 'summary', form: { ns: 'prompt-injector' } })
assert.equal(summaryText, zh['card.description'], 'summary 视图只返回描述文案')
assert.equal(useStateCalls - summaryHooksBefore, 1, 'summary 视图也必须调用 useState（hooks 不可条件调用）')
const pageHooksBefore = useStateCalls
const pageTree = jsxStub(CardWithHooks, { t: (k) => zh[k] || k, view: 'page', form: { ns: 'prompt-injector' } })
const pageTexts = []
function collectPageText(node) {
  if (node === null || node === undefined) return
  if (typeof node === 'string') { pageTexts.push(node); return }
  if (node.props && typeof node.props.value === 'string' && node.props.value) pageTexts.push(node.props.value)
  if (typeof node.type === 'function') { collectPageText(node.type(node.props)); return }
  for (const child of node.children || []) collectPageText(child)
}
collectPageText(pageTree)
const pageJoined = pageTexts.join(' ')
for (const needle of ['启用注入', '琐碎输入跳过', '提示词列表', '保存']) {
  assert.ok(pageJoined.includes(needle), 'page 视图渲染文案应含: ' + needle)
}
assert.equal(useStateCalls - pageHooksBefore, 1, 'page 视图与 summary 视图的 hooks 调用次数一致')
ok('0.4 双视图：summary 描述 / page 完整表单 / hooks 调用次数稳定')

console.log('== form 保存链路（2026-08-26 第二轮审计固化）==')
const snap = () => payload.hooks.promptInjector.getSnapshot()
assert.equal(snap().shell.dirty, false, '初始不脏')
payload.edit('prompts', snap().prompts.stagedList.concat([{ id: 'x1', title: '新条', text: '内容', enabled: true }]))
assert.equal(snap().shell.dirty, true, '添加后脏')
await payload.save()
assert.equal(scopeState.user.prompts.length, 2, '保存落盘 user 层')
assert.equal(snap().shell.dirty, false, '保存后不脏')
payload.edit('prompts', [])
await payload.save()
assert.deepEqual(scopeState.user.prompts, [], '删光保存为空数组（host normPrompts 语义配套）')
ok('添加→保存→删光→空数组全链路正确')

console.log('== 只读态禁用 ==')
const savedWritable = scopeState.writable
scopeState.writable = false
scopeListeners.forEach((fn) => fn())
const readOnlyTree = jsxStub(CardWithHooks, { t: (k) => zh[k] || k })
let disabledCount = 0
function countDisabled(node) {
  if (node === null || node === undefined) return
  if (node.props && node.props.disabled === true) disabledCount += 1
  if (typeof node.type === 'function') { countDisabled(node.type(node.props)); return }
  for (const child of node.children || []) countDisabled(child)
}
countDisabled(readOnlyTree)
assert.ok(disabledCount >= 5, '只读态下编辑控件应禁用（含添加/删除/输入）')
scopeState.writable = savedWritable
scopeListeners.forEach((fn) => fn())
ok('只读态控件全部禁用 (' + disabledCount + ' 处)')

console.log('== discard / 保存失败路径（2026-08-26 第三轮审计固化）==')
payload.edit('prompts', snap().prompts.stagedList.concat([{ id: 'y1', title: '待放弃', text: 'x', enabled: true }]))
assert.equal(snap().shell.dirty, true, '编辑后脏')
payload.discard()
assert.equal(snap().shell.dirty, false, 'discard 后不脏')
assert.equal(snap().prompts.stagedList.length, 0, 'discard 后 staged 清空（当前 user 层为空数组）')
// 保存失败路径：让 scope.set 返回 false → failed 显示
const originalSet = scopeStub.set
scopeStub.set = async () => false
payload.edit('enabled', false)
await payload.save()
assert.equal(snap().shell.failed, true, '保存失败标记 failed')
assert.equal(snap().shell.dirty, true, '失败后暂存保留（可重试/放弃）')
scopeStub.set = originalSet
payload.discard()
ok('discard 与保存失败路径正确')

console.log('== 交互回归（2026-08-27 真机缺陷修复）==')
// 0. 恢复一行数据（前序「删光保存」测试把 value.prompts 置空）
scopeState.value = Object.assign({}, scopeState.value, { prompts: [{ id: 'g1', title: '图谱·Wiki 提醒', text: '正文', enabled: true }] })
scopeListeners.forEach((fn) => fn())
// 1. 添加按钮：新空行必须保留（parseFieldValue 不过滤空行）
const before = snap().prompts.stagedList.length
payload.edit('prompts', snap().prompts.stagedList.concat([{ id: 'new1', title: '', text: '', enabled: true }]))
assert.equal(snap().prompts.stagedList.length, before + 1, '添加空行后 stagedList 应 +1（空行保留等待填写）')
assert.equal(snap().prompts.stagedList[before].text, '', '新行正文为空')
payload.discard()
// 2. FieldRow checkbox：可写态不禁用、只读态禁用（props.writable 必须真实传递）
function collectCheckboxDisabled(node, out) {
  if (node === null || node === undefined) return
  if (node.props && node.props.type === 'checkbox') out.push(node.props.disabled === true)
  if (typeof node.type === 'function') { collectCheckboxDisabled(node.type(node.props), out); return }
  for (const child of node.children || []) collectCheckboxDisabled(child, out)
}
const writableFlags = []
collectCheckboxDisabled(jsxStub(CardWithHooks, { t: (k) => zh[k] || k }), writableFlags)
console.log('CHECKBOX COUNT:', writableFlags.length, JSON.stringify(writableFlags))
assert.ok(writableFlags.length >= 3, '渲染树应有 ≥3 个 checkbox（2 个开关 + 行开关）')
assert.ok(writableFlags.every((d) => d === false), '可写态下所有 checkbox 不应禁用（回归：FieldRow 曾缺 writable prop 恒禁用）')
const savedWritable2 = scopeState.writable
scopeState.writable = false
scopeListeners.forEach((fn) => fn())
const roFlags = []
collectCheckboxDisabled(jsxStub(CardWithHooks, { t: (k) => zh[k] || k }), roFlags)
assert.ok(roFlags.every((d) => d === true), '只读态下所有 checkbox 应禁用')
scopeState.writable = savedWritable2
scopeListeners.forEach((fn) => fn())
ok('checkbox disabled 绑定与添加空行保留正确')

console.log('== trigger 下拉与保存链路（C5，memorax 吸收 2026-08-29）==')
// 1. 行编辑器渲染 trigger 下拉：select 控件 + 两个选项
function collectSelects(node, out) {
  if (node === null || node === undefined) return
  if (typeof node.type === 'function') { collectSelects(node.type(node.props), out); return }
  if (node.type === 'select') out.push(node.props)
  for (const child of node.children || []) collectSelects(child, out)
}
const selects = []
collectSelects(jsxStub(CardWithHooks, { t: (k) => zh[k] || k }), selects)
assert.ok(selects.length >= 1, '提示词行应渲染 trigger select')
assert.equal(selects[0].value, 'everyTurn', '无 trigger 旧行显示 everyTurn（零迁移）')
assert.equal(selects[0].disabled, false, '可写态 select 不禁用')
ok('trigger 下拉渲染：旧行缺省显示 everyTurn')
// 2. edit→save 保留 trigger；parseFieldValue 归一化非法值
payload.edit('prompts', [
  { id: 'g1', title: '图谱·Wiki 提醒', text: '正文', enabled: true, trigger: 'postCompaction' },
  { id: 'g2', title: '无 trigger', text: 'x', enabled: true },
  { id: 'g3', title: '非法 trigger', text: 'y', enabled: true, trigger: 'bogus' }
])
assert.equal(snap().prompts.stagedList[0].trigger, 'postCompaction', 'staged 保留 postCompaction')
assert.equal(snap().prompts.stagedList[1].trigger, 'everyTurn', '缺省归一化 everyTurn')
assert.equal(snap().prompts.stagedList[2].trigger, 'everyTurn', '非法值归一化 everyTurn')
await payload.save()
assert.equal(scopeState.user.prompts[0].trigger, 'postCompaction', '落盘保留 postCompaction')
assert.equal(scopeState.user.prompts[2].trigger, 'everyTurn', '落盘归一化非法值')
ok('trigger 三态（保留/缺省/非法归一）保存链路正确')
// 3. 只读态 select 禁用
scopeState.writable = false
scopeListeners.forEach((fn) => fn())
const roSelects = []
collectSelects(jsxStub(CardWithHooks, { t: (k) => zh[k] || k }), roSelects)
assert.ok(roSelects.length >= 1 && roSelects.every((props) => props.disabled === true), '只读态 select 应禁用')
scopeState.writable = savedWritable
scopeListeners.forEach((fn) => fn())
ok('只读态 trigger 下拉禁用')

console.log('== 保存异常恢复 / 启用计数（2026-12-27 审计）==')
// 1. ConfigFormController.set/unset 在传输失败时会 reject：不能让 saving 永远为 true
const originalSetForThrow = scopeStub.set
scopeStub.set = async () => { throw new Error('transport down') }
payload.edit('enabled', false)
await payload.save()
assert.equal(snap().shell.saving, false, 'set reject 后必须退出 saving（否则按钮永久卡住）')
assert.equal(snap().shell.failed, true, 'set reject 后应显示保存失败')
assert.equal(snap().enabled.stagedBool, false, '失败后暂存值必须保留以便重试')
scopeStub.set = originalSetForThrow
await payload.save()
assert.equal(snap().shell.failed, false, '重试成功后清除 failed')
assert.equal(scopeState.user.enabled, false, '重试成功后落盘')
ok('保存 reject 不卡死 saving，保留暂存并可重试')
// 2. “启用中 N 条”只数真正会被 host 注入的行（启用且正文非空）
payload.edit('prompts', [
  { id: 'count-a', title: 'A', text: '正文A', enabled: true },
  { id: 'count-b', title: 'B', text: '正文B', enabled: false },
  { id: 'count-c', title: 'C', text: '', enabled: true },
  { id: 'count-d', title: 'D', text: '正文D', enabled: true }
])
assert.equal(snap().status.promptCount, 2, '停用行和空正文行不应计入启用中')
payload.discard()
ok('启用计数与 host 注入过滤一致（启用且有正文）')

console.log('\n全部通过: ' + PASS.length + ' 项')
