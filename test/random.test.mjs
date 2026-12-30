// Random components in a page, with the render function of Vue's compiler and with ours: after each change the page is the same.
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { JSDOM } from "jsdom"
import { change, component, state } from "./fixtures/random.mjs"

const { window } = new JSDOM("<body></body>", { pretendToBeVisual: true })
for (const n of ["window", "document", "Element", "SVGElement", "Node", "HTMLElement", "MathMLElement", "Event"]) globalThis[n] = window[n] ?? class {}
globalThis.window = window
// Vue compares the time of an event with that of its listener, in whole milliseconds: this way that is not left to chance
let now = 1e12
// Vue says it when a random <p> stands in another one
console.warn = () => {}
Date.now = () => ++now
const Vue = await import("vue"), { compileScript, compileTemplate, parse } = await import("vue/compiler-sfc")
const program = process.env.VUELOCE_PROGRAM ?? fileURLToPath(new URL(`../bin/vueloce-${process.platform}-${process.arch}`, import.meta.url))
const COUNT = +(process.env.COUNT ?? 1500), FROM = +(process.env.FROM ?? 1), CHANGES = 14

// Without hints Vue looks at everything. That is slow, and always right: its own compiler is not, now and then
const Plain = { ...Vue, openBlock() {}, setBlockTracking() {}, createElementBlock: (t, p, c) => Vue.createVNode(t, p, c), createBlock: (t, p, c) => Vue.createVNode(t, p, c), createElementVNode: (t, p, c) => Vue.createVNode(t, p, c), createVNode: (t, p, c) => Vue.createVNode(t, p, c), createTextVNode: t => Vue.createTextVNode(t), createSlots: (s, d) => { const o = Vue.createSlots(s, d); delete o._; return o } }
const load = (code, name, lib = Vue) => new Function("Vue", code.replace(/^import \{([^}]*)\} from "vue"/gm, (_, l) => `const {${l.replace(/ as /g, ": ")}} = Vue`).replace(/^export function/gm, "function").replace(/^export default .*/gm, "") + `\nreturn ${name}`)(lib)
const Box = Vue.defineComponent({ props: ["label", "modelValue"], emits: ["pick", "update:modelValue"], data: () => ({ n: 0 }), render() { const s = this.$slots, p = { n: this.n, up: "up" }; return Vue.h("article", { onClick: () => { this.n++ } }, [String(this.label), String(this.modelValue ?? ""), s.head?.(p), s.default?.(p), s.tail?.(p), s.x?.(p)]) } })

const mark = (el, { value }) => { el.setAttribute("mark", value) }
/** A component with <script setup>, as the module that it is. */
function whole(code, lib = Vue) {
  const files = { vue: lib, "./Box.vue": { default: Box }, "./state.js": { vMark: mark, maybe: x => x, useState: () => ({ b: Vue.ref(2), names: Vue.ref(["head", "x"]) }), rows: () => state().list } }
  const names = l => l.replace(/ as /g, ": ")
  const js = code.replace(/^import \{([^}]*)\} from ("[^"]*");?/gm, (_, l, f) => `const {${names(l)}} = files[${f}]`).replace(/^import (\w+) from ("[^"]*");?/gm, (_, n, f) => `const ${n} = files[${f}].default`).replace(/^export default /m, "return ")
  return new Function("files", js.includes("\nreturn _sfc_main") ? js : js + "\nreturn _sfc_main")(files)
}

