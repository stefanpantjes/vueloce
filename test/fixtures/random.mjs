// Random components, and random changes to what they show
export function chance(seed) {
  let s = (seed * 7919 + 17) % 2147483647
  const n = k => (s = (s * 48271) % 2147483647) % k
  return { n, one: a => a[n(a.length)], maybe: (k = 2) => n(k) === 0 }
}

// The same state as below, in <script setup>. Each name is of another kind for the compiler: a ref, maybe one, a let, a prop or a const
const SETUP = `<script setup>
import { computed, reactive, ref, shallowRef as shallow } from "vue"
import Box from "./Box.vue"
import { vMark, maybe, useState, rows } from "./state.js"
const props = defineProps({
  title: { type: String, default: "prop" },
  "sub-title": String, // the last one
})
const emit = defineEmits(["done"])
const a = ref(1)
const { b, names } = useState()
const s = maybe(ref("fig"))
let on = ref(true)
let count = 0
const one = shallow("head")
const map = ref({ p: 1, q: 2 })
const list = maybe(ref(rows()))
const form = reactive({ deep: { x: 1 } })
const twice = computed(() => a.value * 2)
const plus = 5
const r0 = ref(null)
let r1 = ref()
const text = x => \`<\${x}>\`
function go() {
  count++
  emit("done", a.value)
}
async function later() { await 1 }
defineExpose({ a, b, s, on, one, names, map, list, r0, r1 })
</script>
`

