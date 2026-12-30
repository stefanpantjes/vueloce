# Vueloce

Faster Vite builds for Vue 3 apps that use the **Options API**. A small native compiler turns the templates of your components into render functions, and Tailwind CSS that did not change is kept between builds.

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
Are your PostCSS plugins in a file of their own? Then name it, so that a change in it counts: `cssCache(() => plugins(), { cache: { files: ["my-postcss.js"] } })`.

`VUELOCE=0 npm run build` builds without it.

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
- An app with mostly `<script setup>` gains next to nothing from the compiler, but it does from the CSS. One with 112 components, 105 of them with `<script setup>`: 1.10 s without Vueloce, 1.12 s for the first build and 0.65 s for later ones.

## What it supports
| | |
|---|---|
| Systems | macOS 13 and later (Apple silicon and Intel) and Linux (x64 and arm64) |
| Vue | 3.5.40 and later 3.5 versions |
| Vite | 5 to 8, with `@vitejs/plugin-vue` 5 or 6 |
| Node | 22 and later |

On anything else, the Vue plugin does all the work.

**These components go to Vue's own compiler:** those with `<script setup>`, TypeScript, `<style>`, `v-once`, `v-memo` or `v-pre`, with files from the project in `src`, with changing names such as `:[name]`, or with a loop or `try` in an event. All of them do too when the Vue plugin has settings that Vueloce does not know, such as `delimiters`; it then says so. Server rendering is always done by Vue.

## What is different
- **Pages update a little slower.** Vue's compiler also marks what cannot change, and Vueloce does not. With 300 rows an update took 1.5 ms instead of 1.3. For the dev server only: `command === "serve" ? vueloce(vue()) : vue()`.
- Source maps are by line for the script, and point to `<template>` for the rest.
- Comments in templates are always left out, also in development.

## Options
`vueloce(vue(), options)`

| | |
|---|---|
| `cache` | `false` keeps nothing. `{ dir, files }`: where results are kept (`node_modules/.cache/vueloce`), and more files that decide how things are made. Lock files and the configs of Vite, PostCSS and Tailwind always count |
| `root` | The folder of the project. By default where Vite was started |
| `count` | An object that gets how many components were compiled: `{ native, vue }` |

## Does it make the same as Vue?
```
node scripts/compare.mjs <your project> <folder with components> [--preserve] [--custom=my-element]
```
runs the render functions of both compilers with the same made-up data, and compares all they give: elements, props, slots, and what each event does. `--preserve` is for whitespace `"preserve"`. Please report what differs.

## Work on it
`npm test` runs the tests. The compiler is [compiler/vueloce.mite](compiler/vueloce.mite), written in Mite, a language that is not public yet. The programs in `bin` are made from it with `scripts/build.sh`, on a Mac with Docker.

## License
[MIT](LICENSE). The compiler follows the rules, and has the lists of tags, of [Vue](https://github.com/vuejs/core), which is MIT too: Copyright (c) 2018-present, Yuxi (Evan) You.
