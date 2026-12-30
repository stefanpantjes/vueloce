// Random components, and random changes to what they show
export function chance(seed) {
  let s = (seed * 7919 + 17) % 2147483647
  const n = k => (s = (s * 48271) % 2147483647) % k
  return { n, one: a => a[n(a.length)], maybe: (k = 2) => n(k) === 0 }
}

export function component(seed) {
  const { n, one, maybe } = chance(seed)
  let ids = 0
  const value = v => one(["a", "b", "s", "on", "list.length", "a + b", "a > 1 ? s : 'none'", "`${s}-${a}`", "text(a)", "'fixed'", "7", ...v, ...v.map(x => `${x} + s`)])
  const cond = v => one(["on", "a > 1", "a % 2", "s", "!on", "list.length > 1", "b === a", ...v.map(x => `${x} != 2`)])
  const attr = v => one([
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
    () => `<input v-model="${one(["s", "a"])}">`, () => `<select v-model="s"><option v-for="o in names" :key="o" :value="o">{{ o }}</option></select>`, () => `<p v-html="s"${attrs(v, /^(v-|:key)/)}></p>`, () => `<p v-text="${value(v)}"></p>`,
    () => `<svg${attrs(v, /^(v-|ref|:hidden)/)}><g v-if="${cond(v)}"><path :d="s" /></g></svg>`, () => `<KeepAlive><Box v-if="${cond(v)}" label="kept" /></KeepAlive>`, () => `<pre>  {{ s }}\n   ${text(v)}</pre>`,
  ])()
  return `<template>\n${maybe(4) ? kids([], 0) : plain([], 0)}\n</template>\n\n<script>\nexport default {}\n</script>\n`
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