export function component(seed, setup = false) {
  const { n, one, maybe } = chance(seed)
  let ids = 0
  const value = v => one([...(setup ? ["twice", "plus", "title", "props.title", "form.deep.x", "count", "Math.max(a, b)", "((x, y = b) => x + y + a)(b)", "{ a, s }.a", "$props.title"] : []), "a", "b", "s", "on", "list.length", "a + b", "a > 1 ? s : 'none'", "`${s}-${a}`", "text(a)", "'fixed'", "7", ...v, ...v.map(x => `${x} + s`)])
  const cond = v => one(["on", "a > 1", "a % 2", "s", "!on", "list.length > 1", "b === a", ...v.map(x => `${x} != 2`)])
  const attr = v => one([
    ...(setup ? [() => `@click="a--"`, () => `@click="on = !on, b += 2"`, () => `@click="count++; s = count + 'n'"`, () => `@mouseover="() => { form.deep.x = b; ++count }"`, () => `@click="go"`, () => `@click.stop="go"`, () => `@mouseover="e => { b--; count = on ? a : b }"`] : []),
    () => `:title="${value(v)}"`, () => `:class="{ x: ${cond(v)}, y: on }"`, () => `class="k" :class="[s, ${cond(v)} ? 'p' : 'q']"`, () => `:style="{ width: a + 'px' }"`, () => `style="color: red" :style="{ height: b + 'px' }"`,
    () => `v-bind="{ 'data-x': ${value(v)}, id: s }"`, () => `:data-n="${value(v)}"`, () => `class="fixed two"`, () => `@click="a++"`, () => `@click="s = ${value(v)}"`, () => `@mouseover="b = a"`, () => `@custom.once="on = !on"`, () => `v-show="${cond(v)}"`, () => `v-mark="${value(v)}"`, () => `:key="${value(v)}"`, () => `ref="r${n(3)}"`, () => `v-on="{ focus: go }"`, () => `:hidden="${cond(v)}"`,
  ])()
  const attrs = (v, not = /^$/) => { const out = []; for (let k = n(3); k > 0; k--) { const x = attr(v), name = x.split("=")[0].replace(/^class$/, ":class"); if (!not.test(x) && !out.some(o => o.split("=")[0].replace(/^class$/, ":class") === name)) out.push(x) } return out.length ? " " + out.join(" ") : "" }
  const text = v => one([() => "word", () => `{{ ${value(v)} }}`, () => `one {{ ${value(v)} }} two`, () => `{{ ${value(v)} }}{{ ${value(v)} }}`])()
  const kids = (v, deep) => Array.from({ length: 1 + n(3) }, () => node(v, deep + 1)).join(one(["", " ", "\n  "]))
  const loop = (v, f) => { const i = `i${ids++}`; return one([
    () => f(`v-for="${i} in list"`, `${i}.id`, [...v, `${i}.t`, `${i}.id`]), () => f(`v-for="(${i}, k${i}) in list"`, `${i}.id`, [...v, `k${i}`, `${i}.on`]), () => f(`v-for="${i} in 3"`, i, [...v, i]), () => f(`v-for="${i} in a"`, i, [...v, i]), () => f(`v-for="({ id: d${i}, t }, k${i}) of list"`, `d${i}`, [...v, `d${i}`, "t"]), () => f(`v-for="(${i}, k${i}) in map"`, `k${i}`, [...v, `k${i}`, i]), () => f(`v-for="${i} in ['x', 'y']"`, i, [...v, i]),
  ])() }
  const box = (v, deep, extra = "") => {
    const a = `${extra}${maybe() ? ` :label="${value(v)}"` : ""}${maybe(3) ? ` :class="{ z: ${cond(v)} }"` : ""}${maybe(3) ? ` @pick="s = $event"` : ""}${maybe(4) ? ` v-model="s"` : ""}`
    return one([
      () => `<Box${a} />`, () => `<Box${a}>${kids(v, deep)}</Box>`, () => `<Box${a} v-slot="{ n: m${ids}, up }">${kids([...v, `m${ids++}`, "up"], deep)}</Box>`,
      () => `<Box${a}><template #head="h${ids}">${kids([...v, `h${ids++}.n`], deep)}</template>${kids(v, deep)}</Box>`,
      () => `<Box${a}><template v-if="${cond(v)}" #head>${kids(v, deep)}</template><template v-else #tail>${kids(v, deep)}</template></Box>`,
      () => `<Box${a}><template #[one]>${kids(v, deep)}</template></Box>`, () => `<Box${a}><template v-for="q${ids} in names" #[q${ids}]>${kids([...v, `q${ids++}`], deep)}</template></Box>`,
    ])()
  }
  const plain = (v, deep, extra = "", not) => { const t = one(["div", "p", "span", "b", "section"]); return `<${t}${extra}${attrs(v, not)}>${deep > 3 || maybe(3) ? text(v) : kids(v, deep)}</${t}>` }
  const node = (v, deep) => deep > 4 ? text(v) : one([
    () => text(v), () => text(v), () => plain(v, deep), () => plain(v, deep), () => plain(v, deep),
    () => { const c = Array.from({ length: n(3) }, (_, k) => plain(v, deep, ` v-else-if="${cond(v)}"`, /^:key/)).join("\n"); return plain(v, deep, ` v-if="${cond(v)}"`, /^:key/) + c + (maybe() ? plain(v, deep, " v-else", /^:key/) : "") },
    () => `<template v-if="${cond(v)}">${kids(v, deep)}</template><template v-else>${kids(v, deep)}</template>`,
    () => loop(v, (f, key, w) => plain(w, deep, ` ${f}${maybe(4) ? "" : ` :key="${key}"`}`, /^:key/)),
    () => loop(v, (f, key, w) => `<template ${f}${maybe(4) ? "" : ` :key="${key}"`}>${kids(w, deep).replace(/ :key="[^"]*"/g, "")}</template>`),
    () => loop(v, (f, key, w) => box(w, deep, ` ${f} :key="${key}"`)),
    () => box(v, deep), () => box(v, deep), () => `<slot name="${one(["x", "y"])}" :n="${value(v)}">${maybe() ? kids(v, deep) : ""}</slot>`, () => `<slot v-if="${cond(v)}" />`,
    () => `<component :is="on ? 'Box' : 'i'"${attrs(v, /^(:key|v-|ref|@|:hidden)/)}>${text(v)}</component>`,
    () => `<input v-model="${one(setup ? ["s", "a", "count", "form.deep.x", "on"] : ["s", "a"])}">`, () => `<select v-model="s"><option v-for="o in names" :key="o" :value="o">{{ o }}</option></select>`, () => `<p v-html="s"${attrs(v, /^(v-|:key)/)}></p>`, () => `<p v-text="${value(v)}"></p>`,
    () => `<svg${attrs(v, /^(v-|ref|:hidden)/)}><g v-if="${cond(v)}"><path :d="s" /></g></svg>`, () => `<KeepAlive><Box v-if="${cond(v)}" label="kept" /></KeepAlive>`, () => `<pre>  {{ s }}\n   ${text(v)}</pre>`,
  ])()
  const template = `<template>\n${maybe(4) ? kids([], 0) : plain([], 0)}\n</template>\n`
  return setup ? SETUP + "\n" + template : template + "\n<script>\nexport default {}\n</script>\n"
}

const words = ["fig", "", "x", "y", "head", "a<b"]
export const state = () => ({ a: 1, b: 2, s: "fig", on: true, one: "head", names: ["head", "x"], map: { p: 1, q: 2 }, list: [{ id: 1, t: "one", on: true }, { id: 2, t: "two", on: false }, { id: 3, t: "three", on: true }] })
export function change(v, seed) {
  const { n, one } = chance(seed), k = 100 + seed
  one([
    () => { v.a = n(4) }, () => { v.b = n(4) }, () => { v.s = one(words) }, () => { v.on = !v.on }, () => { v.one = one(["head", "tail", "default"]) }, () => { v.names = one([[], ["head"], ["tail", "head"], ["x", "y", "default"]]) },
    () => { v.list = [...v.list].reverse() }, () => { v.list.push({ id: k, t: `new${k}`, on: false }) }, () => { v.list.splice(n(3), 1) }, () => { if (v.list.length) v.list[n(v.list.length)].t = one(words) }, () => { if (v.list.length) v.list[0].on = !v.list[0].on }, () => { v.map = one([{ q: 3 }, { p: 1, r: 4, q: 0 }, {}]) }, () => { v.list = v.list.filter((_, i) => i % 2) },
    () => { v.a++; v.s = one(words); v.on = !v.on },
  ])()
}
