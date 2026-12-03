/**
 * Node 环境最小 canvas/document 桩: paper.js 与渲染相关模块初始化时需要。
 * 仅在无真实 DOM 的脚本环境使用; 所有绘制调用均为 no-op。
 */
export function installNodeCanvasStub(): void {
  if (typeof (globalThis as any).HTMLCanvasElement !== 'undefined') return

  const noop = () => undefined
  const ctxStub = () => ({
    canvas: { width: 0, height: 0 },
    clearRect: noop, fillRect: noop, strokeRect: noop, fillText: noop, strokeText: noop,
    measureText: () => ({ width: 0 }),
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    bezierCurveTo: noop, quadraticCurveTo: noop, arc: noop, arcTo: noop,
    ellipse: noop, rect: noop, fill: noop, stroke: noop, clip: noop,
    save: noop, restore: noop, translate: noop, rotate: noop, scale: noop,
    transform: noop, setTransform: noop, drawImage: noop,
    createImageData: (w = 1, h = 1) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    getImageData: (x = 0, y = 0, w = 1, h = 1) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h }),
    putImageData: noop, createLinearGradient: noop, createRadialGradient: noop,
    createPattern: noop, setLineDash: noop, getLineDash: () => [],
    set fillStyle(_v: unknown) {}, get fillStyle() { return '#000' },
    set strokeStyle(_v: unknown) {}, get strokeStyle() { return '#000' },
    set lineWidth(_v: unknown) {}, get lineWidth() { return 1 },
    set font(_v: unknown) {}, get font() { return '' },
    set globalAlpha(_v: unknown) {}, get globalAlpha() { return 1 },
    set textAlign(_v: unknown) {}, get textAlign() { return 'left' },
    set textBaseline(_v: unknown) {}, get textBaseline() { return 'alphabetic' },
    isPointInPath: () => false, isPointInStroke: () => false,
  })

  class FakeCanvas {
    width = 300
    height = 150
    style = {}
    getContext(type: string) {
      if (type === '2d') return ctxStub()
      return null
    }
    toDataURL() { return 'data:image/png;base64,' }
    getBoundingClientRect() { return { x: 0, y: 0, width: 300, height: 150, top: 0, left: 0, right: 300, bottom: 150 } }
    addEventListener() {}
    removeEventListener() {}
    getContextAttributes() { return { alpha: true } }
  }

  const fakeElement = (tag: string) => ({
    tagName: (tag || 'div').toUpperCase(),
    style: {},
    children: [],
    parentNode: null,
    classList: { add: noop, remove: noop, contains: () => false, toggle: noop },
    addEventListener: noop,
    removeEventListener: noop,
    dispatchEvent: () => true,
    appendChild: noop,
    removeChild: noop,
    insertBefore: noop,
    setAttribute: noop,
    getAttribute: () => null,
    removeAttribute: noop,
    getBoundingClientRect: () => ({ x: 0, y: 0, width: 300, height: 150, top: 0, left: 0, right: 300, bottom: 150 }),
  })

  ;(globalThis as any).HTMLCanvasElement = FakeCanvas
  ;(globalThis as any).document = {
    createElement: (tag: string) => (tag === 'canvas' ? new FakeCanvas() : fakeElement(tag)),
    createElementNS: (_ns: string, tag: string) => (tag === 'canvas' ? new FakeCanvas() : fakeElement(tag)),
    addEventListener: noop,
    removeEventListener: noop,
    body: fakeElement('body'),
    documentElement: fakeElement('html'),
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createTextNode: () => fakeElement('text'),
    createDocumentFragment: () => fakeElement('fragment'),
  }
  ;(globalThis as any).window = globalThis
  // paper-full.js 在 Node 下用 `typeof self === 'object'` 判断走浏览器路径还是
  // require('./node/self.js') 自建 jsdom (其 canvas.getContext 会抛 not-implemented)。
  // 定义 self 使其复用本桩的 fake document/window。
  ;(globalThis as any).self = globalThis
  ;(globalThis as any).addEventListener = noop
  ;(globalThis as any).removeEventListener = noop
  ;(globalThis as any).dispatchEvent = () => true
  // Node 22 已有全局 navigator (只读 getter), 不覆盖
  ;(globalThis as any).requestAnimationFrame = (cb: any) => setTimeout(cb, 0) as any
  ;(globalThis as any).cancelAnimationFrame = (id: any) => clearTimeout(id)
}
