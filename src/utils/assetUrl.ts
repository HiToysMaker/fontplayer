/**
 * 静态资源地址：web 子路径部署（如 https://site.com/online-demo/）时自动带上
 * vite base 前缀。桌面端（Tauri）base 为 '/'，行为与直接写绝对路径完全一致。
 * 所有运行时 fetch 的静态资源（数据/模板/模型等）都应使用本函数。
 */
export function assetUrl(path: string): string {
  const base = import.meta.env.BASE_URL || '/'
  return base.replace(/\/$/, '') + path
}
