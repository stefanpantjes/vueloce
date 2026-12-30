// Typing mistakes that Vue says nothing about in a build: a prop, event, component or name that does not exist, and is nearly one that does.
import { dirname, join, relative } from "node:path"
import { hash, pack, read } from "./cache.mjs"
import { worker } from "./worker.mjs"

// Attributes and events of the browser itself. They go to the element of a component, also when a prop is nearly called that
const HTML = new Set("accept action align allow alt async autocapitalize autocomplete autofocus autoplay capture checked cite class color cols colspan content contenteditable controls coords data datetime decoding default defer dir disabled download draggable enctype enterkeyhint fill fetchpriority for form headers height hidden high href hreflang id inert inputmode is itemprop itemscope itemtype kind label lang list loading loop low max maxlength media method min minlength multiple muted name nonce novalidate open optimum pattern ping placeholder playsinline popover poster preload readonly rel required reversed role rows rowspan sandbox scope selected shape size sizes slot span spellcheck src srcdoc srcset start step stroke style tabindex target title translate type usemap value viewbox width wrap key ref innerhtml textcontent".split(" "))
const EVENTS = new Set("abort animationend animationstart auxclick beforeinput blur cancel canplay change click close contextmenu copy cut dblclick drag dragend dragenter dragleave dragover dragstart drop ended error focus focusin focusout input invalid keydown keypress keyup load mousedown mouseenter mouseleave mousemove mouseout mouseover mouseup paste pause play pointercancel pointerdown pointerenter pointerleave pointermove pointerout pointerover pointerup progress reset resize scroll scrollend search select submit timeupdate toggle touchcancel touchend touchmove touchstart transitionend volumechange wheel".split(" "))
const camel = s => s.replace(/-(\w)/g, (_, c) => c.toUpperCase())
const pascal = s => { const c = camel(s); return c.charAt(0).toUpperCase() + c.slice(1) }

/** How many letters are to be added, left out, changed or swapped. */
export function distance(a, b) {
  let before = [], row = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1)
    }
    before = row
    row = next
  }
  return row[b.length]
}

// Two letters off only in a long name, and none in a short one: `side` and `size` are two words
function near(name, all) {
  if (name.length < 5) return undefined
  const most = name.length > 7 ? 2 : 1
  let best, least = most + 1
  for (const x of all) {
    if (x.length < 4 || Math.abs(x.length - name.length) > most) continue
    const d = distance(name, x)
    if (d < least) [best, least] = [x, d]
  }
  return best
}

export function mistakes(program, cache) {
  const kept = cache && pack(join(cache.dir, "facts.json"))
  const files = new Map()
  let said = new Set(), w

  const asked = new Map()
  function facts(code) {
    const key = hash(cache?.base ?? "", code)
    if (!asked.has(key)) asked.set(key, ask(key, code))
    return asked.get(key)
  }
  async function ask(key, code) {
    const old = kept?.get(key)
    if (old) return old
    w ??= worker(program, ["facts"])
    const f = JSON.parse(await w.ask(JSON.stringify(["", "", code, ""])))
    kept?.set(key, f)
    return f
  }

  async function look(ctx, id, f, names) {
    const found = [], at = line => `${relative(cache?.root ?? process.cwd(), id)}:${line}`
    const from = new Map(f.imports), used = new Set(f.tags.map(t => pascal(t.tag)))
    const free = [...from.keys()].filter(n => /^[A-Z]/.test(n) && !used.has(n))
    for (const { tag, line, given } of f.tags) {
      const name = pascal(tag), spec = from.get(name) ?? from.get(camel(tag))
      if (!spec) {
        const like = /[A-Z-]/.test(tag) && near(name, free)
        if (like) found.push(`${at(line)} there is no component <${tag}>, did you mean <${like}>?`)
        continue
      }
      // Most have only what is right anyway: then the other component need not be found
      const odd = given.filter(g => !/^(data|aria)-/.test(g.name) && !(g.kind === "event" ? EVENTS : HTML).has(g.name.toLowerCase()))
      if (!odd.length) continue
      const file = /^\.\.?\/.*\.vue$/.test(spec) ? join(dirname(id), spec) : (await ctx.resolve(spec, id))?.id
      const code = file?.endsWith(".vue") && (files.get(file) ?? read(file))
      if (!code) continue
      const to = await facts(code)
      if (to.open) continue
      const has = { prop: to.props.map(camel), event: to.emits.map(camel) }
      const here = new Set(given.map(g => g.kind + camel(g.name)))
      for (const g of odd) {
        const n = camel(g.name)
        if (has[g.kind].includes(n) || (g.kind === "event" && has.prop.includes("on" + pascal(n))) || (g.kind === "prop" && /^on[A-Z]/.test(n))) continue
        const like = near(n, has[g.kind].filter(x => !here.has(g.kind + x)))
        if (like) found.push(`${at(g.line)} <${tag}> has no ${g.kind} \`${g.name}\`, did you mean \`${g.name.includes("-") ? like.replace(/[A-Z]/g, c => "-" + c.toLowerCase()) : like}\`?`)
      }
    }
    for (const [n, line] of names ? names(f) : []) {
      const like = near(n, f.names)
      if (like) found.push(`${at(line)} there is no \`${n}\` in this component, did you mean \`${like}\`?`)
    }
    return found
  }

  const mine = id => !id.includes("/node_modules/")
  // It only helps: when it goes wrong itself, the build goes on
  const safe = async (ctx, f) => { try { for (const m of await f()) if (!said.has(m)) { said.add(m); ctx.warn(m) } } catch (e) { ctx.warn(`vueloce could not look for mistakes: ${e.message}`) } }
  return {
    // Asked at once, so that it is done beside the rest of the build
    add(id, code) { files.set(id, code); if (mine(id)) facts(code).catch(() => {}) },
    async all(ctx) {
      // A build that watches only gives what changed, and a component can be gone
      for (const id of files.keys()) if (ctx.getModuleInfo && !ctx.getModuleInfo(id)) files.delete(id)
      said = new Set()
      await safe(ctx, async () => {
        const all = await Promise.all([...files].filter(([id]) => mine(id)).map(async ([id, code]) => [id, await facts(code)]))
        // What more than one component asks for without having it, comes from the app itself: app.config.globalProperties
        const asks = new Map(), lost = f => f.asked.filter(([n]) => !/^[$_]/.test(n) && !f.names.includes(n) && !f.imports.some(i => i[0] === n))
        for (const [, f] of all) for (const n of new Set(lost(f).map(x => x[0]))) asks.set(n, (asks.get(n) ?? 0) + 1)
        const names = f => f.unsure ? [] : lost(f).filter(([n]) => asks.get(n) === 1)
        return (await Promise.all(all.map(([id, f]) => look(ctx, id, f, names)))).flat()
      })
    },
    one: (ctx, id, code) => { said = new Set(); return mine(id) ? safe(ctx, async () => look(ctx, id, await facts(code))) : undefined },
    stop: () => { w?.stop(); w = undefined; asked.clear() },
  }
}
