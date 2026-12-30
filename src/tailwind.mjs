// CSS of Tailwind 4 that is only made again when it would be different, through PostCSS and through Tailwind's Vite plugin.
//
// It also depends on the class names in the project. Those are looked up every time, which is fast. Only when a name came
// or went that means something to Tailwind is the CSS made again; when in doubt it is, too.
// After a first build, looking them up starts on another thread together with the build: it is needed only after other work.
import { createRequire } from "node:module"
import { statSync } from "node:fs"
import { basename, dirname, join, sep } from "node:path"
import { pathToFileURL } from "node:url"
import { Worker } from "node:worker_threads"
import { fileHash, hash, json, pack, read, saveAll, settings, write } from "./cache.mjs"

const said = new Set()
const say = what => { if (what && !said.has(what)) { said.add(what); console.info(`vueloce: ${what}`) } }

// What is still being written down after its CSS was given
const pending = new Set()
export const settled = async () => { while (pending.size) await Promise.all(pending); saveAll() }

/** Around the PostCSS plugins, or around Tailwind's Vite plugin. */
export function cssCache(plugins, { cache, root = process.cwd(), count = {} } = {}) {
  const vite = Array.isArray(plugins) && plugins.some(p => p?.name?.startsWith("@tailwindcss/vite"))
  if (!vite && typeof plugins !== "function") throw new Error("cssCache: give it a function that makes PostCSS plugins, as in cssCache(() => [tailwindcss()]), or Tailwind's Vite plugin, as in cssCache(tailwindcss())")
  count.kept = count.made = 0
  const at = settings(cache, root)
  let inner
  // Without Tailwind 4 the plugins do their work as before
  try { inner = createRequire(createRequire(join(root, "package.json")).resolve(vite ? "@tailwindcss/vite" : "@tailwindcss/postcss")) } catch {}
  if (!at || !inner) return vite ? plugins : plugins()
  const keep = keeper(at, inner, count, vite ? "vite" : "postcss")
  return vite ? plugins.map(p => aroundVite(p, keep)) : [aroundPostcss(plugins, keep, root)]
}

// A dev server needs nothing: there Tailwind's plugin itself only does what changed
function aroundVite(plugin, keep) {
  if (plugin.name !== "@tailwindcss/vite:generate:build") return plugin
  const { transform } = plugin, fn = transform.handler
  const handler = async function (code, id, ...rest) {
    if (rest[0]?.ssr) return fn.call(this, code, id, ...rest)
    const r = await keep(code, id.split("?")[0], async () => {
      const r = await fn.call(this, code, id, ...rest)
      return { value: r ? { code: r.code, map: r.map ?? null } : null }
    }, id)
    return r.value ? { ...r.value, map: r.value.map ?? undefined } : undefined
  }
  return { ...plugin, transform: { ...transform, handler } }
}

function aroundPostcss(plugins, keep, root) {
  // The same plugins every time: Tailwind remembers what it made before
  let chain
  return {
    postcssPlugin: "vueloce",
    async Once(page, { result, postcss }) {
      const from = result.opts.from ?? join(root, "none.css"), input = page.toString()
      const { value, messages } = await keep(input, from, async () => {
        const made = await (chain ??= postcss(plugins())).process(input, { from, map: false })
        return { value: split(made.root), messages: made.messages.filter(m => /dependency$/.test(m.type)).map(m => ({ ...m, parent: from })) }
      })
      result.messages.push(...messages)
      // Vite still looks for url() in it. All other CSS goes along as one text: reading 2 MB only to write it again is slow
      page.removeAll()
      for (const [before, css] of value.slice(0, -1)) {
        const node = postcss.parse(css, { from }).first
        page.append(node)
        node.raws.before = before
      }
      page.raws.after = value.at(-1)[0]
      page.raws.semicolon = false
    },
  }
}

