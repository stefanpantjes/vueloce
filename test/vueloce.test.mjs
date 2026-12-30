import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync, mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, test } from "node:test"
import { fileURLToPath, pathToFileURL } from "node:url"
import vuePlugin from "@vitejs/plugin-vue"
import tailwindcss from "@tailwindcss/postcss"
import tailwindVite from "@tailwindcss/vite"
import { JSDOM } from "jsdom"
import { build, createServer } from "vite"
import vueloce, { cssCache } from "../src/index.mjs"
import { settled } from "../src/tailwind.mjs"
import { lineMap } from "../src/output.mjs"
import { steps } from "./fixtures/steps.mjs"

// The tests are about the cache too, also where CI is set
delete process.env.CI
const root = fileURLToPath(new URL("..", import.meta.url))
const program = join(root, `bin/vueloce-${process.platform}-${process.arch}`)
const all = []
after(() => { for (const d of all) rmSync(d, { recursive: true, force: true }) })
function project(files = {}, from = "test/fixtures/app") {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "vueloce-")))
  all.push(dir)
  if (from) cpSync(join(root, from), dir, { recursive: true })
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"))
  writeFileSync(join(dir, "package.json"), '{ "type": "module" }')
  for (const [f, s] of Object.entries(files)) { mkdirSync(join(dir, f, ".."), { recursive: true }); writeFileSync(join(dir, f), s) }
  return dir
}
const run = (dir, plugins, more = {}) => build({ configFile: false, root: dir, logLevel: "silent", plugins, ...more, build: { outDir: "out", minify: false, lib: { entry: "main.js", formats: ["es"], fileName: "main" }, ...more.build } })
const cache = dir => ({ dir: join(dir, "kept") })
const tree = dir => Object.fromEntries(readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => [f.name, readFileSync(join(f.parentPath, f.name), "utf8")]))

test("there is a program for this system", () => assert.ok(existsSync(program), program))

for (const flags of [[], ["--preserve"]])
  test(`gives what Vue's compiler gives ${flags}`, () => {
    const r = spawnSync("node", ["scripts/compare.mjs", ".", "test/fixtures", ...flags], { cwd: root, encoding: "utf8" })
    assert.match(r.stdout, /^7 components: 7 the same, 0 different, 0 left/, r.stdout + r.stderr)
  })

test("an app does the same in a page", async () => {
  const seen = []
  for (const ours of [false, true]) {
    const dir = project(), count = {}
    // Outside production Vue keeps comments in a template, and we never do
    const vue = vuePlugin({ template: { compilerOptions: { comments: false } } })
    await run(dir, [ours ? vueloce(vue, { root: dir, cache: cache(dir), count }) : vue], { define: { "process.env.NODE_ENV": '"production"' } })
    if (ours) assert.deepEqual(count, { native: 3, vue: 0 })
    const { window } = new JSDOM("<body></body>", { pretendToBeVisual: true })
    const names = ["window", "document", "Element", "SVGElement", "Node", "HTMLElement", "MathMLElement", "Event", "ShadowRoot"]
    const old = names.map(n => globalThis[n])
    names.forEach(n => { globalThis[n] = window[n] ?? class {} })
    globalThis.window = window
    try { seen.push(await steps(await import(pathToFileURL(join(dir, "out/main.js"))), window.document, window)) } finally { names.forEach((n, i) => { globalThis[n] = old[i] }) }
  }
  const [vue, ours] = seen
  assert.deepEqual(ours.problems, vue.problems)
  assert.equal(new Set(vue.out.map(s => s.html)).size >= 20, true, "the steps do something")
  vue.out.forEach((s, i) => assert.deepEqual(ours.out[i], s))
  assert.match(ours.setup, /class="setup"/)
})

test("a second build is the same", async () => {
  const dir = project(), once = async () => { await run(dir, [vueloce(vuePlugin(), { root: dir, cache: cache(dir) })]); return tree(join(dir, "out")) }
  const first = await once()
  assert.deepEqual(await once(), first)
})

