/**
 * web 部署预压缩脚本：
 *   1. 把 dist/ 复制到 dist-web/（独立部署目录，不动 dist/，不影响 Tauri 打包产物）
 *   2. 裁剪 web demo 不需要的内容：
 *      - AI 模型与 onnxruntime 推理引擎（web 端已隐藏 AI 功能入口）
 *      - 私有模板 templates/private（仅 Tauri 桌面端使用）
 *      - 历史残留（glyphs/ 旧数据、旧构建的哈希 chunk、调试页等）
 *      大幅减小上传体积
 *   3. 对可压缩文本资源生成 .gz 与 .br 双份预压缩文件（服务器直接静态吐压缩文件，
 *      低带宽下传输体积可减小 60%-80%）
 *   4. 输出体积清单与部署提示
 *
 * 用法：node scripts/prepare-web-deploy.mjs
 * 服务器配置见 docs/web-deploy.md（nginx gzip_static / brotli_static + 缓存头）
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, extname } from 'node:path'
import { gzipSync, brotliCompressSync, constants as zlibConstants } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const root = join(fileURLToPath(import.meta.url), '..', '..')
const distDir = join(root, 'dist')
const outDir = join(root, 'dist-web')

if (!existsSync(distDir)) {
  console.error('dist/ 不存在，请先运行构建（npm run build）')
  process.exit(1)
}

// 可预压缩的文本类型（二进制/已压缩格式跳过）
const COMPRESSIBLE = new Set([
  '.html', '.css', '.js', '.mjs', '.json', '.svg', '.map', '.wasm', '.txt', '.xml', '.ico',
])

// 1. 全量复制 dist -> dist-web（先整体清空，防止旧构建残留的 .gz/.br/.map 混入新产物）
if (existsSync(outDir)) rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })
cpSync(distDir, outDir, { recursive: true, force: true })

// ────────────────────────────────────────────────────────────────
// 2. 裁剪：web demo 不需要的内容（只作用于 dist-web/，dist/ 与 Tauri 打包不受影响）
// ────────────────────────────────────────────────────────────────
let prunedTotal = 0

function dirSize(p) {
  let total = 0
  const stack = [p]
  while (stack.length) {
    const cur = stack.pop()
    for (const name of readdirSync(cur)) {
      const full = join(cur, name)
      const st = statSync(full)
      if (st.isDirectory()) stack.push(full)
      else total += st.size
    }
  }
  return total
}

function prune(p) {
  if (!existsSync(p)) return 0
  const st = statSync(p)
  const size = st.isDirectory() ? dirSize(p) : st.size
  rmSync(p, { recursive: true, force: true })
  return size
}

// 目录/文件相对路径：整体删除
const PRUNE_PATHS = [
  'models',                // AI 推理模型（onnx），web demo 不提供 AI 功能
  'templates/private',     // 私有模板，仅 Tauri 桌面端使用
  'glyphs',                // 历史残留数据：当前代码已无任何引用（emptyOutDir:false 遗留）
  'test-overlap-fix.html', // 本地调试页
  'test-wasm.html',        // 本地调试页
  'vite.svg',              // vite 占位图标
]

for (const rel of PRUNE_PATHS) prunedTotal += prune(join(outDir, rel))

// assets/ 下 AI 推理引擎（onnxruntime wasm 二进制与胶水，含历史带哈希变体）
for (const name of readdirSync(join(outDir, 'assets'))) {
  if (name.startsWith('ort-wasm-simd-threaded')) {
    prunedTotal += prune(join(outDir, 'assets', name))
  }
}

// 清除 assets/ 中未被任何文件引用的历史构建产物：
// emptyOutDir:false 导致多次构建的旧哈希 chunk 一直堆积在 dist/assets 里
// 注意：引用收集必须跳过 .map —— map 内部 "file" 字段会自引用自己的 chunk，
// 导致旧 chunk 与旧 map 互相引用、双双误判为存活
const REF_TEXT_EXT = new Set(['.html', '.css', '.js', '.mjs'])
const ASSET_NAME_RE = /[A-Za-z0-9_.-]+\.(?:js|mjs|css|wasm|svg|png|jpe?g|webp|gif|ico|woff2?|ttf|otf|json|map|txt|xml)/g

const referenced = new Set()
function collectRefs(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) { collectRefs(p); continue }
    if (!REF_TEXT_EXT.has(extname(name).toLowerCase())) continue
    if (st.size > 8 * 1024 * 1024) continue
    const text = readFileSync(p, 'utf8')
    let m
    while ((m = ASSET_NAME_RE.exec(text)) !== null) referenced.add(m[0])
  }
}
collectRefs(outDir)

const assetsDir = join(outDir, 'assets')
for (const name of readdirSync(assetsDir)) {
  // .map 仅调试用，生产环境不发布；其余删除未被引用的文件
  const isMap = name.toLowerCase().endsWith('.map')
  if (isMap || !referenced.has(name)) prunedTotal += prune(join(assetsDir, name))
}

// 3. 在 dist-web 内为每个可压缩文件生成 .gz / .br
let totalRaw = 0
let totalGz = 0
let totalBr = 0
const rows = []

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) {
      walk(p)
      continue
    }
    const ext = '.' + name.split('.').pop().toLowerCase()
    if (!COMPRESSIBLE.has(ext) || st.size < 1024) continue
    const buf = readFileSync(p)
    // 压缩等级取平衡值：gzip 6 / brotli 5，压缩率接近最高档但速度快一个数量级
    // （br 11 在百 MB 级产物上需要十几分钟，收益仅多 2%-4%）
    const gz = gzipSync(buf, { level: 6 })
    const br = brotliCompressSync(buf, {
      params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 },
    })
    writeFileSync(p + '.gz', gz)
    writeFileSync(p + '.br', br)
    totalRaw += st.size
    totalGz += gz.length
    totalBr += br.length
    rows.push({ rel: relative(outDir, p), raw: st.size, gz: gz.length, br: br.length })
  }
}
walk(outDir)

// 4. 体积清单
rows.sort((a, b) => b.raw - a.raw)
const kb = (n) => (n / 1024).toFixed(0).padStart(7) + 'KB'
const mb = (n) => (n / 1024 / 1024).toFixed(1) + 'MB'
console.log(`\n已裁剪无用内容: ${mb(prunedTotal)}（AI 模型/推理引擎、私有模板、历史残留）`)
console.log('\n===== dist-web 体积清单（Top 12） =====')
for (const r of rows.slice(0, 12)) {
  console.log(`${kb(r.raw)}  gz:${kb(r.gz)}  br:${kb(r.br)}  ${r.rel}`)
}
console.log(
  `\n文本资源合计: ${kb(totalRaw).trim()} -> gzip ${kb(totalGz).trim()} ` +
  `(省 ${(100 - (totalGz / totalRaw) * 100).toFixed(0)}%) -> brotli ${kb(totalBr).trim()} ` +
  `(省 ${(100 - (totalBr / totalRaw) * 100).toFixed(0)}%)`,
)
console.log('\n部署：把 dist-web/ 整个目录上传到服务器根目录，')
console.log('并在服务器开启静态预压缩（nginx 配置示例见 docs/web-deploy.md）。')
console.log('Tauri 打包不受影响（使用 dist/，本脚本不修改它）。')
