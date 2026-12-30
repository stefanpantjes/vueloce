// The Vue plugin of Vite with a native compiler in front of it. What that does not support goes to the Vue plugin as before.
import { existsSync, readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { availableParallelism } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { cachedHook, lazyCompiler, settings, settled } from "./cache.mjs"
import { hot, lineMap } from "./output.mjs"
import { worker } from "./worker.mjs"

export { cssCache } from "./cache.mjs"

/** The versions of Vue of which the output was compared with that of Vue's own compiler. */
export const TESTED = { from: [3, 5, 40], before: [3, 6, 0] }

// Always left to Vue, so there is no need to ask
const NEVER = /<script\b[^>]*\bsetup\b|<style\b/

const program = fileURLToPath(new URL(`../bin/vueloce-${process.platform}-${process.arch}`, import.meta.url))

export default function vueloce(vue, options = {}) {
  if (vue?.name !== "vite:vue") throw new Error("vueloce: give it the Vue plugin, as in vueloce(vue())")
  if (process.env.VUELOCE === "0") return vue
  const root = options.root ?? process.cwd()
  const count = options.count ?? {}
  const state = { on: true, maps: true }
  count.native = count.vue = 0
  let workers, dev = false, ask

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
    if (id.endsWith(".vue") && state.on && !rest[0]?.ssr && !NEVER.test(code) && !ask.leaves(code)) {
      workers ??= Array.from({ length: Math.min(4, availableParallelism()) }, () => worker(program, ask.keep ? ["preserve"] : []))
      const js = await workers.reduce((a, b) => b.busy < a.busy ? b : a).ask(JSON.stringify([id, ask.custom(code), code])).catch(e => {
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

  const { configResolved, closeBundle } = vue
  vue.configResolved = function (c) {
    configResolved?.call(this, c)
    dev = c.command === "serve" && !c.isProduction
    state.maps = c.command === "serve" || !!c.build.sourcemap
    ask = questions(vue.api?.options ?? {})
    const why = !existsSync(program) ? `there is no program for ${process.platform}-${process.arch}` : ask.why ?? untested(root)
    state.on = !why
    if (why) c.logger.info(`vueloce: ${why}, so the Vue plugin compiles all components`)
  }
  vue.closeBundle = async function (...a) {
    workers?.forEach(w => w.stop())
    workers = undefined
    // Vite can stop the process right behind this
    await settled()
    return closeBundle?.apply(this, a)
  }
  return vue
}

/** What the settings of the Vue plugin mean for the native compiler. */
function questions({ template = {}, features = {}, customElement, include, exclude }) {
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
    leaves: code => absolute && (/[\s"'](src|poster|srcset)\s*=\s*["']?\s*\//.test(code) || (/<(image|use)\b/.test(code) && /[\s"'](xlink:)?href\s*=\s*["']?\s*\//.test(code))),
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