test("an older Vue is left to its own compiler", async () => {
  const dir = project(), count = {}
  rmSync(join(dir, "node_modules"))
  mkdirSync(join(dir, "node_modules/vue"), { recursive: true })
  writeFileSync(join(dir, "node_modules/vue/package.json"), '{ "name": "vue", "version": "3.5.39" }')
  symlinkSync(join(root, "node_modules/vue/compiler-sfc"), join(dir, "node_modules/vue/compiler-sfc"))
  await run(dir, [vueloce(vuePlugin(), { root: dir, cache: false, count })], { build: { rolldownOptions: { external: ["vue"] }, rollupOptions: { external: ["vue"] } } })
  assert.deepEqual(count, { native: 0, vue: 3 })
})

test("styles of components get the id that Vue gives them", async () => {
  for (const mode of ["production", "development"]) {
    const seen = []
    for (const ours of [false, true]) {
      const dir = project({ "main.js": 'import A from "./sub/Styled.vue"\nimport B from "./Slotted.vue"\nexport default [A, B]\n', "sub/Styled.vue": readFileSync(join(root, "test/fixtures/Styled.vue"), "utf8"), "Slotted.vue": readFileSync(join(root, "test/fixtures/Slotted.vue"), "utf8") }, null), count = {}
      process.env.NODE_ENV = mode
      await run(dir, [ours ? vueloce(vuePlugin(), { root: dir, cache: cache(dir), count }) : vuePlugin()], { mode })
      if (ours) assert.deepEqual(count, { native: 2, vue: 0 })
      const out = tree(join(dir, "out")), js = out["main.js"]
      seen.push([Object.entries(out).find(([n]) => n.endsWith(".css"))[1], [...new Set(js.match(/data-v-\w{8}/g))].sort()])
    }
    assert.equal(seen[1][0], seen[0][0])
    assert.deepEqual(seen[1][1], seen[0][1])
    assert.equal(seen[0][1].length, 2)
    for (const id of seen[0][1]) assert.ok(seen[0][0].includes(id), id)
  }
})

test("VUELOCE=0 changes nothing", () => {
  process.env.VUELOCE = "0"
  try {
    const vue = vuePlugin(), handler = vue.transform.handler
    assert.equal(vueloce(vue).transform.handler, handler)
    assert.equal(cssCache(() => ["x"])[0], "x")
  } finally { delete process.env.VUELOCE }
})

test("settings it does not know are left to Vue", async () => {
  for (const [options, native] of [
    [{}, 3],
    [{ script: { hoistStatic: false } }, 2],
    [{ template: { compilerOptions: { whitespace: "preserve", isCustomElement: t => t === "x-y" } } }, 3],
    [{ template: { compilerOptions: { delimiters: ["[[", "]]"] } } }, 0],
    [{ template: { transformAssetUrls: { img: ["data-src"] } } }, 0],
    [{ customElement: true }, 0],
  ]) {
    const dir = project(), count = {}
    await run(dir, [vueloce(vuePlugin(options), { root: dir, cache: false, count })])
    assert.equal(count.native, native, JSON.stringify(options))
  }
})

test("files in the project and custom elements", async () => {
  const c = t => `<template>${t}</template>\n<script>\nexport default {}\n</script>\n`
  const main = 'import A from "./A.vue"\nimport B from "./B.vue"\nimport C from "./C.vue"\nexport default [A, B, C]\n'
  const files = { "main.js": main, "A.vue": c('<img src="/logo.svg">'), "B.vue": c('<img :src="x"><a href="/x">x</a>'), "C.vue": c('<x-y a="1"/><z-z/>'), "public/logo.svg": "<svg/>" }
  const count = {}, dir = project(files, null)
  await run(dir, [vueloce(vuePlugin({ template: { compilerOptions: { isCustomElement: t => t === "x-y" } } }), { root: dir, cache: false, count })], { build: { rolldownOptions: { external: ["vue", "/logo.svg"] }, rollupOptions: { external: ["vue", "/logo.svg"] } } })
  assert.deepEqual(count, { native: 2, vue: 1 })
  const js = tree(join(dir, "out"))["main.js"]
  assert.match(js, /"x-y"/)
  assert.match(js, /resolveComponent\("z-z"\)/)
})

