// On a thread of its own, so that the build does not wait: where Tailwind looks for class names, and which there are.
import { createRequire } from "node:module"
import { dirname } from "node:path"
import { parentPort, workerData } from "node:worker_threads"

const { tailwind, oxide, root } = workerData

/** The places for this CSS, as Tailwind's own plugins work them out. */
async function where(input, base) {
  const { compile, Features } = await import(tailwind)
  const deps = new Set()
  const t = await compile(input, { base, onDependency: f => deps.add(f) })
  const start = t.root === "none" ? [] : t.root === null ? [{ base: root, pattern: "**/*", negated: false }] : [{ ...t.root, negated: false }]
  return { sources: t.features & Features.Utilities ? [...start, ...t.sources] : null, deps: [...deps] }
}

parentPort.on("message", async ({ n, input, from }) => parentPort.postMessage({ n, r: await where(input, dirname(from)).catch(() => undefined) }))

if (workerData.sources) {
  const s = new (createRequire(import.meta.url)(oxide).Scanner)({ sources: workerData.sources }), names = s.scan().sort()
  parentPort.postMessage({ n: 0, r: [{ sources: workerData.sources, names, files: [...s.files].sort().join("\n") }] })
}
