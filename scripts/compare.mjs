// Does the native compiler make the same as Vue's own? For each component both render functions run with the same made-up
// data, in several variations, and everything they give is compared: elements, props, slots, and what each event handler does.
//   node scripts/compare.mjs <project with vue> <folder or .vue file>... [--preserve] [--custom=my-element,other]
import { createRequire } from "node:module"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { spawnSync } from "node:child_process"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const flags = process.argv.slice(2).filter(a => a.startsWith("--")), [project, ...paths] = process.argv.slice(2).filter(a => !a.startsWith("--"))
const keep = flags.includes("--preserve"), custom = flags.find(f => f.startsWith("--custom="))?.slice(9).split(",") ?? []
const exe = process.env.VUELOCE_PROGRAM ?? fileURLToPath(new URL(`../bin/vueloce-${process.platform}-${process.arch}`, import.meta.url))
const need = createRequire(join(resolve(project), "package.json"))
const { parse, compileTemplate } = need("@vue/compiler-sfc")
const { normalizeClass, normalizeStyle } = need("@vue/shared")
const SEEDS = 8

const walk = p => statSync(p).isDirectory() ? readdirSync(p).filter(f => f !== "node_modules").flatMap(f => walk(join(p, f))) : p.endsWith(".vue") ? [resolve(p)] : []
const files = paths.flatMap(walk)
const input = files.map(f => JSON.stringify([f, custom.join(" "), readFileSync(f, "utf8"), "x"]) + "\n").join("")
const run = spawnSync(exe, keep ? ["preserve"] : [], { input, maxBuffer: 1 << 30 })
const mine = new Map()
for (let i = 0, b = run.stdout, f = 0; f < files.length; f++) {
  const e = b.indexOf(10, i)
  if (e < 0) throw new Error(`the compiler stopped at ${files[f]}: ${run.stderr}`)
  const line = b.toString("utf8", i, e)
  i = e + 1
  if (!line.startsWith("yes ")) continue
  mine.set(files[f], b.toString("utf8", i, i += +line.slice(4)))
}

// ---------- made-up data: every name has a value that knows how it was reached
let seed = 0, log = []
const hash = s => { let h = seed * 7919 + 17; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return (h ^ h >>> 13) >>> 0 }
const PATH = Symbol()
const pathOf = x => (typeof x === "object" || typeof x === "function") && x !== null ? x[PATH] : undefined
function value(path) {
  const h = hash(path) % 8
  if (path.length > 400) return undefined
  if (h === 0) return false
  if (h === 1) return ""
  if (h === 2) return hash(path + "!") % 4
  if (h === 3) return path
  return fake(path)
}
function fake(path) {
  return new Proxy(function () {}, {
    get(_, k) {
      if (k === PATH) return path
      if (k === Symbol.toPrimitive || k === "toString" || k === "valueOf") return () => `<${path}>`
      if (k === Symbol.iterator) return function* () { for (let i = 0; i < 2; i++) yield value(`${path}[${i}]`) }
      if (typeof k === "symbol") return undefined
      if (k === "length") return 2
      if (k === "toJSON") return () => `<${path}>`
      return value(`${path}.${k}`)
    },
    set(_, k, v) { log.push(`${path}.${String(k)} = ${JSON.stringify(show(v))}`); return true },
    has: () => true,
    ownKeys: () => ["a", "b", "prototype"],
    deleteProperty(_, k) { log.push(`delete ${path}.${String(k)}`); return true },
    getOwnPropertyDescriptor: (_, k) => k === "prototype" ? { value: 0, writable: true, enumerable: false, configurable: false } : { value: value(`${path}.${String(k)}`), enumerable: true, configurable: true },
    apply(_, self, args) {
      const a = args.map(x => typeof x === "function" && !pathOf(x) ? JSON.stringify(show(x)) : JSON.stringify(show(x))).join()
      log.push(`${path}(${a})`)
      return value(`${path}(${a})`)
    },
  })
}
const context = () => new Proxy({}, {
  get: (_, k) => typeof k === "symbol" ? undefined : fake(`${k}`)[PATH] && (k === "$slots" ? fake("$slots") : hash("top" + k) % 3 ? fake(k) : value(k)),
  set(_, k, v) { log.push(`${String(k)} = ${JSON.stringify(show(v))}`); return true },
  has: () => true,
})

