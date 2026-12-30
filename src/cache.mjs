// Results of slow steps of a build, kept on disk for as long as what they were made from stays the same.
//
// With Tailwind 4 the CSS also depends on the class names in the project. Those are looked up every time, which is fast.
// Only when a name came or went that means something to Tailwind is the CSS made again; when in doubt it is, too.
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { Worker } from "node:worker_threads"

export const hash = (...xs) => { const h = createHash("sha256"); for (const x of xs) h.update(String(x)).update("\0"); return h.digest("hex").slice(0, 32) }
const read = f => { try { return readFileSync(f, "utf8") } catch { return undefined } }
// Through another name, so that two builds at once never see half a file
const write = (f, s) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(`${f}.${process.pid}`, s); renameSync(`${f}.${process.pid}`, f) }
const json = f => { try { return JSON.parse(readFileSync(f, "utf8")) } catch { return undefined } }

// The hash of a file, worked out again only when its time or size changed: many styles are made from the same few files
const known = new Map()
function fileHash(f) {
  const t = statSync(f, { throwIfNoEntry: false })
  if (!t) return undefined
  const k = known.get(f)
  if (k?.time === t.mtimeMs && k.size === t.size) return k.hash
  const h = hash(read(f))
  known.set(f, { time: t.mtimeMs, size: t.size, hash: h })
  return h
}

// Many small results in one file, which is read once. What a build did not use is left out when it is written
function pack(file) {
  const old = json(file) ?? {}, now = {}
  let fresh = false
  return {
    get: k => k in old ? now[k] = old[k] : now[k],
    set: (k, v) => { now[k] = v; fresh = true },
    save: () => { if (fresh) write(file, JSON.stringify(now)); fresh = false },
  }
}

