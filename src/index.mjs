// The Vue plugin of Vite with a native compiler in front of it. What that does not support goes to the Vue plugin as before.
import { createHash } from "node:crypto"
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { availableParallelism } from "node:os"
import { join, relative } from "node:path"
import { fileURLToPath } from "node:url"
import { cachedHook, lazyCompiler, read, settings } from "./cache.mjs"
import { mistakes } from "./mistakes.mjs"
import { hot, lineMap } from "./output.mjs"
import { settled } from "./tailwind.mjs"
import { worker } from "./worker.mjs"

export { cssCache } from "./tailwind.mjs"

/** The versions of Vue of which the output was compared with that of Vue's own compiler. */
export const TESTED = { from: [3, 5, 40], before: [3, 6, 0] }

const SETUP = /<script\b[^>]*\bsetup\b/

const program = fileURLToPath(new URL(`../bin/vueloce-${process.platform}-${process.arch}`, import.meta.url))

export default function vueloce(vue, options = {}) {
  if (vue?.name !== "vite:vue") throw new Error("vueloce: give it the Vue plugin, as in vueloce(vue())")
  if (process.env.VUELOCE === "0") return vue
  const root = options.root ?? process.cwd()
  const count = options.count ?? {}
  const state = { on: true, maps: true }
  count.native = count.vue = 0
  let workers = [], dev = false, ask

  const cache = settings(options.cache, root)
  // Before the plugin is changed: what it is set to decides what it makes
  const made = JSON.stringify(vue.api?.options, (k, v) => k === "compiler" || k === "devServer" ? undefined : typeof v === "function" || v instanceof RegExp ? String(v) : v)
  if (cache) {
    lazyCompiler(vue, root)
    vue.load = cachedHook(vue.load, "load", cache, made, state)
    vue.transform = cachedHook(vue.transform, "transform", cache, made, state)
  }

  const hook = vue.transform.handler ? vue.transform : { handler: vue.transform }
  const transform = hook.handler
  const handler = async function (code, id, ...rest) {
    if (id.endsWith(".vue") && state.on && !rest[0]?.ssr && (ask.inline || !SETUP.test(code)) && !ask.leaves(code)) {
      // One more only when there is work for it: starting a program takes longer than compiling a few components
      let w = workers.reduce((a, b) => b.busy < a.busy ? b : a, { busy: Infinity })
      if (w.busy >= 8 && workers.length < Math.min(4, availableParallelism())) workers.push(w = worker(program, [ask.keep && "preserve", ask.inline && "inline"].filter(Boolean)))
      const js = await w.ask(JSON.stringify([id, ask.custom(code), code, ask.id(id, code)])).catch(e => {
        if (state.on) this.warn(`${e.message}. The Vue plugin does the rest`)
        state.on = false
      })
      if (js !== undefined) {
        count.native++
        return { code: dev ? hot(js, id) : js, map: state.maps ? lineMap(js, id, code) : { mappings: "" } }
      }
    }
    if (id.endsWith(".vue")) count.vue++
    return transform.call(this, code, id, ...rest)
  }
  // In its place, and not in a copy: the plugin puts a filter on this object later
  if (vue.transform.handler) vue.transform.handler = handler
  else vue.transform = handler

  // Around the cache: a component that was kept can use one that changed
  const check = options.check !== false && mistakes(program, cache)
  if (check) {
    const h = vue.transform.handler ? vue.transform : { handler: vue.transform }, make = h.handler
    const seen = async function (code, id, ...rest) {
      const r = await make.call(this, code, id, ...rest)
      if (id.endsWith(".vue") && state.found && !rest[0]?.ssr) {
        if (state.serve) await check.one(this, id, code)
        else check.add(id, code)
      }
      return r
    }
    if (vue.transform.handler) vue.transform.handler = seen
    else vue.transform = seen
    const { buildEnd } = vue
    vue.buildEnd = async function (error) {
      await buildEnd?.call(this, error)
      if (!error && !state.serve) await check.all(this)
    }
  }

  const { configResolved, closeBundle } = vue
  vue.configResolved = function (c) {
    configResolved?.call(this, c)
    dev = c.command === "serve" && !c.isProduction
    state.maps = c.command === "serve" || !!c.build.sourcemap
    ask = questions(vue.api?.options ?? {}, c)
    const why = !existsSync(program) ? `there is no program for ${process.platform}-${process.arch}` : ask.why ?? untested(root)
    state.on = !why
    state.found = existsSync(program)
    state.serve = c.command === "serve"
    if (why) c.logger.info(`vueloce: ${why}, so the Vue plugin compiles all components`)
  }
  vue.closeBundle = async function (...a) {
    if (check) check.stop()
    workers.forEach(w => w.stop())
    workers = []
    // Vite can stop the process right behind this
    await settled()
    return closeBundle?.apply(this, a)
  }
  return vue
}

