import paper from 'paper'

// paper.js 全局初始化（布尔运算、轮廓膨胀、效果滤镜等共用一个全局画布）。
// 放在编辑器依赖图内（本模块仅被编辑功能引用），模块求值时完成 setup，
// 保证从 web 欢迎页首屏 chunk 中剔除 paper.js（约 150KB gzip）。
const canvas = document.createElement('canvas')
paper.setup(canvas)

export { paper }
