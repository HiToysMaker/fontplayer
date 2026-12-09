import { fileURLToPath, URL } from 'node:url'
import { existsSync, readdirSync, unlinkSync } from 'node:fs'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import copyPlugin from 'rollup-plugin-copy'
import { visualizer } from 'rollup-plugin-visualizer'

/**
 * 删除 rollup 静态分析 onnxruntime-web 死代码时多余发出的 wasm 副本：
 *  - jsep (webgpu) 路径 wasm：运行时 (numThreads=1, wasm EP) 不会请求
 *  - 带哈希的 threaded wasm：运行时显式指向无哈希副本（modelLoader.setupOrtEnv 的 wasmPaths）
 * 每份 ~14.5MB。仅保留 copyPlugin 拷入的无哈希 ort-wasm-simd-threaded.wasm / .mjs。
 */
function cleanupOrtDeadAssets() {
  return {
    name: 'cleanup-ort-dead-assets',
    writeBundle() {
      const assetsDir = 'dist/assets'
      if (!existsSync(assetsDir)) return
      const keep = new Set(['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs'])
      for (const f of readdirSync(assetsDir)) {
        if (f.startsWith('ort-wasm-simd-threaded') && !keep.has(f)) {
          unlinkSync(`${assetsDir}/${f}`)
        }
      }
    },
  }
}

// https://vitejs.dev/config/
export default defineConfig({
  // web 子路径部署时通过环境变量传入，如 WEB_BASE=/online-demo/ npm run build。
  // 默认 '/'：Tauri 打包与根路径部署不受影响。
  base: process.env.WEB_BASE || '/',
  plugins: [
    vue({
      // 启用 Vue 的 HMR
      reactivityTransform: false,
    }),
    visualizer({
      open: false,
    }),
    cleanupOrtDeadAssets(),
  ].filter(Boolean),
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url))
    },
  },
  server: {
    port: 5173, // 开发服务器端口
    strictPort: false, // 如果端口被占用，自动尝试下一个端口
    // 启用 HMR（不指定端口，让 Vite 自动处理）
    hmr: {
      overlay: true, // 显示错误覆盖层
    },
    // 监听文件变化
    watch: {
      // 必须用轮询：fsevents 对「同一文件短时间内多次写入」会漏事件，
      // 曾导致 FPUtils 新函数已写入磁盘但模块缓存停在中间态、字形渲染静默使用旧逻辑
      usePolling: true,
      interval: 200, // 轮询间隔（仅在 usePolling 为 true 时有效）
      ignored: ['**/node_modules/**', '**/dist/**', '**/.git/**'], // 忽略的文件
      // 确保监听 Vue 文件变化
      include: ['**/*.vue', '**/*.ts', '**/*.js'],
    },
    // 文件系统权限
    fs: {
      // 允许访问的目录
      allow: ['..'],
      strict: false, // 非严格模式，允许访问项目外的文件
    },
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      plugins: [
        copyPlugin({
          targets: [
            { src: 'lib/**/*', dest: 'dist/lib' },
            { src: 'public/overlap_wasm_bg.wasm', dest: 'dist' },
            { src: 'public/overlap_wasm.js', dest: 'dist' },
            // onnxruntime-web 胶水与 wasm: 运行时按 chunk 相对路径 (dist/assets/) 解析
            { src: 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', dest: 'dist/assets' },
            { src: 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', dest: 'dist/assets' }
          ],
          hook: 'writeBundle',
        }),
      ]
    },
    outDir: 'dist',
    assetsDir: 'assets',
    // 构建前清空 dist：false 会导致已从源码删除的文件（旧数据、旧哈希 chunk）永远残留在产物里，
    // 持续被打进 Tauri 安装包
    emptyOutDir: true,
    terserOptions: {
      compress: {
        drop_console: false
      }
    }
  },
  define: {
    Module: {}
  },
  optimizeDeps: {
    exclude: ['overlap_wasm', 'onnxruntime-web']
  }
})