/** What the settings of the Vue plugin mean for the native compiler. */
function questions({ template = {}, features = {}, script = {}, customElement, include, exclude }, { root, isProduction, command }) {
  const { whitespace, isCustomElement, comments, ...compiler } = template.compilerOptions ?? {}
  const { compilerOptions, transformAssetUrls: urls, ...other } = template
  const set = o => Object.keys(o).filter(k => o[k] !== undefined && !(Array.isArray(o[k]) && !o[k].length))
  const unknown = [...set(compiler).map(k => `template.compilerOptions.${k}`), ...set(other).map(k => `template.${k}`), ...["customElement", "prodDevtools", "vapor"].filter(k => features[k]).map(k => `features.${k}`)]
  if (include && String(include) !== "/\\.vue$/") unknown.push("include")
  if (exclude) unknown.push("exclude")
  if (customElement && String(customElement) !== "/\\.ce\\.vue$/") unknown.push("customElement")
  if (urls && typeof urls === "object" && Object.keys(urls).some(k => !["base", "includeAbsolute"].includes(k))) unknown.push("template.transformAssetUrls with tags")
  if (comments) unknown.push("template.compilerOptions.comments")
  // Unless told otherwise, the Vue plugin also makes imports of /logo.png
  const absolute = urls !== false && (urls?.includeAbsolute ?? true)
  return {
    why: unknown.length ? `${unknown.join(", ")} ${unknown.length > 1 ? "are" : "is"} not supported` : undefined,
    keep: whitespace === "preserve",
    // Only in a build does Vue put the template inside setup(), and that is the only way we know
    inline: command === "build" && !set(script).length,
    leaves: code => absolute && (/[\s"'](src|poster|srcset)\s*=\s*["']?\s*\//.test(code) || (/<(image|use)\b/.test(code) && /[\s"'](xlink:)?href\s*=\s*["']?\s*\//.test(code))),
    // The id of scoped styles, as the Vue plugin makes it. It reads the file itself for the styles, so it has to be the same
    id: (path, code) => /<style\b[^>]*\bscoped\b/.test(code) && !features.componentIdGenerator && read(path) === code ? createHash("sha256").update(relative(root, path).replaceAll("\\", "/") + (isProduction ? code : "")).digest("hex").slice(0, 8) : "",
    custom: code => isCustomElement ? [...new Set(Array.from(code.matchAll(/<([a-zA-Z][^\s/>]*)/g), m => m[1]))].filter(t => isCustomElement(t)).join(" ") : "",
  }
}

function untested(root) {
  let version
  try { version = createRequire(join(root, "package.json"))("vue/package.json").version } catch { return "Vue was not found" }
  const v = version.split(/[.-]/).slice(0, 3).map(Number)
  const below = (a, b) => (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) < 0
  if (below(v, TESTED.from) || !below(v, TESTED.before)) return `it was not tested with Vue ${version}`
}

export const version = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version
