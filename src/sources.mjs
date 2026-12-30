// On a thread of its own: where Tailwind looks for class names, for this CSS. Its plugin does not tell.
import { dirname } from "node:path"
import { parentPort, workerData } from "node:worker_threads"

const { tailwind, input, from, root } = workerData
const { compile, Features } = await import(tailwind)
const deps = new Set()
const t = await compile(input, { base: dirname(from), onDependency: f => deps.add(f) })
const start = t.root === "none" ? [] : t.root === null ? [{ base: root, pattern: "**/*", negated: false }] : [{ ...t.root, negated: false }]
parentPort.postMessage({ sources: t.features & Features.Utilities ? [...start, ...t.sources] : null, deps: [...deps] })
