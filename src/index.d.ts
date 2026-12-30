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
  /** False to say nothing about props, events, components and names that look like a typing mistake. */
  check?: boolean
  /** Gets how many components each compiler has done. */
  count?: { native?: number; vue?: number }
}

/** The Vue plugin with a native compiler in front of it: `plugins: [vueloce(vue())]` */
export default function vueloce(vue: Plugin, options?: Options): Plugin

type CssOptions = Pick<Options, "cache" | "root"> & { count?: { kept?: number; made?: number } }

/**
 * CSS of Tailwind 4 that is only made again when it changed. With PostCSS:
 * `css: { postcss: { plugins: cssCache(() => [tailwindcss()]) } }`, and with @tailwindcss/vite: `plugins: [cssCache(tailwindcss())]`
 */
export function cssCache(plugins: () => AcceptedPlugin[], options?: CssOptions): AcceptedPlugin[]
export function cssCache(plugin: Plugin[], options?: CssOptions): Plugin[]

export const TESTED: { from: number[]; before: number[] }
export const version: string