// ---------- what a render function calls. Each gives a plain description
let deep = 0, round = ""
function show(x) {
  if (typeof x === "string") return x
  if (typeof x === "number") return Number.isNaN(x) ? "NaN" : x
  if (x === null || x === undefined || typeof x === "boolean") return x ?? null
  if (typeof x === "symbol" || typeof x === "bigint") return String(x)
  const p = pathOf(x)
  if (p !== undefined) return `<${p}>`
  if (typeof x === "function") {
    if (deep > 5) return "deep"
    const before = log
    log = []
    deep++
    let r
    try { r = show(x(fake(`arg1${round}`), fake("arg2"))) } catch (e) { r = `throws ${e.name}` }
    deep--
    const did = log
    log = before
    return { calls: did, gives: r }
  }
  if (Array.isArray(x)) return x.map(show)
  if (x instanceof RegExp || x instanceof Date) return String(x)
  return Object.fromEntries(Object.keys(x).filter(k => x[k] !== undefined).sort().map(k => [k, show(x[k])]))
}
const props = p => {
  if (!p) return {}
  if (pathOf(p) !== undefined || p.$) return p
  const o = { ...p }
  if (o.class !== undefined && pathOf(o.class) === undefined) o.class = normalizeClass(o.class)
  if (o.style !== undefined && pathOf(o.style) === undefined) o.style = normalizeStyle([o.style])
  return o
}
// With `hints` also what Vue is told about what can change
let hints = false
const made = block => (type, p, children, flag = 0, names = []) => ({ type, props: props(p), children: children ?? null, ...(hints ? { hint: { flag, names: names ?? [], block } } : {}) })
const vnode = made(false), inBlock = made(true)
const each = (src, f) => {
  if (typeof src === "number") return Array.from({ length: src }, (_, i) => f(i + 1, i))
  if (typeof src === "string") return [...src].slice(0, 3).map((c, i) => f(c, i))
  if (pathOf(src) !== undefined || Array.isArray(src)) return [...src].map((x, i) => f(x, i))
  if (src && typeof src === "object") return Object.keys(src).map((k, i) => f(src[k], k, i))
  return []
}
const known = {
  openBlock() {}, setBlockTracking() {},
  createVNode: vnode, createElementVNode: vnode, createBlock: inBlock, createElementBlock: inBlock,
  createTextVNode: (t = " ", flag = 0) => ({ text: t, ...(hints ? { hint: { flag, names: [], block: false } } : {}) }), createCommentVNode: t => ({ comment: t }),
  toDisplayString: x => ({ shown: x, toString: () => JSON.stringify(show(x)) }).toString(),
  normalizeClass: x => pathOf(x) !== undefined ? x : normalizeClass(x),
  normalizeStyle: x => pathOf(x) !== undefined ? x : normalizeStyle(Array.isArray(x) ? x : [x]),
  normalizeProps: x => x, guardReactiveProps: x => x,
  // Objects beside each other come to the same as one
  mergeProps: (...a) => ({ $: "merge", all: a.map(props).reduce((l, p) => { const o = l.at(-1), plain = x => x && pathOf(x) === undefined && !x.$; if (plain(o) && plain(p) && !Object.keys(p).some(k => k in o)) l[l.length - 1] = { ...o, ...p }; else l.push(p); return l }, []) }), toHandlers: (x, y) => ({ $: "on", x, y: !!y }),
  resolveComponent: (n, self) => `component ${n} ${!!self}`, resolveDirective: n => `directive ${n}`, resolveDynamicComponent: x => ({ dynamic: x }),
  withCtx: f => f, renderList: each, renderSlot: (s, name, p, fallback, apart, key) => ({ slot: name, key, apart: !!apart, props: props(p), fallback: fallback ? fallback() : null }),
  createSlots(o, more) {
    for (const s of more.flat()) if (s) o[s.name] = Object.assign((...a) => s.fn(...a), {}), o["key " + s.name] = s.key ?? null
    return o
  },
  withDirectives: (v, d) => ({ with: v, d: d.map(x => [x[0], x[1], x[2], x[3] ?? {}]) }),
  withModifiers: (f, m) => ({ modifiers: m, f }), withKeys: (f, k) => ({ keys: k, f }),
}
const Vue = new Proxy(known, { get: (o, k) => o[k] ?? `vue ${String(k)}` })
const clean = x => JSON.stringify(x, (k, v) => k === "_" && !hints ? undefined : v)