const LOCKS = ["package.json", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml", "bun.lock", "bun.lockb"]
const CONFIGS = ["vite", "postcss", "tailwind"].flatMap(n => ["js", "mjs", "cjs", "ts", "mts", "cts"].map(e => `${n}.config.${e}`))

/** Where results are kept, and which files decide what they are. Nothing in CI, where they would be gone at the next build. */
export function settings(cache, root) {
  if (cache === false || process.env.VUELOCE === "0" || (process.env.CI && !cache)) return undefined
  const { dir = join(root, "node_modules/.cache/vueloce"), files = [] } = cache || {}
  for (const f of files) if (!existsSync(join(root, f))) throw new Error(`vueloce: there is no ${f}`)
  const all = [...new Set([...LOCKS, ...CONFIGS, ...files])]
  return { dir, root, base: hash(process.env.NODE_ENV, process.version, VERSION, ...all.map(f => read(join(root, f)) ?? "")) }
}
const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version

/** The PostCSS plugins, for css.postcss.plugins: they only run for CSS that changed. */
export function cssCache(plugins, { cache, root = process.cwd(), count = {} } = {}) {
  if (typeof plugins !== "function") throw new Error("cssCache: give it a function that makes the plugins, as in cssCache(() => [tailwindcss()])")
  count.kept = count.made = 0
  const at = settings(cache, root)
  let inner
  // Without Tailwind 4 the plugins do their work as before
  try { inner = createRequire(createRequire(join(root, "package.json")).resolve("@tailwindcss/postcss")) } catch {}
  return at && inner ? [cached(plugins, at, inner, count)] : plugins()
}

function cached(plugins, { dir, root, base }, inner, count) {
  const small = pack(join(dir, "css.json"))
  const { Scanner } = inner("@tailwindcss/oxide")
  let tailwind
  const load = () => tailwind ??= import(pathToFileURL(inner.resolve("@tailwindcss/node")))
  const scan = sources => new Scanner({ sources }).scan().sort()

  // The project is searched on another thread, from the start of the build, in the places of the last time
  const early = new Map(), live = new Map(), own = new WeakSet()
  const last = join(dir, "css", hash(base) + ".last")
  const ahead = json(last)
  if (ahead) early.set(ahead.file, { sources: JSON.stringify(ahead.sources), names: search(inner.resolve("@tailwindcss/oxide"), ahead.sources) })
  async function scanned(file, sources) {
    const e = early.get(file)
    early.delete(file)
    if (!e) write(last, JSON.stringify({ file, sources }))
    const all = JSON.stringify(sources), ahead = e?.sources === all && await e.names
    if (ahead) return ahead
    // A dev server comes here after every change: this scanner only reads what changed. As with Tailwind itself, a name
    // that is gone stays until the server starts again
    if (!live.has(all)) {
      live.set(all, { scanner: new Scanner({ sources }), names: new Set() })
      own.add(live.get(all).scanner)
    }
    const { scanner, names } = live.get(all)
    for (const n of scanner.scan()) names.add(n)
    return [...names].sort()
  }

  // The same plugins every time: Tailwind remembers what it made before
  let system, chain, turn
  /** What Tailwind finds from here on, when it looks for names itself. */
  function listen() {
    const scans = [], real = Scanner.prototype.scan
    Scanner.prototype.scan = function () {
      const names = real.call(this)
      if (!own.has(this)) scans.push({ names: [...names].sort(), files: new Set(this.files) })
      return names
    }
    return { scans, stop: () => { Scanner.prototype.scan = real } }
  }

  const where = (input, from) => new Promise(done => {
    const w = new Worker(new URL("./sources.mjs", import.meta.url), { workerData: { tailwind: pathToFileURL(inner.resolve("@tailwindcss/node")).href, input, from, root } })
    w.once("message", done)
    w.once("error", () => done(undefined))
    w.once("exit", () => done(undefined))
  })

  /** Whether one of these names can change the CSS. */
  async function matters(names, input, from) {
    if (names.some(n => n.startsWith("--"))) return true
    if (!names.length) return false
    // A dev server asks this after every change: what Tailwind made of the same CSS is kept. Not of a plugin that changed: that needs a restart
    if (system?.input !== input) system = { input, from: (await load()).__unstable__loadDesignSystem(input, { base: dirname(from) }) }
    return (await system.from).candidatesToCss(names).some(css => css !== null)
  }

  return {
    postcssPlugin: "vueloce",
    async Once(page, { result, postcss }) {
      const from = result.opts.from ?? join(root, "none.css")
      const input = page.toString()
      const key = hash(base, from, input), file = join(dir, "css", key)
      // Vite still looks for url() in it. All other CSS goes along as one text: reading 2 MB only to write it again is slow
      const use = parts => {
        page.removeAll()
        for (const [before, css] of parts.slice(0, -1)) {
          const node = postcss.parse(css, { from }).first
          page.append(node)
          node.raws.before = before
        }
        page.raws.after = parts.at(-1)[0]
        page.raws.semicolon = false
      }
      const old = small.get(key) ?? json(`${file}.json`)
      let again
      if (old && old.deps.every(([f, h]) => fileHash(f) === h)) {
        const css = old.text ?? read(`${file}.css`)
        const names = old.sources ? await scanned(file, old.sources) : []
        const before = new Set(old.names), now = new Set(names)
        const changed = [...names.filter(n => !before.has(n)), ...old.names.filter(n => !now.has(n))]
        if (css !== undefined && hash(css) === old.css && !await matters(changed, input, from)) {
          count.kept++
          if (changed.length) write(`${file}.json`, JSON.stringify({ ...old, names }))
          result.messages.push(...old.messages)
          return use(JSON.parse(css))
        }
        // Only the names are different: where they are looked up stays the same
        if (old.sources) again = { ...old, names }
      }
      count.made++
      if (again) {
        const made = await (chain ??= postcss(plugins())).process(input, { from, map: false })
        const parts = split(made.root), css = JSON.stringify(parts)
        write(`${file}.css`, css)
        write(`${file}.json`, JSON.stringify({ ...again, css: hash(css) }))
        result.messages.push(...again.messages)
        return use(parts)
      }
      // Only CSS that takes in Tailwind has classes from the project in it; @apply and @reference do not
      const info = /@import|@tailwind/.test(input) ? where(input, from) : undefined
      const run = () => (chain ??= postcss(plugins())).process(input, { from, map: false })
      let made, scans
      if (!info) made = await run()
      else {
        // One at a time: otherwise the names that one finds count for the other
        const before = turn
        let next
        turn = new Promise(done => { next = done })
        await before
        const heard = listen()
        try { made = await run() } finally { heard.stop(); next() }
        scans = heard.scans
      }
      const messages = made.messages.filter(m => /dependency$/.test(m.type)).map(m => ({ ...m, parent: from }))
      const parts = split(made.root)
      result.messages.push(...messages)
      use(parts)
      const keep = (sources, deps, names, searched) => {
        const css = JSON.stringify(parts)
        // The files that are searched are in `names`; the others have to stay as they are
        const all = new Set([...deps, ...messages.filter(m => m.type === "dependency" && !searched.has(m.file)).map(m => m.file)])
        const entry = { css: hash(css), deps: [...all].map(f => [f, fileHash(f)]), sources, names, messages: messages.filter(m => !searched.has(m.file)) }
        if (!sources) {
          small.set(key, { ...entry, text: css })
          return later(small)
        }
        write(`${file}.css`, css)
        write(`${file}.json`, JSON.stringify(entry))
        write(last, JSON.stringify({ file, sources }))
      }
      if (!info) return keep(null, [], [], new Set())
      // The build goes on meanwhile. When it cannot be told which names went into this CSS, it is not kept
      const done = info.then(i => {
        if (!i) return
        if (!i.sources) keep(null, i.deps, [], new Set())
        else if (scans.length === 1) keep(i.sources, i.deps, scans[0].names, scans[0].files)
      }).finally(() => pending.delete(done))
      pending.add(done)
    },
  }
}

// What is still being written down after its CSS was given
const pending = new Set()
export const settled = async () => { while (pending.size) await Promise.all(pending) }

function search(oxide, sources) {
  const w = new Worker(`const { workerData: d, parentPort } = require("node:worker_threads")
    parentPort.postMessage(new (require(d.oxide).Scanner)({ sources: d.sources }).scan().sort())`, { eval: true, workerData: { oxide, sources } })
  w.unref()
  return new Promise(done => { w.once("message", done); w.once("error", () => done(undefined)); w.once("exit", () => done(undefined)) })
}

/** The CSS as [text before, rule with a url] and at the end [text]. */
function split(root) {
  const parts = []
  let text = ""
  root.each((node, i) => {
    const before = node.raws.before ?? (i ? "\n" : ""), css = node.toString() + (node.type === "decl" || (node.type === "atrule" && !node.nodes) ? ";" : "")
    if (/url\(|image-set\(/i.test(css) && node.type !== "comment") { parts.push([text + before, css]); text = "" }
    else text += before + css
  })
  parts.push([text + (root.raws.after ?? "")])
  return parts
}

/** Vue's compiler, loaded when it is needed and not before. */
export function lazyCompiler(vue, root) {
  const load = () => createRequire(join(root, "package.json"))("vue/compiler-sfc")
  let real
  // The plugin asks for this one at the start of every build: nothing to forget when nothing was loaded
  const get = (_, k) => k === "invalidateTypeCache" ? real?.[k] : (real ??= load())[k]
  vue.api.options = { ...vue.api.options, compiler: new Proxy({}, { get, has: (_, k) => k in (real ??= load()) }) }
  return vue
}

// At the end of a build, or after a moment of rest of a server
const timers = new Map()
function later(p) {
  clearTimeout(timers.get(p))
  timers.set(p, setTimeout(() => { timers.delete(p); p.save() }, 1000).unref())
}
process.on("exit", () => { for (const p of timers.keys()) p.save() })

/** What the Vue plugin gives for a file, as long as the file and the settings stay the same. */
export function cachedHook(hook, name, { dir, base: files }, made, state) {
  const base = hash(name, files, made)
  const fn = hook.handler ?? hook
  const small = pack(join(dir, `vue-${name}.json`))
  const handler = async function (...a) {
    const id = name === "load" ? a[0] : a[1], path = id.split("?")[0]
    // Without a question mark `load` gives nothing, and `transform` has the file already
    if (name === "load" && !id.includes("?")) return fn.apply(this, a)
    const source = !path.endsWith(".vue") ? undefined : id === path ? a[0] : read(path)
    if (source === undefined) return fn.apply(this, a)
    const key = hash(base, state.maps, id, source, name === "load" || id === path ? "" : a[0], JSON.stringify(a.at(-1) ?? null))
    const old = small.get(key)
    if (old) return old.r ?? undefined
    const r = await fn.apply(this, a)
    const plain = r && typeof r === "object" ? { code: r.code, map: state.maps ? r.map : { mappings: "" }, meta: r.meta, moduleType: r.moduleType, moduleSideEffects: r.moduleSideEffects } : r
    small.set(key, { r: plain ?? null })
    later(small)
    return r
  }
  if (!hook.handler) return handler
  // The same object: the plugin puts a filter on it later
  hook.handler = handler
  return hook
}
