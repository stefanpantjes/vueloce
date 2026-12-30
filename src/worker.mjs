// The native compiler, as a server: a question on each line, and the answers in the same order.
import { spawn } from "node:child_process"

export function worker(program, args) {
  const p = spawn(program, args, { stdio: ["pipe", "pipe", "inherit"] })
  const waiting = []
  let parts = [], size = 0, need = 0, gone
  const fail = why => {
    gone = new Error(`the native compiler stopped: ${why}`)
    for (const w of waiting.splice(0)) w.reject(gone)
  }
  p.on("error", e => fail(e.message))
  p.on("close", (code, signal) => fail(signal ?? `exit code ${code}`))
  p.stdin.on("error", () => {})
  p.stdout.on("data", d => {
    parts.push(d)
    size += d.length
    if (size < need) return
    let b = Buffer.concat(parts)
    need = 0
    while (true) {
      const e = b.indexOf(10)
      if (e < 0) break
      const line = b.toString("utf8", 0, e)
      const yes = line.startsWith("yes ")
      const end = yes ? e + 1 + +line.slice(4) : e + 1
      if (b.length < end) { need = end; break }
      waiting.shift().resolve(yes ? b.toString("utf8", e + 1, end) : undefined)
      b = b.subarray(end)
    }
    parts = [b]
    size = b.length
    idle()
  })
  // Only keeps node alive while there is something to wait for
  const all = [p, p.stdin, p.stdout]
  const idle = () => { if (!waiting.length) for (const x of all) x.unref?.() }
  idle()
  return {
    get busy() { return waiting.length },
    ask(question) {
      if (gone) return Promise.reject(gone)
      return new Promise((resolve, reject) => {
        for (const x of all) x.ref?.()
        waiting.push({ resolve, reject })
        p.stdin.write(question + "\n")
      })
    },
    stop: () => p.stdin.end(),
  }
}
