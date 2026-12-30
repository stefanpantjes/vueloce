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
import { JSDOM } from "jsdom"
import { build, createServer } from "vite"
import vueloce, { cssCache } from "../src/index.mjs"
import { settled } from "../src/cache.mjs"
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
    // Setup.vue is left to Vue
    assert.match(r.stdout, /^4 components: 3 the same, 0 different, 1 left/, r.stdout + r.stderr)
  })

test("an app does the same in a page", async () => {
  const seen = []
  for (const ours of [false, true]) {
    const dir = project(), count = {}
    // Outside production Vue keeps comments in a template, and we never do
    const vue = vuePlugin({ template: { compilerOptions: { comments: false } } })
    await run(dir, [ours ? vueloce(vue, { root: dir, cache: cache(dir), count }) : vue], { define: { "process.env.NODE_ENV": '"production"' } })
    if (ours) assert.deepEqual(count, { native: 2, vue: 1 })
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
    [{}, 2],
    [{ template: { compilerOptions: { whitespace: "preserve", isCustomElement: t => t === "x-y" } } }, 2],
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
    return JSON.stringify(["/a.vue", "", s])
  }).join("\n") + "\n"
  const r = spawnSync(program, [], { input, maxBuffer: 1 << 29 })
  assert.equal(r.status, 0, r.stderr.toString().slice(-300))
  let n = 0
  for (let i = 0; i < r.stdout.length; n++) { const e = r.stdout.indexOf(10, i), l = r.stdout.toString("utf8", i, e); i = e + 1 + (l.startsWith("yes ") ? +l.slice(4) : 0) }
  assert.equal(n, 3000)
})
