// What is added to the code of a component: a source map, and what hot reload needs.
import { createHash } from "node:crypto"

// The script stands on the same lines as in the file. What comes behind it is made from the template
export function lineMap(js, id, source) {
  const lines = s => s.split("\n").length - 1
  const start = js.match(/^\n*/)[0].length, at_ = js.lastIndexOf("\nreturn (_ctx, _cache) => {"), end = lines(js.slice(0, at_ < 0 ? js.lastIndexOf("\nimport { ") : at_))
  const at = source.search(/^<template>/m), template = at < 0 ? 0 : lines(source.slice(0, at))
  const out = []
  let before = 0
  for (let i = 0, n = lines(js); i <= n; i++) {
    if (i < start) { out.push(""); continue }
    const line = i <= end ? i : template
    out.push("AA" + vlq(line - before) + "A")
    before = line
  }
  return { version: 3, sources: [id], sourcesContent: [source], names: [], mappings: out.join(";") }
}

function vlq(n) {
  let v = n < 0 ? (-n << 1) | 1 : n << 1, out = ""
  do { const d = v & 31; v >>>= 5; out += "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"[v ? d | 32 : d] } while (v)
  return out
}

// When only the template changed, the component keeps its state. Otherwise it is made anew
export function hot(js, id) {
  const key = JSON.stringify(createHash("sha256").update(id).digest("hex").slice(0, 8))
  const at = js.lastIndexOf("export default ")
  const script = JSON.stringify(createHash("sha256").update(js.slice(0, js.lastIndexOf("\nimport { ")).trim() + js.includes("t.__scopeId = i")).digest("hex").slice(0, 16))
  return js.slice(0, at) + "const _sfc_done = " + js.slice(at + 15) + `
_sfc_main.__hmrId = ${key}
_sfc_main.__file = ${JSON.stringify(id)}
typeof __VUE_HMR_RUNTIME__ !== "undefined" && __VUE_HMR_RUNTIME__.createRecord(${key}, _sfc_done)
export const _sfc_script = ${script}
import.meta.hot?.accept(m => {
  if (!m) return
  if (m._sfc_script === ${script}) __VUE_HMR_RUNTIME__.rerender(${key}, (m.default.__vccOpts || m.default).render)
  else __VUE_HMR_RUNTIME__.reload(${key}, m.default)
})
export default _sfc_done
`
}
