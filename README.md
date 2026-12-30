# Vueloce

Faster Vite builds for Vue 3 apps, with the **Options API** and with **`<script setup>`**. A small native compiler turns your components into JavaScript, and Tailwind CSS that did not change is kept between builds.

It works inside Vite, in front of `@vitejs/plugin-vue`. What it does not support goes to Vue's own compiler, file by file.

> **Experimental.** Compare your app before you use this in production.

## Use
Not on npm yet. From GitHub:
```
npm install -D github:stefanpantjes/vueloce
```
```js
// vite.config.js
import vue from "@vitejs/plugin-vue"
import vueloce from "vite-plugin-vueloce"

export default {
  plugins: [vueloce(vue())],
}
```
The settings of the Vue plugin stay where they are: `vueloce(vue({ ... }))`.

With Tailwind 4 through PostCSS (`@tailwindcss/postcss`), also:
```js
import tailwindcss from "@tailwindcss/postcss"
import vueloce, { cssCache } from "vite-plugin-vueloce"

css: { postcss: { plugins: cssCache(() => [tailwindcss()]) } }
```
Through the Vite plugin of Tailwind (`@tailwindcss/vite`) it is:
```js
plugins: [vueloce(vue()), cssCache(tailwindcss())]
```
Are your PostCSS plugins in a file of their own? Then name it, so that a change in it counts: `cssCache(() => plugins(), { cache: { files: ["my-postcss.js"] } })`.

`VUELOCE=0 npm run build` builds without it.

**A faster first build:** Tailwind looks for class names in all files of the project that Git does not ignore, so also in finished files in `public`. When that is most of what it reads, Vueloce says so. A line in your CSS leaves them out: `@source not "../../public";`. Look first whether any class is only named there.

## Mistakes it finds
Vue's build says nothing about a prop that does not exist. Vueloce does, when it is nearly one that does:
```
Page.vue:12 <Card> has no prop `titel`, did you mean `title`?
Page.vue:14 <Card> has no event `selectd`, did you mean `selected`?
Page.vue:15 there is no component <Pannel>, did you mean <Panel>?
Page.vue:20 there is no `amuont` in this component, did you mean `amount`?
```
Also for `<script setup>` and types written out in `defineProps<{ ... }>()`. The dev server says it too, except the last kind. It is silent when it cannot be sure, such as with mixins, `$attrs`, or a component that passes everything on to another. A warning never stops the build, and `check: false` turns it off.

## What it gains
One app with 862 components, 779 of them compiled by Vueloce, on an Apple M6 with Vite 8.3.8. Median of seven rounds, in turn:

| | Vue plugin | Vueloce |
|---|---|---|
| Build after an earlier one, as Vite reports it | 2.32 s | 0.95 s |
| `npm run build` from start to end | 2.60 s | 1.21 s |
| Dev server: CSS, `app.js` and what it needs, without the browser | 2.69 s | 1.08 s |

- Measured just before this became a package of its own.
- These builds were also without the sizes after gzip (`build.reportCompressedSize: false`).
- A first build has nothing to reuse yet: there only the compiler makes a difference. Nothing is kept in CI, unless you set `cache`.
- One with 112 components, 105 of them with `<script setup>`, and 109 compiled by Vueloce (105 of them are in the build): 0.90 s without Vueloce, 0.88 s for a first build and 0.54 s for later ones. Median of eleven, the whole of `npm run build`.

## What it supports
| | |
|---|---|
| Systems | macOS 13 and later (Apple silicon and Intel) and Linux (x64 and arm64) |
| Vue | 3.5.40 and later 3.5 versions |
| Vite | 5 to 8, with `@vitejs/plugin-vue` 5 or 6 |
| Node | 22 and later |

On anything else, the Vue plugin does all the work.

**These components go to Vue's own compiler:** those with TypeScript, `<style module>`, `<style src>` or `v-bind()` in a style, `v-once`, `v-memo` or `v-pre`, with files from the project in `src`, with changing names such as `:[name]`, or with a loop or `try` in an event. With `<script setup>` also: all of them in the dev server, and those with `defineModel`, `defineOptions`, `defineSlots`, props that are taken apart (`const { a } = defineProps()`), several declarations in one (`let a, b`), a second `<script>`, or `await` outside a function. All of them do too when the Vue plugin has settings that Vueloce does not know, such as `delimiters`; it then says so. Server rendering is always done by Vue.

## What is different
- Pages update nearly as fast as with Vue's compiler: a change in a list of 300 rows took 0.18 to 0.19 ms instead of 0.18, without a browser (jsdom). What Vue has to look at is marked in the same way, but attributes that never change are not kept apart.
- Source maps are by line for the script, and point to `<template>` for the rest.
- Comments in templates are always left out, also in development.

## Options
`vueloce(vue(), options)`

| | |
|---|---|
| `cache` | `false` keeps nothing. `{ dir, files }`: where results are kept (`node_modules/.cache/vueloce`), and more files that decide how things are made. Lock files and the configs of Vite, PostCSS and Tailwind always count |
| `root` | The folder of the project. By default where Vite was started |
| `check` | `false` says nothing about mistakes |
| `count` | An object that gets how many components were compiled: `{ native, vue }` |

## Does it make the same as Vue?
```
node scripts/compare.mjs <your project> <folder with components> [--preserve] [--custom=my-element]
```
runs the render functions of both compilers with the same made-up data, and compares all they give: elements, props, slots, what each event does, and whether Vue is told about all that can change. The script of a `<script setup>` has to be the same code. `--preserve` is for whitespace `"preserve"`. Please report what differs.

## Work on it
`npm test` runs the tests. One of them makes 1,500 random components, and 1,500 more with `<script setup>`, changes what they show, and compares the page with that of Vue's compiler after each change; `COUNT=5000 FROM=9000 node --test test/random.test.mjs` tries others. The compiler is [compiler/vueloce.mite](compiler/vueloce.mite), written in Mite, a language that is not public yet. The programs in `bin` are made from it with `scripts/build.sh`, on a Mac with Docker.

## License
[MIT](LICENSE). The compiler follows the rules, and has the lists of tags, of [Vue](https://github.com/vuejs/core), which is MIT too: Copyright (c) 2018-present, Yuxi (Evan) You.
