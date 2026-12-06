/**
 * 工程创建的进程级互斥锁（零依赖，欢迎页可静态引入）：
 * 3G 等慢网络下点击「新建工程」后代码 chunk 下载需要数秒，用户重复点击会导致
 * 并行创建多个工程，违反「同时仅允许一个工程」的限制。
 * createProject 内部持锁互斥；欢迎页入口同步检查，锁被占用时直接忽略点击。
 */
let creating = false

export function isProjectCreating(): boolean {
  return creating
}

/** 尝试获取创建锁；已占用返回 false */
export function acquireProjectCreation(): boolean {
  if (creating) return false
  creating = true
  return true
}

export function releaseProjectCreation(): void {
  creating = false
}
