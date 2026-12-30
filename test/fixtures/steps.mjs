// What is done in the app, the same for a build by Vue's compiler and one by ours. Gives the HTML after each step
export async function steps({ createApp, nextTick, App, Setup }, document, window) {
  const box = document.createElement("div")
  document.body.append(box)
  const app = createApp(App), problems = []
  app.config.warnHandler = m => problems.push(m)
  app.config.errorHandler = e => problems.push(String(e))
  const v = app.mount(box)
  const second = document.createElement("div")
  createApp(Setup).mount(second)
  const $ = s => box.querySelector(s), $$ = s => [...box.querySelectorAll(s)]
  const type = (e, x) => { e.value = x; e.dispatchEvent(new window.Event("input", { bubbles: true })) }
  const key = o => $("textarea").dispatchEvent(new window.KeyboardEvent("keydown", { key: "Enter", ...o }))
  const click = s => () => $(s).click()
  const out = []
  let before = []
  for (const [name, f] of [
    ["start", () => {}],
    ["two", click("#plus")], ["three", click("#plus")], ["four", click("#plus")],
    ["sort", click("#sort")],
    ["type in a row", () => type($("#row-2"), "  zucchini ")],
    ["sort again", click("#sort")],
    ["remove one", click("#drop")],
    ["close a card", click(".toggle")], ["close another", () => $$(".toggle")[1].click()], ["open it", click(".toggle")],
    ["v-model of a component", () => type($("article .model"), "note")],
    [".self", click("article")],
    [".self on a child, does nothing", click("article header")],
    ["radio", () => $$("[type=radio]")[0].click()],
    ["checkbox", click("#check")],
    ["textarea and v-html", () => type($("textarea"), "<b>yo</b>")],
    ["enter", () => key({})], ["ctrl enter", () => key({ ctrlKey: true })],
    ["v-on with an object", () => $(".app").dispatchEvent(new window.MouseEvent("mouseenter"))],
    ["attributes", () => { v.attributes = { id: "now", class: "other" }; v.color = "green" }],
    ["back to none", () => { v.n = 0 }],
    ["other rows", () => { v.rows = [{ id: 9, t: "a" }, { id: 3, t: "b", note: "q" }]; v.totals = { b: 5, c: 1 } }],
    ["empty", () => { v.rows = []; v.totals = {} }],
  ]) {
    f()
    await nextTick()
    await nextTick()
    const now = $$("li,article")
    out.push({
      name,
      html: box.innerHTML + $$("input,select,textarea").map(e => `|${e.value}${e.checked ?? ""}`).join(""),
      // Not only the same HTML: also the same elements are kept
      kept: now.map(e => before.indexOf(e)).join(),
    })
    before = now
  }
  return { out, problems, setup: second.innerHTML }
}
