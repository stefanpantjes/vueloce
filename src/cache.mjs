// Results of slow steps of a build, kept on disk for as long as what they were made from stays the same.
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

export const hash = (...xs) => { const h = createHash("sha256"); for (const x of xs) h.update(String(x)).update("\0"); return h.digest("hex").slice(0, 32) }
export const read = f => { try { return readFileSync(f, "utf8") } catch { return undefined } }
// Through another name, so that two builds at once never see half a file
export const write = (f, s) => { mkdirSync(dirname(f), { recursive: true }); writeFileSync(`${f}.${process.pid}`, s); renameSync(`${f}.${process.pid}`, f) }
export const json = f => { try { return JSON.parse(readFileSync(f, "utf8")) } catch { return undefined } }

// The hash of a file, worked out again only when its time or size changed: many styles are made from the same few files
const known = new Map()
export function fileHash(f) {
  const t = statSync(f, { throwIfNoEntry: false })
  if (!t) return undefined
  const k = known.get(f)
  if (k?.time === t.mtimeMs && k.size === t.size) return k.hash
  const h = hash(read(f))
  known.set(f, { time: t.mtimeMs, size: t.size, hash: h })
  return h
}

// Many small results in one file, which is read once. What a build did not use is left out when it is written
export function pack(file) {
  const old = json(file) ?? {}, now = {}
  let fresh = false
  return {
    get: k => k in old ? now[k] = old[k] : now[k],
    set(k, v) { now[k] = v; fresh = true; later(this) },
    save: () => { if (fresh) write(file, JSON.stringify(now)); fresh = false },
  }
}

// At the end of a build, or after a moment of rest of a server
const timers = new Map()
function later(p) {
  clearTimeout(timers.get(p))
  timers.set(p, setTimeout(() => { timers.delete(p); p.save() }, 1000).unref())
}
export const saveAll = () => { for (const [p, t] of timers) { clearTimeout(t); p.save() } timers.clear() }
process.on("exit", saveAll)

const LOCKS = ["package.json", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml", "bun.lock", "bun.lockb"]
const CONFIGS = ["vite", "postcss", "tailwind"].flatMap(n => ["js", "mjs", "cjs", "ts", "mts", "cts"].map(e => `${n}.config.${e}`))
const VERSION = json(new URL("../package.json", import.meta.url)).version

/** Where results are kept, and which files decide what they are. Nothing in CI, where they would be gone at the next build. */
export function settings(cache, root) {
  if (cache === false || process.env.VUELOCE === "0" || (process.env.CI && !cache)) return undefined
  const { dir = join(root, "node_modules/.cache/vueloce"), files = [] } = cache || {}
  for (const f of files) if (!existsSync(join(root, f))) throw new Error(`vueloce: there is no ${f}`)
  const all = [...new Set([...LOCKS, ...CONFIGS, ...files])]
  return { dir, root, base: hash(process.env.NODE_ENV, process.version, VERSION, ...all.map(f => read(join(root, f)) ?? "")) }
}

/** Vue's compiler, loaded when it is needed and not before. */
export function lazyCompiler(vue, root) {
  const load = () => createRequire(join(root, "package.json"))("vue/compiler-sfc")
  let real
  // The plugin asks for this one at the start of every build: nothing to forget when nothing was loaded
  const get = (_, k) => k === "invalidateTypeCache" ? real?.[k] : (real ??= load())[k]
  vue.api.options = { ...vue.api.options, compiler: new Proxy({}, { get, has: (_, k) => k in (real ??= load()) }) }
}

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
    return r
  }
  if (!hook.handler) return handler
  // The same object: the plugin puts a filter on it later
  hook.handler = handler
  return hook
}