// Vue itself can stop on a random component: then both have to, at the same moment
async function live(render, seed) {
  const setup = typeof render !== "function"
  const box = document.createElement("div"), said = []
  const app = Vue.createApp({ render: () => Vue.h(App, { ref: "app" }, { x: p => [`x${p.n}`], default: () => [Vue.h("u", "slot")] }) })
  const App = setup ? { ...render, components: { Box }, directives: { mark } } : { data: state, methods: { text: x => `<${x}>`, go() {} }, components: { Box }, directives: { mark }, render }
  app.config.warnHandler = app.config.errorHandler = m => said.push(String(m?.message ?? m).split("\n")[0])
  const out = [], show = () => { out.push(box.innerHTML + "|" + [...box.querySelectorAll("input,select")].map(e => e.value).join() + "|" + Object.keys(v.$refs).sort().map(k => k + (v.$refs[k]?.tagName ?? v.$refs[k]?.length ?? "")).join() + (setup ? [v.r0, v.r1].map(r => r?.tagName ?? r?.length ?? "-") : "")) }
  let v
  now = 1e12
  try {
    v = app.mount(box).$refs.app
    show()
    for (let i = 0; i < CHANGES; i++) {
      if (i % 4 === 3) { const all = box.querySelectorAll("*"); all[(seed * 31 + i * 7) % all.length]?.dispatchEvent(new window.Event(i % 8 === 3 ? "click" : "mouseover", { bubbles: true })) } else change(v, seed * 100 + i)
      await Vue.nextTick()
      show()
    }
    app.unmount()
  } catch (e) { out.push(`stopped: ${e.message}`) }
  return [out, [...new Set(said)].sort()]
}

for (const setup of [false, true]) test(`${COUNT} random components${setup ? " with <script setup>" : ""} are the same after each change`, async () => {
  const seeds = Array.from({ length: COUNT }, (_, i) => FROM + i), sources = seeds.map(n => component(n, setup))
  const r = spawnSync(program, ["inline"], { input: sources.map(s => JSON.stringify(["/App.vue", "", s, ""]) + "\n").join(""), maxBuffer: 1 << 30 }).stdout
  let i = 0, done = 0, theirs = 0, refused = {}, differ = []
  for (const [k, seed] of seeds.entries()) {
    const e = r.indexOf(10, i), l = r.toString("utf8", i, e), yes = l.startsWith("yes ")
    const code = yes ? r.toString("utf8", e + 1, e + 1 + +l.slice(4)) : ""
    i = e + 1 + (yes ? +l.slice(4) : 0)
    const { descriptor: d } = parse(sources[k], { filename: "App.vue", templateParseOptions: { comments: false } })
    const compilerOptions = { comments: false, hoistStatic: false }, errors = []
    const vue = setup ? { errors } : compileTemplate({ source: d.template.content, ast: d.template.ast, filename: "App.vue", id: "x", isProd: true, transformAssetUrls: false, compilerOptions })
    if (setup) try { vue.code = compileScript(d, { id: "x", isProd: true, inlineTemplate: true, hoistStatic: false, genDefaultAs: "_sfc_main", templateOptions: { transformAssetUrls: false, compilerOptions } }).content } catch (e) { errors.push(e) }
    if (vue.errors.length) continue
    if (!yes) { const why = l.replace(/^no \d+: /, "").replace(/`[^`]*`/g, "…"); refused[why] = (refused[why] ?? 0) + 1; continue }
    const theirCode = lib => setup ? whole(vue.code, lib) : load(vue.code, "render", lib)
    const [a, b] = [await live(theirCode(Vue), seed), await live(setup ? whole(code) : load(code.slice(code.lastIndexOf("\nimport {") + 1), "_sfc_render"), seed)]
    done++
    let at = a[0].findIndex((h, j) => h !== b[0][j])
    if (at >= 0) {
      vue.code = vue.code.replace(/, _: \d( \/\*.*?\*\/)?/g, "").replace(/_: \d( \/\*.*?\*\/)?,?/g, "")
      const right = await live(theirCode(Plain), seed)
      if (right[0].every((h, j) => h === b[0][j])) { theirs++; at = -1; a[1] = b[1] }
    }
    if (at >= 0) differ.push({ seed, step: at, vue: a[0][at], ours: b[0][at], source: sources[k] })
    else if (a[1].join() !== b[1].join()) differ.push({ seed, step: "warnings", vue: a[1].join(" | "), ours: b[1].join(" | "), source: sources[k] })
  }
  if (process.env.SHOW) { console.log(done, "compared", differ.length, "different,", theirs, "where only Vue is wrong, refused", refused); for (const x of differ.sort((a, b) => a.source.length - b.source.length).slice(0, +process.env.SHOW)) console.log(x) }
  assert.ok(done > COUNT * 0.6, `only ${done} of ${COUNT} could be compared: ${JSON.stringify(refused)}`)
  assert.equal(differ.length, 0, differ[0] && JSON.stringify(differ[0], null, 1))
})