test("what another plugin made of a component counts", async () => {
  const dir = project({ "main.js": 'import A from "./A.vue"\nexport default A\n', "A.vue": "<template><p>OLD</p></template>\n<script>\nexport default {}\n</script>\n" }, null), count = {}
  await run(dir, [{ name: "first", enforce: "pre", transform: (c, id) => id.endsWith(".vue") ? c.replace("OLD", "NEW") : undefined }, vueloce(vuePlugin(), { root: dir, cache: false, count })])
  assert.equal(count.native, 1)
  assert.match(tree(join(dir, "out"))["main.js"], /NEW/)
})

test("source maps lead to the line in the script", () => {
  const source = "<template>\n  <p/>\n</template>\n\n<script>\nconst a = 1\nexport default {}\n</script>\n"
  const js = '\n\n\n\n\nconst a = 1\nconst _sfc_main = {}\n\nimport { x as _x } from "vue"\nfunction _sfc_render() {}\n'
  const m = lineMap(js, "/A.vue", source).mappings.split(";")
  // Line 6 of the code is line 6 of the file: from 0, five further
  const at = m.map((s, i) => [i, s]).filter(([, s]) => s)
  let line = 0
  const digits = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
  for (const [i, s] of at) {
    let v = 0, k = 0
    for (const c of s.slice(2, -1)) { const d = digits.indexOf(c); v |= (d & 31) << (5 * k++) }
    line += v & 1 ? -(v >> 1) : v >> 1
    if (i === 5 || i === 6) assert.equal(line, i)
    if (i === 9) assert.equal(line, 0)
  }
})

test("a dev server keeps state when only the template changed", async () => {
  // The builds above have set this
  process.env.NODE_ENV = "development"
  const dir = project(), s = await createServer({ configFile: false, root: dir, logLevel: "silent", server: { middlewareMode: true, ws: false, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true }, plugins: [vueloce(vuePlugin(), { root: dir, cache: false })] })
  try {
    const id = async change => { if (change) { writeFileSync(join(dir, "Card.vue"), change(readFileSync(join(dir, "Card.vue"), "utf8"))); s.moduleGraph.invalidateAll() } return (await s.transformRequest("/Card.vue")).code.match(/_sfc_script = "(\w+)"/)[1] }
    const first = await id()
    assert.equal(await id(c => c.replace("toggle</button>", "TOGGLE</button>")), first)
    assert.notEqual(await id(c => c.replace("open: true", "open: false")), first)
  } finally { await s.close() }
})

