/** 构建时把样式表当文本内联（见 scripts/build.mjs）。 */
declare module '*.css' {
  const css: string
  export default css
}
