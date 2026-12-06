/**
 * web 部署预压缩脚本：
 *   1. 把 dist/ 复制到 dist-web/（独立部署目录，不动 dist/，不影响 Tauri 打包产物）
 *   2. 对可压缩文本资源生成 .gz 与 .br 双份预压缩文件（服务器直接静态吐压缩文件，
 *      低带宽下传输体积可减小 60%-80%）
 *   3. 输出体积清单与部署提示
 *
 * 用法：node scripts/prepare-web-deploy.mjs
 * 服务器配置见 docs/web-deploy.md（nginx gzip_static / brotli_static + 缓存头）
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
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

// 2. 在 dist-web 内为每个可压缩文件生成 .gz / .br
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

// 3. 体积清单
rows.sort((a, b) => b.raw - a.raw)
const kb = (n) => (n / 1024).toFixed(0).padStart(7) + 'KB'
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
