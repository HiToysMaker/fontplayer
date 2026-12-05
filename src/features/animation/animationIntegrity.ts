/**
 * 动效/微交互编辑完整性保护
 *
 * 关键帧按 componentUUID 引用组件；删除/替换组件会悬空这些引用。
 * 本模块提供检测、清理与过期检测，供删除/替换入口弹出确认提示（不做自动重生成）。
 */

import type { IAnimationClip, ICharacterFileLite, IMicroInteraction } from '@/core/types'

/** 动效完整性保护所需的结构子集（字符与字形对象均满足） */
export interface AnimationIntegrityChar {
  animations?: IAnimationClip[]
  components?: Array<{ uuid: string }>
}

/** 关键帧是否引用了给定组件（params/positions/hiddenComponents 任一命中） */
function keyframeReferencesComponent(kf: IAnimationClip['keyframes'][number], uuid: string): boolean {
  if (kf.params && Object.prototype.hasOwnProperty.call(kf.params, uuid)) return true
  if (kf.positions && Object.prototype.hasOwnProperty.call(kf.positions, uuid)) return true
  if (kf.hiddenComponents && kf.hiddenComponents.includes(uuid)) return true
  return false
}

/** 找出引用任一给定组件的动效 */
export function findClipsReferencingComponents(
  clips: IAnimationClip[] | undefined,
  uuids: string[],
): IAnimationClip[] {
  if (!clips || clips.length === 0 || uuids.length === 0) return []
  const set = new Set(uuids)
  return clips.filter((clip) =>
    (clip.keyframes ?? []).some((kf) => {
      for (const uuid of set) {
        if (keyframeReferencesComponent(kf, uuid)) return true
      }
      return false
    }),
  )
}

/**
 * 从全部关键帧清除对给定组件的引用；清除后若动效不再引用任何现存组件，标记 invalid。
 * 调用方应在用户确认「继续并清除引用」后调用。
 */
export function pruneComponentsFromClips(char: AnimationIntegrityChar, uuids: string[]): void {
  if (!char.animations || char.animations.length === 0) return
  const set = new Set(uuids)
  const existingUuids = new Set((char.components ?? []).map((c) => c.uuid))

  for (const clip of char.animations) {
    for (const kf of clip.keyframes ?? []) {
      for (const uuid of set) {
        if (kf.params) delete kf.params[uuid]
        if (kf.positions) delete kf.positions[uuid]
        if (kf.hiddenComponents) {
          kf.hiddenComponents = kf.hiddenComponents.filter((x) => x !== uuid)
        }
      }
    }
    // 不再引用任何现存组件 → 失效
    const stillReferences = (clip.keyframes ?? []).some((kf) => {
      if (kf.params && Object.keys(kf.params).some((u) => existingUuids.has(u))) return true
      if (kf.positions && Object.keys(kf.positions).some((u) => existingUuids.has(u))) return true
      if (kf.hiddenComponents && kf.hiddenComponents.some((u) => existingUuids.has(u))) return true
      return false
    })
    if (!stillReferences) {
      clip.invalid = true
    }
  }
}

/**
 * 参数过期检测：动效最终关键帧中某参数的存储值与字符当前值不一致 → 过期。
 * 返回「组件名::参数名」列表（只提示，不改关键帧——保护手编动效）。
 */
export function getStaleParams(clip: IAnimationClip, char: ICharacterFileLite): string[] {
  const stale: string[] = []
  const kfs = [...(clip.keyframes ?? [])].sort((a, b) => a.time - b.time)
  if (kfs.length === 0) return stale
  const final = kfs[kfs.length - 1]!
  const comps = (char.components ?? []).filter((c) => c.type === 'glyph') as Array<{
    uuid: string
    value: { name?: string; parameters?: Array<{ uuid: string; name?: string; value: unknown }> }
  }>

  for (const [compUuid, paramValues] of Object.entries(final.params ?? {})) {
    const comp = comps.find((c) => c.uuid === compUuid)
    if (!comp) continue
    for (const [paramUuid, stored] of Object.entries(paramValues)) {
      const row = (comp.value?.parameters ?? []).find((p) => p.uuid === paramUuid)
      if (!row) continue
      if (Number(row.value) !== Number(stored)) {
        stale.push(`${comp.value?.name ?? compUuid}::${row.name ?? paramUuid}`)
      }
    }
  }
  return stale
}

/** 找出引用指定动效（segmentId）的微交互 */
export function findMicroInteractionsReferencingClip(
  micros: IMicroInteraction[] | undefined,
  clipId: string,
): IMicroInteraction[] {
  if (!micros || micros.length === 0) return []
  return micros.filter((m) => (m.states ?? []).some((s) => s.segmentId === clipId))
}

/**
 * 删除/替换组件前的动效引用确认。
 * 无引用直接放行；有引用弹确认框，确认后清除引用（可能标记动效失效）。
 * @returns true = 可以继续执行删除/替换
 */
export async function confirmComponentRemovalImpact(opts: {
  dialog: import('naive-ui').DialogApi
  t: (key: string, named?: Record<string, unknown>) => string
  char: AnimationIntegrityChar | null
  uuids: string[]
  /** 动作名（删除/替换），用于提示文案 */
  action: string
}): Promise<boolean> {
  const affected = findClipsReferencingComponents(opts.char?.animations, opts.uuids)
  if (affected.length === 0) return true
  return new Promise((resolve) => {
    opts.dialog.warning({
      title: opts.t('dialogs.animationIntegrity.title'),
      content: opts.t('dialogs.animationIntegrity.content', {
        action: opts.action,
        count: affected.length,
        names: affected.map((a) => a.name).join('、'),
      }),
      positiveText: opts.t('dialogs.animationIntegrity.proceed'),
      negativeText: opts.t('dialogs.animationIntegrity.cancel'),
      onPositiveClick: () => {
        if (opts.char) pruneComponentsFromClips(opts.char, opts.uuids)
        resolve(true)
      },
      onNegativeClick: () => resolve(false),
      onClose: () => resolve(false),
    })
  })
}
