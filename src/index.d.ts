import type { Plugin } from "vite"
import type { AcceptedPlugin } from "postcss"

export interface CacheOptions {
  /** Where results are kept. Default: node_modules/.cache/vueloce */
  dir?: string
  /** More files that decide how components or CSS are made, such as one with PostCSS plugins. Lock files and the configs of Vite, PostCSS and Tailwind always count. */
  files?: string[]
}

export interface Options {
  /** False to keep nothing between builds. By default nothing is kept in CI. */
  cache?: boolean | CacheOptions
  /** Default: process.cwd() */
  root?: string
  /** Gets how many components each compiler has done. */
  count?: { native?: number; vue?: number }
}

/** The Vue plugin with a native compiler in front of it: `plugins: [vueloce(vue())]` */
export default function vueloce(vue: Plugin, options?: Options): Plugin

/** PostCSS plugins with Tailwind 4 that only run for CSS that changed: `css: { postcss: { plugins: cssCache(() => [tailwindcss()]) } }` */
export function cssCache(plugins: () => AcceptedPlugin[], options?: Pick<Options, "cache" | "root"> & { count?: { kept?: number; made?: number } }): AcceptedPlugin[]

export const TESTED: { from: number[]; before: number[] }
export const version: string