/** Whether we tell Vue at least what its own compiler does. More makes it only a little slower, less leaves a page as it was. */
function covers(vue, ours, at = "") {
  if (vue === null || typeof vue !== "object") return
  if (vue.hint) {
    const a = vue.hint, b = ours.hint, all = f => f & 16
    const list = f => f & (64 | 128 | 256)
    if (list(a.flag)) {
      // A list that never changes may be seen as one that does
      if (!(list(b.flag) === list(a.flag) || (list(a.flag) === 64 && list(b.flag)))) return `${at}: list ${a.flag}, ours ${b.flag}`
    } else {
      // What is a block is looked at anyway, so there a ref or directive needs no hint
      const need = a.flag & ~((all(b.flag) ? 2 | 4 | 8 : 0) | (b.block ? 512 : 0))
      if (need & ~b.flag) return `${at}: hint ${a.flag}, ours ${b.flag}`
      if (!all(b.flag) && a.names.some(n => !b.names.includes(n))) return `${at}: props ${a.names}, ours ${b.names}`
    }
    if (a.block && !b.block) return `${at}: no block`
  }
  if ("_" in vue && !(ours._ === vue._ || ours._ === 2)) return `${at}: slots ${vue._}, ours ${ours._}`
  for (const k of Object.keys(vue)) if (k !== "hint" && k !== "_") { const r = covers(vue[k], ours[k], `${at}.${k}${vue.type ? `<${JSON.stringify(vue.type).slice(1, 30)}>` : ""}`); if (r) return r }
}

function load(code, name) {
  const body = code.replace(/^import \{([^}]*)\} from "vue"/gm, (_, l) => `const {${l.replace(/ as /g, ": ")}} = Vue`).replace(/^import ".*/gm, "").replace(/^export function/gm, "function").replace(/^export default .*/gm, "")
  return new Function("Vue", body + `\nreturn ${name}`)(Vue)
}
function result(render, s) {
  seed = s
  log = []
  // Twice with the same cache and other values from slots: a handler that was kept wrongly has the old ones then
  const cache = []
  return ["", "b"].map(r => { round = r; try { return clean(show(render(context(), cache))) } catch (e) { return `throws ${e.name}` } }).join("\n")
}
let same = 0, wrong = [], threw = 0, tries = 0
const options = { whitespace: keep ? "preserve" : "condense", comments: false, isCustomElement: t => custom.includes(t) }
for (const [f, code] of mine) {
  const { descriptor: d } = parse(readFileSync(f, "utf8"), { filename: f, templateParseOptions: options })
  const theirs = compileTemplate({ source: d.template.content, ast: d.template.ast, filename: f, id: "x", isProd: true, scoped: d.styles.some(s => s.scoped), slotted: d.slotted, transformAssetUrls: false,
    compilerOptions: { ...options, hoistStatic: false, scopeId: d.styles.some(s => s.scoped) ? "data-v-x" : undefined } })
  if (theirs.errors.length) { wrong.push([f, "only Vue refuses it: " + (theirs.errors[0].message ?? theirs.errors[0])]); continue }
  let a, b
  try { a = load(theirs.code, "render"); b = load(code.slice(code.lastIndexOf("\nimport {") + 1), "_sfc_render") } catch (e) { wrong.push([f, "does not parse: " + e.message]); continue }
  let bad
  for (let s = 0; s < SEEDS && !bad; s++) {
    const x = result(a, s), y = result(b, s)
    tries++
    if (x.startsWith("throws")) threw++
    if (x !== y) { let i = 0; while (x[i] === y[i]) i++; bad = `Vue  …${x.slice(Math.max(0, i - 90), i + 90)}\n    Ours …${y.slice(Math.max(0, i - 90), i + 90)}` }
  }
  for (let s = 0; s < SEEDS && !bad; s++) {
    hints = true
    const [x, y] = [result(a, s), result(b, s)].map(r => r.split("\n"))
    hints = false
    for (let i = 0; i < x.length && !bad; i++) if (!x[i].startsWith("throws")) { const r = covers(JSON.parse(x[i]), JSON.parse(y[i])); if (r) bad = `hint ${r.slice(-220)}` }
  }
  if (bad) wrong.push([f, bad]); else same++
}
console.log(`${files.length} components: ${same} the same, ${wrong.length} different, ${files.length - mine.size} left to Vue (${tries} comparisons, ${threw} where both stopped on the made-up data)`)
for (const [f, w] of wrong.slice(0, 12)) console.log(`${f}\n    ${w}`)
process.exit(wrong.length ? 1 : 0)