test("CSS is only made again when a class changed, and is always right", async () => {
  const dir = project({ "main.js": 'import "./app.css"\nimport A from "./A.vue"\nexport default A\n', "app.css": '@import "tailwindcss" source(none);\n@source "./*.vue";\n@theme { --color-brand: #123456; --color-other: #654321; }\n.own { background: url(data:image/gif;base64,AA==); @apply p-3; }\n', "A.vue": '<template><p class="mt-1 text-brand">x</p></template>\n<script>\nexport default {}\n</script>\n' }, null)
  const css = async kept => {
    const count = {}
    // As in a new process: Tailwind keeps things in memory by the time of a file
    await run(dir, [vuePlugin()], { css: { postcss: { plugins: kept ? cssCache(() => [tailwindcss({ optimize: false })], { root: dir, cache: cache(dir), count }) : [tailwindcss({ optimize: false })] } }, build: { outDir: kept ? "a" : "b" } })
    await settled()
    const out = Object.entries(tree(join(dir, kept ? "a" : "b"))).find(([n]) => n.endsWith(".css"))[1]
    return [out, count]
  }
  const edit = (f, a, b) => writeFileSync(join(dir, f), readFileSync(join(dir, f), "utf8").replace(a, b))
  await css(true)
  for (const [name, change, made] of [
    ["nothing", () => {}, 0],
    ["a word that is no class", () => edit("A.vue", "export", "const zomaar = 'iets-anders'\nexport"), 0],
    ["a class", () => edit("A.vue", "mt-1", "mt-1 pl-[13px]"), 1],
    ["and nothing again", () => {}, 0],
    ["a theme variable", () => edit("A.vue", "export", "const c = 'var(--color-other)'\nexport"), 1],
    ["the CSS", () => edit("app.css", "#123456", "#abcdef"), 1],
    ["the settings", () => writeFileSync(join(dir, "postcss.config.js"), "// changed\n"), 1],
  ]) {
    change()
    const [ours, count] = await css(true), [plain] = await css(false)
    assert.equal(ours, plain, name)
    assert.equal(count.made, made, `${name}: made ${count.made}`)
  }
  assert.match((await css(true))[0], /url\(/)
})

for (const [name, files] of [
  ["simple", { "app.css": '@import "tailwindcss";\n' }],
  // The search ahead only reads CSS files with Tailwind in them, so it misses this
  ["with a place left out in another file", { "app.css": '@import "tailwindcss";\n@import "./more.css";\n', "more.css": '@source not "./left-out";\n' }],
  ["with a place outside", { "app.css": '@import "tailwindcss" source("./src");\n@source "./left-out";\n' }],
  ["with a config", { "app.css": '@import "tailwindcss";\n@config "./tailwind.config.cjs";\n', "tailwind.config.cjs": 'module.exports = { content: ["./left-out/*.html"], theme: { extend: { spacing: { huge: "99rem" } } } }\n' }],
])
  test(`the first build has all CSS: ${name}`, async () => {
    const dir = project({ "main.js": 'import "./app.css"\nexport default 1\n', "src/a.html": '<p class="mt-[11px] p-huge flex">', "left-out/b.html": '<p class="mb-[22px] grid">', "c.html": '<p class="underline">', ...files }, null)
    // Outside the project: otherwise Tailwind reads the classes in there
    const other = project({}, null)
    const css = async (out, plugins) => { await run(dir, [], { css: { postcss: { plugins } }, build: { outDir: join(other, out), emptyOutDir: true } }); await settled(); return Object.entries(tree(join(other, out))).find(([n]) => n.endsWith(".css"))[1] }
    const plain = await css("plain", [tailwindcss({ base: dir, optimize: false })])
    const count = {}, ours = () => css("ours", cssCache(() => [tailwindcss({ base: dir, optimize: false })], { root: dir, cache: cache(other), count }))
    assert.equal(await ours(), plain, "first")
    assert.equal(count.made, 1)
    assert.equal(await ours(), plain, "second")
    assert.equal(count.kept, 1)
    assert.match(plain, /mt-/)
  })

test("the same through Tailwind's Vite plugin", async () => {
  const dir = project({ "main.js": 'import "./app.css"\nimport A from "./A.vue"\nexport default A\n', "app.css": '@import "tailwindcss";\n@import "./more.css";\n', "more.css": '@source not "./left-out";\n@theme { --color-brand: #123456; --color-other: #654321; }\n.own { background: url(data:image/gif;base64,AA==); @apply p-3; }\n', "left-out/x.html": '<p class="mb-[99px]">', "A.vue": '<template><p class="mt-1 text-brand">x</p></template>\n<script>\nexport default {}\n</script>\n<style>\n@reference "./app.css";\n.x { @apply mt-2; }\n</style>\n' }, null)
  const other = project({}, null), edit = (f, a, b) => writeFileSync(join(dir, f), readFileSync(join(dir, f), "utf8").replace(a, b))
  const css = async kept => {
    const count = {}, plugin = tailwindVite()
    await run(dir, [vuePlugin(), kept ? cssCache(plugin, { root: dir, cache: cache(other), count }) : plugin], { build: { outDir: join(other, kept ? "a" : "b"), emptyOutDir: true } })
    await settled()
    return [Object.entries(tree(join(other, kept ? "a" : "b"))).find(([n]) => n.endsWith(".css"))[1], count]
  }
  // app.css, and the style of A.vue
  for (const [name, change, made] of [
    ["first", () => {}, 2],
    ["nothing", () => {}, 0],
    ["a word that is no class", () => edit("A.vue", "export", "const zomaar = 'iets-anders'\nexport"), 0],
    ["a class", () => edit("A.vue", "mt-1", "mt-1 pl-[13px]"), 1],
    ["a class gone", () => edit("A.vue", "pl-[13px]", ""), 1],
    ["a theme variable", () => edit("A.vue", "export", "const c = 'var(--color-other)'\nexport"), 1],
    ["the theme", () => edit("more.css", "#123456", "#abcdef"), 2],
    ["the style of a component", () => edit("A.vue", "mt-2;", "mt-3;"), 1],
  ]) {
    change()
    const [ours, count] = await css(true), [plain] = await css(false)
    assert.equal(ours, plain, name)
    assert.equal(count.made, made, `${name}: made ${count.made}`)
    assert.doesNotMatch(ours, /99px/)
  }
})

test("says when Tailwind reads finished files", async () => {
  const dir = project({ "main.js": 'import "./app.css"\nexport default 1\n', "app.css": '@import "tailwindcss" source(none);\n@source "./**/*.{js,html}";\n', "a.html": '<p class="flex">', "public/big.js": "const x = 1\n".repeat(250000) }, null)
  const said = [], old = console.info
  console.info = s => said.push(s)
  try { await run(dir, [], { css: { postcss: { plugins: cssCache(() => [tailwindcss({ base: dir })], { root: dir, cache: cache(dir) }) } } }); await settled() } finally { console.info = old }
  assert.match(said.join(), /3 MB of public\/.*@source not/)
})

test("two files with Tailwind are both kept", async () => {
  const css = '@import "tailwindcss" source(none);\n'
  const dir = project({ "main.js": 'import "./a.css"\nimport "./b.css"\nexport default 1\n', "a.css": css + '@source "./a.html";\n', "b.css": css + '@source "./b.html";\n', "a.html": '<p class="mt-[11px]">', "b.html": '<p class="mb-[22px]">' }, null)
  const once = async kept => {
    const count = {}, plugins = [tailwindcss({ optimize: false })]
    await run(dir, [], { css: { postcss: { plugins: kept ? cssCache(() => plugins, { root: dir, cache: cache(dir), count }) : plugins } } })
    await settled()
    return [Object.entries(tree(join(dir, "out"))).find(([n]) => n.endsWith(".css"))[1], count]
  }
  const [plain] = await once(false), [first, a] = await once(true), [again, b] = await once(true)
  assert.deepEqual([a.made, b.kept], [2, 2])
  assert.equal(first, plain)
  assert.equal(again, plain)
  assert.match(plain, /11px[^]*22px|22px[^]*11px/)
})

test("damaged components are refused or compiled, and never stop the program", () => {
  let seed = 7
  const random = n => (seed = (seed * 48271) % 2147483647) % n
  const from = ["app/App.vue", "app/Card.vue", "Cases.vue"].map(f => readFileSync(join(root, "test/fixtures", f), "utf8"))
  const input = Array.from({ length: 3000 }, () => {
    let s = from[random(from.length)]
    for (let k = random(3); k >= 0; k--) {
      const i = random(s.length), j = i + [1, 2, 6, 30][random(4)]
      s = [s.slice(0, i) + s.slice(j), s.slice(0, j) + s.slice(i), s.slice(0, i) + "{}()[]<>\"'`=,.:;@#&/\\$ \n"[random(27)] + s.slice(i), s.slice(0, i + 1)][random(4)]
    }
    return JSON.stringify(["/a.vue", "", s, "x"])
  }).join("\n") + "\n"
  const r = spawnSync(program, [], { input, maxBuffer: 1 << 29 })
  assert.equal(r.status, 0, r.stderr.toString().slice(-300))
  let n = 0
  for (let i = 0; i < r.stdout.length; n++) { const e = r.stdout.indexOf(10, i), l = r.stdout.toString("utf8", i, e); i = e + 1 + (l.startsWith("yes ") ? +l.slice(4) : 0) }
  assert.equal(n, 3000)
})

// Messages of a build, or of a page that a server gives
async function said(files, { options = {}, serve } = {}) {
  const dir = project({ "main.js": 'export { default } from "./App.vue"\n', ...files }, null), out = []
  const log = { level: "info", hasWarned: false, info() {}, error(m) { out.push(`error ${m}`) }, clearScreen() {}, hasErrorLogged: () => false, warn(m) { out.push(m) }, warnOnce(m) { out.push(m) } }
  const plugins = [vueloce(vuePlugin(), { root: dir, cache: cache(dir), ...options })]
  if (serve) {
    const s = await createServer({ configFile: false, root: dir, plugins, customLogger: log, server: { middlewareMode: true, ws: false, hmr: false }, optimizeDeps: { noDiscovery: true }, appType: "custom" })
    try { await s.transformRequest("/App.vue"); await serve?.(s, dir, out) } finally { await s.close() }
  } else await run(dir, plugins, { logLevel: "warn", customLogger: log, resolve: { alias: { "@": dir } }, build: { rollupOptions: { external: ["vue"] } } })
  return out.map(m => m.replace(/\x1b\[\d+m/g, "")).filter(m => m.includes("did you mean") || m.includes("mistakes")).map(m => m.match(/\S+\.vue:\d+ .*/)?.[0] ?? m).sort()
}
const Card = `<script setup>\ndefineProps({ title: String, subTitle: String, onLater: Function })\ndefineEmits(["selected"])\n</script>\n<template><p>{{ title }}</p></template>\n`
const Old = `<template><p>{{ title }}</p></template>\n<script>\nexport default { props: ["title"], emits: { selected: null } }\n</script>\n`
const Typed = `<script setup lang="ts">\ndefineProps<{ title: string; subTitle?: number\n  other: Record<string, number> }>()\ndefineEmits<{ (e: "selected", id: number): void }>()\n</script>\n<template><p>{{ title }}</p></template>\n`

for (const [name, other] of Object.entries({ Card, Old, Typed }))
  test(`says what is nearly right about ${name}.vue`, async () => {
    const App = `<script setup>\nimport Card from "@/parts/Card.vue"\nimport Panel from "./parts/Card.vue"\nimport { ref } from "vue"\nconst amount = ref(1)\n</script>\n<template>\n  <Card titel="a" @selectd="amount++" />\n  <Card title="a" class="x" data-titl="1" id="q" @click="amount++" @selected="amounts++" />\n  <Pannel />\n  <Card\n    title="b"\n    :sub-titel="amuont" />\n</template>\n`
    const subs = name === "Old" ? [] : ["App.vue:13 <Card> has no prop `sub-titel`, did you mean `sub-title`?"]
    const all = ["App.vue:10 there is no component <Pannel>, did you mean <Panel>?", ...subs, "App.vue:13 there is no `amuont` in this component, did you mean `amount`?", "App.vue:8 <Card> has no event `selectd`, did you mean `selected`?", "App.vue:8 <Card> has no prop `titel`, did you mean `title`?", "App.vue:9 there is no `amounts` in this component, did you mean `amount`?"]
    const files = { "App.vue": App, "parts/Card.vue": other }
    assert.deepEqual(await said(files), all.sort())
    assert.deepEqual(await said(files, { options: { check: false } }), [])
  })

test("says nothing when it is not sure", async () => {
  const use = 'import Card from "./Card.vue"\n', page = (script, html) => `<script setup>\n${use}${script}\n</script>\n<template>\n<div>${html}</div>\n</template>\n`
  const titel = page("", '<Card titel="a" />')
  // Card gives the rest to another component, itself or because it stands first, or gets props from elsewhere
  assert.deepEqual(await said({ "App.vue": titel, "Card.vue": Card.replace("<p>", '<p v-bind="$attrs">') }), [])
  assert.deepEqual(await said({ "App.vue": titel, "Card.vue": Card.replace("<p>{{ title }}</p>", "<Inner />").replace("<script setup>", '<script setup>\nimport Inner from "./Inner.vue"'), "Inner.vue": "<template><b /></template>" }), [])
  assert.deepEqual(await said({ "App.vue": titel, "Card.vue": Old.replace("props:", "mixins: [], props:") }), [])
  assert.deepEqual(await said({ "App.vue": titel, "Card.vue": Old.replace('["title"]', "{ title: String, ...{} }") }), [])
  // Names of v-for and slots, of the app itself, and two words that look like each other
  assert.deepEqual(await said({ "Card.vue": Card, "App.vue": page('import Two from "./Two.vue"\nconst routes = [], items = []', '<Two /><p v-for="item in items">{{ item }}{{ route(1) }}</p><Card v-slot="{ itemz }">{{ itemz }}{{ $item }}</Card>'), "Two.vue": page("const routes = [1]", "{{ route(2) }}{{ routes }}") }), [])
  assert.deepEqual(await said({ "Card.vue": Old.replace('["title"]', '["title", "size"]'), "App.vue": page("", '<Card side="a" />') }), [])
})

test("a server says it too, and no more when the other component changed", async () => {
  const App = `<script setup>\nimport Card from "./Card.vue"\n</script>\n<template>\n<Card titel="a" />\n</template>\n`
  let before
  const out = await said({ "App.vue": App, "Card.vue": Card }, { serve: async (s, dir, out) => {
    before = out.length
    writeFileSync(join(dir, "Card.vue"), Card.replace("title: String", "titel: String"))
    s.moduleGraph.invalidateAll()
    await s.transformRequest("/App.vue")
    assert.equal(out.length, before)
  } })
  assert.equal(before, 1)
  assert.deepEqual(out, ["App.vue:5 <Card> has no prop `titel`, did you mean `title`?"])
})

test("Node stays there while the build waits for the helper", () => {
  const dir = project({ "main.js": 'import "./app.css"\nexport default 1\n', "app.css": '@import "tailwindcss";\n', "a.html": '<p class="mt-1">' }, null), at = n => JSON.stringify(import.meta.resolve(n))
  // In a process of its own, where nothing else keeps it alive
  writeFileSync(join(dir, "build.mjs"), `import tailwindcss from ${at("@tailwindcss/postcss")}\nimport { cssCache } from ${JSON.stringify(pathToFileURL(join(root, "src/index.mjs")).href)}\nconst from = ${JSON.stringify(join(dir, "app.css"))}, input = (await import("node:fs")).readFileSync(from, "utf8")\nconst { default: postcss } = await import(${at("postcss")})\nconst r = await postcss(cssCache(() => [tailwindcss({ base: ${JSON.stringify(dir)} })], { root: ${JSON.stringify(dir)}, cache: { dir: ${JSON.stringify(join(dir, "node_modules-kept"))} } })).process(input + process.argv[2], { from })\nconsole.log("done", r.css.length > 100)\n`)
  for (const more of ["", "", "/* other */", ""]) { const r = spawnSync("node", ["build.mjs", more], { cwd: dir, encoding: "utf8" }); assert.match(r.stdout, /done true/, `${r.status} ${r.stderr}`) }
})