/** Finished files that Tailwind reads for nothing cost most of its time, and give CSS for names that only look like classes. */
function advice(files, root) {
  const size = {}
  let all = 0
  for (const f of files) {
    const n = statSync(f, { throwIfNoEntry: false })?.size ?? 0, top = f.startsWith(root + sep) ? f.slice(root.length + 1).split(sep)[0] : ""
    all += n
    if (["public", "dist", "build", "storage", "static"].includes(top)) size[top] = (size[top] ?? 0) + n
  }
  const [dir, most] = Object.entries(size).sort((a, b) => b[1] - a[1])[0] ?? []
  if (most > 2e6 && most > all / 2) return `Tailwind looks for class names in ${(most / 1e6).toFixed(0)} MB of ${dir}/, and in ${((all - most) / 1e6).toFixed(1)} MB of other files. When there are no classes of yours in it, builds are faster with this in the CSS, behind the import of Tailwind: @source not "<path to ${dir}>";`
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

/** The other thread: `ahead` are the names it looked up at the start, `where` works out where Tailwind looks for names for some CSS. */
function helper(data) {
  const jobs = new Map()
  let w, count = 0
  const end = () => { w = undefined; for (const done of jobs.values()) done(undefined); jobs.clear() }
  const start = () => {
    w = new Worker(new URL("./sources.mjs", import.meta.url), { workerData: data })
    w.on("message", ({ n, r }) => { jobs.get(n)?.(r); jobs.delete(n); if (!jobs.size) w?.unref() })
    w.on("error", end)
    w.on("exit", end)
  }
  const ask = n => new Promise(done => { jobs.set(n, done); w.ref() })
  if (data.sources) start()
  const first = data.sources ? ask(0) : Promise.resolve(undefined)
  // Nobody has to wait for this one at the end of a build that did not need it. Who does, keeps Node alive until it is there
  const ahead = () => { if (jobs.has(0)) w.ref(); return first }
  w?.unref()
  return { ahead, where(input, from) { if (!w) start(); const r = ask(++count); w.postMessage({ n: count, input, from }); return r } }
}

/** Gives what `make` gives, from before when it would be the same. `make` gives { value, messages }. */
function keeper({ dir, root, base }, inner, count, kind) {
  const small = pack(join(dir, `css-${kind}.json`)), last = join(dir, "css", `${hash(base, kind)}.last`)
  const { Scanner } = inner("@tailwindcss/oxide")
  const oxide = inner.resolve("@tailwindcss/oxide"), tailwind = pathToFileURL(inner.resolve("@tailwindcss/node")).href
  let node, system, turn
  const load = () => node ??= import(tailwind)
  // Only where the last build looked: in a first build it would take the processor from Sass and Vite, and gain nothing
  const { ahead, where } = helper({ oxide, tailwind, root, sources: json(last)?.sources })
  const live = new Map(), own = new WeakSet()

  /** The names in these places. */
  async function lookUp(sources) {
    const all = JSON.stringify(sources), early = live.size ? undefined : await ahead()
    let s = live.get(all)
    if (!s) {
      live.set(all, s = { scanner: new Scanner({ sources }), names: new Set() })
      own.add(s.scanner)
      const found = early?.find(e => JSON.stringify(e.sources) === all)
      if (found) return found.names
    }
    // A dev server comes here after every change: this scanner only reads what changed. As with Tailwind itself, a name
    // that is gone stays until the server starts again
    for (const n of s.scanner.scan()) s.names.add(n)
    return [...s.names].sort()
  }

  /** While `run` works, Tailwind gets the names that were looked up ahead, if they are of the same files. Gives what it used. */
  async function listen(run) {
    // One at a time: otherwise the names that one finds count for the other
    const before = turn
    let next
    turn = new Promise(done => { next = done })
    await before
    const early = await ahead(), scans = [], real = Scanner.prototype.scan
    Scanner.prototype.scan = function () {
      if (own.has(this)) return real.call(this)
      let names, files
      if (early?.length) {
        files = this.files
        const list = [...files].sort().join("\n"), i = early.findIndex(e => e.files === list)
        // Once only, as after that something can have changed. When they are other files, these are read by another scanner:
        // what a scanner has listed, it does not read any more
        names = i < 0 ? new Scanner({ sources: files.map(f => ({ base: dirname(f), pattern: basename(f), negated: false })) }) : early.splice(i, 1)[0].names
        if (i < 0) names = real.call(names)
      } else names = real.call(this)
      scans.push({ names: [...names].sort(), files: new Set(files ?? this.files) })
      return names
    }
    try { return [await run(), scans] } finally { Scanner.prototype.scan = real; next() }
  }

  /** Whether one of these names can change the CSS. */
  async function matters(names, input, from) {
    if (names.some(n => n.startsWith("--"))) return true
    if (!names.length) return false
    // A dev server asks this after every change: what Tailwind made of the same CSS is kept
    if (system?.input !== input) system = { input, from: load().then(t => t.__unstable__loadDesignSystem(input, { base: dirname(from) })) }
    return (await system.from).candidatesToCss(names).some(css => css !== null)
  }

  return async function keep(input, from, make, id = from) {
    const key = hash(base, id, input), file = join(dir, "css", key)
    const old = small.get(key) ?? json(`${file}.json`)
    let again
    if (old?.deps.every(([f, h]) => fileHash(f) === h)) {
      const text = old.text ?? read(`${file}.css`)
      const names = old.sources ? await lookUp(old.sources) : []
      const before = new Set(old.names), now = new Set(names)
      const changed = [...names.filter(n => !before.has(n)), ...old.names.filter(n => !now.has(n))]
      if (text !== undefined && hash(text) === old.css && !await matters(changed, input, from)) {
        count.kept++
        if (changed.length) write(`${file}.json`, JSON.stringify({ ...old, names }))
        return { value: JSON.parse(text), messages: old.messages }
      }
      // Only the names are different: where they are looked up stays the same
      if (old.sources) again = { ...old, names }
    }
    count.made++
    const store = ({ value, messages }, sources, deps, names, searched) => {
      const text = JSON.stringify(value)
      // The files that are searched are in `names`; the others have to stay as they are
      const all = new Set([...deps, ...messages.filter(m => m.type === "dependency" && !searched.has(m.file)).map(m => m.file)])
      const entry = { css: hash(text), deps: [...all].map(f => [f, fileHash(f)]), sources, names, messages: messages.filter(m => !searched.has(m.file)) }
      if (!sources) return small.set(key, { ...entry, text })
      write(`${file}.css`, text)
      write(`${file}.json`, JSON.stringify(entry))
      write(last, JSON.stringify({ sources }))
    }
    const full = async () => { const r = await make(); return { value: r.value, messages: r.messages ?? [] } }
    if (again) {
      const r = await full(), text = JSON.stringify(r.value)
      write(`${file}.css`, text)
      write(`${file}.json`, JSON.stringify({ ...again, css: hash(text) }))
      return r
    }
    // Only CSS that takes in Tailwind has classes from the project in it; @apply and @reference do not
    const project = /@import|@tailwind/.test(input)
    // Through PostCSS the files that count are in the messages. Tailwind's Vite plugin does not give them
    if (!project && (kind === "postcss" || !/@(apply|reference|theme|plugin|config|variant|utility)|theme\(|--(alpha|spacing|theme)\(/.test(input))) {
      const r = await full()
      store(r, null, [], [], new Set())
      return r
    }
    const info = where(input, from)
    const [r, scans] = project ? await listen(full) : [await full(), []]
    // The build goes on meanwhile. When it cannot be told which names went into this CSS, it is not kept
    const done = info.then(i => {
      if (!i) return
      if (!i.sources) store(r, null, i.deps, [], new Set())
      if (i.sources && scans.length === 1) say(advice(scans[0].files, root))
      if (i.sources && scans.length === 1) store(r, i.sources, i.deps, scans[0].names, scans[0].files)
    }).finally(() => pending.delete(done))
    pending.add(done)
    return r
  }
}
