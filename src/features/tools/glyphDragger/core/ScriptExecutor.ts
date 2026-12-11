/**
 * 脚本执行器
 * 负责执行字形脚本中的骨架拖拽回调
 * 注意：使用实例管理器获取实例，而不是 glyph._o
 */

import { instanceManager } from '@/core/instance/InstanceManager'
import { CustomGlyph } from '@/core/instance/CustomGlyph'
import type { ICustomGlyph } from '@/core/types'
import type { IDragEvent, IJoint } from './types'
import { updateSkeletonTransformation } from '@/templates/strokeFnMap'
import { glyphSkeletonRebind, setSkeletonTransformPreview } from '@/features/glyphSkeletonBind'
import { releaseStoredBindRuntimeData } from '@/features/skeletonSampling'
import { paramRestrictEnabled, isRestrictScope, rule1 } from '@/templates/config/restrict'
import { useProjectStore } from '@/stores/project'

/**
 * 参数约束开启时，拖拽骨架不得改变命中约束规则的延伸参数：
 * 脚本回调（onSkeletonDrag/onSkeletonDragEnd）会通过 setParam 改写参数，
 * 在回调前后对命中规则的参数做快照/恢复。
 */
export function snapshotRestrictedParams(glyph: ICustomGlyph): Map<string, number> | null {
  if (!paramRestrictEnabled.value) return null
  if (!glyph || !Array.isArray(glyph.parameters)) return null
  let tag: string | undefined
  try {
    tag = useProjectStore().selectedFile?.tag
  } catch {
    tag = undefined
  }
  if (!isRestrictScope(tag, (glyph as any).style)) return null
  const rule = rule1.find((r: any) => r.name === glyph.name)
  if (!rule) return null
  const snap = new Map<string, number>()
  for (const rp of rule.params) {
    const p = (glyph.parameters as any[]).find((x) => x.name === rp.name)
    if (p && typeof p.value === 'number') snap.set(rp.name, p.value)
  }
  return snap.size > 0 ? snap : null
}

export function restoreRestrictedParams(glyph: ICustomGlyph, snap: Map<string, number> | null): void {
  if (!snap || !Array.isArray(glyph.parameters)) return
  for (const [name, value] of snap) {
    const p = (glyph.parameters as any[]).find((x) => x.name === name)
    if (p && typeof p.value === 'number') p.value = value
  }
}

export class ScriptExecutor {
  /**
   * 获取字形实例（从实例管理器）
   * @param glyph 字形对象
   * @param componentUUID 组件的 UUID，用作 instanceKey
   */
  private static getGlyphInstance(
    glyph: ICustomGlyph,
    componentUUID: string
  ): CustomGlyph | null {
    // 使用 componentUUID 作为 instanceKey，而不是 glyph.uuid
    const instanceKey = componentUUID
    
    // 如果临时实例已存在，直接获取
    if (instanceManager.isTemporary(instanceKey)) {
      const instance = instanceManager.acquireTemporaryInstance(
        instanceKey,
        () => new CustomGlyph(glyph),
        'glyph'
      ) as CustomGlyph
      
      if (import.meta.env.DEV) {
        console.log('[ScriptExecutor.getGlyphInstance] Got existing temporary instance:', {
          instanceKey,
          hasOnSkeletonDragStart: !!instance.onSkeletonDragStart,
          hasOnSkeletonDrag: !!instance.onSkeletonDrag,
          hasOnSkeletonDragEnd: !!instance.onSkeletonDragEnd,
          hasTempData: !!instance.tempData
        })
      }
      
      return instance
    }
    
    // 否则尝试获取或创建实例
    const instance = instanceManager.acquireTemporaryInstance(
      instanceKey,
      () => new CustomGlyph(glyph),
      'glyph'
    ) as CustomGlyph
    
    if (import.meta.env.DEV) {
      console.log('[ScriptExecutor.getGlyphInstance] Created new instance:', {
        instanceKey,
        hasOnSkeletonDragStart: !!instance.onSkeletonDragStart,
        hasOnSkeletonDrag: !!instance.onSkeletonDrag,
        hasOnSkeletonDragEnd: !!instance.onSkeletonDragEnd,
        hasTempData: !!instance.tempData
      })
    }
    
    return instance
  }

  /**
   * 执行拖拽开始回调
   */
  static executeDragStart(
    glyph: ICustomGlyph,
    componentUUID: string,
    joint: IJoint
  ): void {
    // 拖拽开始: 进入预览模式 (拖拽过程中折线渲染, 松手后拟合恢复)
    setSkeletonTransformPreview(true)
    const glyphInstance = this.getGlyphInstance(glyph, componentUUID)
    if (!glyphInstance) {
      if (import.meta.env.DEV) { console.warn('[ScriptExecutor.executeDragStart] No glyph instance found for', componentUUID) }
      return
    }
    
    if (import.meta.env.DEV) {
      console.log('[ScriptExecutor.executeDragStart] Before callback:', {
        componentUUID,
        hasOnSkeletonDragStart: !!glyphInstance.onSkeletonDragStart,
        hasTempData: !!glyphInstance.tempData,
        joint: joint.name
      })
    }
    
    // 从实例获取回调函数（如果存在）
    if (glyphInstance.onSkeletonDragStart) {
      try {
        glyphInstance.onSkeletonDragStart({
          draggingJoint: joint,
          deltaX: 0,
          deltaY: 0
        })
        
        if (import.meta.env.DEV) {
          console.log('[ScriptExecutor.executeDragStart] After callback:', {
            componentUUID,
            hasTempData: !!glyphInstance.tempData,
            tempDataKeys: glyphInstance.tempData ? Object.keys(glyphInstance.tempData) : []
          })
        }
      } catch (error) {
        console.error('Error in onSkeletonDragStart:', error)
      }
    } else {
      if (import.meta.env.DEV) {
        console.warn('[ScriptExecutor.executeDragStart] No onSkeletonDragStart callback for', componentUUID)
      }
    }
  }

  /**
   * 执行拖拽中回调
   */
  static executeDrag(
    glyph: ICustomGlyph,
    componentUUID: string,
    event: IDragEvent
  ): void {
    const glyphInstance = this.getGlyphInstance(glyph, componentUUID)
    if (!glyphInstance) {
      if (import.meta.env.DEV) { console.warn('[ScriptExecutor.executeDrag] No glyph instance found for', componentUUID) }
      return
    }
    
    if (glyphInstance.onSkeletonDrag) {
      try {
        const restrictedSnap = snapshotRestrictedParams(glyphInstance._glyph as ICustomGlyph)
        glyphInstance.onSkeletonDrag(event)
        restoreRestrictedParams(glyphInstance._glyph as ICustomGlyph, restrictedSnap)
        // glyphSkeleton: 脚本重新生成关节后重新应用 ox/oy 偏移
        const skel = (glyphInstance._glyph as any)?.skeleton
        if (skel?.type === 'glyphSkeleton') {
          const ox = skel.ox || 0, oy = skel.oy || 0
          if (ox !== 0 || oy !== 0) {
            const joints = glyphInstance.getJoints()
            for (const j of joints) {
              if ((j as any)._x !== undefined) { (j as any)._x += ox; (j as any)._y += oy }
              else if (typeof (j as any).x !== 'function' && (j as any).x !== undefined) { (j as any).x += ox; (j as any).y += oy }
            }
          }
        }
        // 将骨架变化应用到笔形轮廓（after_bind 监听器内部已调用, 这里只为
        // before_bind / glyphSkeleton 模板补一次, 避免每帧双重变换）
        if (!skel || skel.type === 'glyphSkeleton' || !!skel.onSkeletonBind) {
          try {
            updateSkeletonTransformation(glyphInstance)
          } catch (err) {
            if (import.meta.env.DEV) {
              console.warn('[ScriptExecutor.executeDrag] updateSkeletonTransformation failed:', err)
            }
          }
        }
        // glyphSkeleton 已绑定则应用 LBS 变形
        if (skel?.glyphSkeletonBindData) {
          glyphSkeletonRebind(glyphInstance)
        }
      } catch (error) {
        console.error('Error in onSkeletonDrag:', error)
      }
    } else {
      if (import.meta.env.DEV) {
        console.warn('[ScriptExecutor.executeDrag] No onSkeletonDrag callback for', componentUUID)
      }
    }
  }

  /**
   * 执行拖拽结束回调
   */
  static executeDragEnd(
    glyph: ICustomGlyph,
    componentUUID: string,
    event: IDragEvent
  ): void {
    // 先退出预览模式, 保证随后的 onSkeletonDragEnd/rebind 执行最终拟合
    setSkeletonTransformPreview(false)
    const glyphInstance = this.getGlyphInstance(glyph, componentUUID)
    if (!glyphInstance) {
      if (import.meta.env.DEV) {
        console.warn('[ScriptExecutor.executeDragEnd] No glyph instance found for', componentUUID)
      }
      return
    }
    
    if (import.meta.env.DEV) {
      const paramsBefore = glyphInstance._glyph.parameters?.map((p: any) => ({ name: p.name, value: p.value })) || []
      console.log('[ScriptExecutor.executeDragEnd] Before onSkeletonDragEnd:', {
        componentUUID,
        hasOnSkeletonDragEnd: !!glyphInstance.onSkeletonDragEnd,
        hasTempData: !!glyphInstance.tempData,
        parametersBefore: paramsBefore
      })
    }
    
    if (glyphInstance.onSkeletonDragEnd) {
      try {
        const paramsBefore = glyphInstance._glyph.parameters?.map((p: any) => ({ name: p.name, value: p.value })) || []
        const restrictedSnap = snapshotRestrictedParams(glyphInstance._glyph as ICustomGlyph)
        glyphInstance.onSkeletonDragEnd(event)
        restoreRestrictedParams(glyphInstance._glyph as ICustomGlyph, restrictedSnap)
        // glyphSkeleton: 脚本重新生成关节后重新应用 ox/oy 偏移
        const skel = (glyphInstance._glyph as any)?.skeleton
        if (skel?.type === 'glyphSkeleton') {
          const ox = skel.ox || 0, oy = skel.oy || 0
          if (ox !== 0 || oy !== 0) {
            const joints = glyphInstance.getJoints()
            for (const j of joints) {
              if ((j as any)._x !== undefined) { (j as any)._x += ox; (j as any)._y += oy }
              else if (typeof (j as any).x !== 'function' && (j as any).x !== undefined) { (j as any).x += ox; (j as any).y += oy }
            }
          }
        }
        // 确保轮廓与骨架一致（after_bind 监听器内部已调用, 这里只为
        // before_bind / glyphSkeleton 模板补一次, 避免双重变换）
        if (!skel || skel.type === 'glyphSkeleton' || !!skel.onSkeletonBind) {
          try {
            updateSkeletonTransformation(glyphInstance)
          } catch (err) {
            if (import.meta.env.DEV) {
              console.warn('[ScriptExecutor.executeDragEnd] updateSkeletonTransformation failed:', err)
            }
          }
        }
        // glyphSkeleton 已绑定则应用 LBS 变形
        if (skel?.glyphSkeletonBindData) {
          glyphSkeletonRebind(glyphInstance)
        }

        // 拖拽结束后清理 tempData，避免后续 executeGlyphScript 因 tempData 而跳过（导致参数修改不生效）。
        glyphInstance.tempData = null

        // 释放采样绑定的运行时缓存（_pointsBonesMap ~100KB / _transformBuffer），
        // 下次拖拽时由 ensurePointsBonesMap 惰性重建（~5ms）
        releaseStoredBindRuntimeData(skel?.skeletonBindData)
        releaseStoredBindRuntimeData(skel?.glyphSkeletonBindData)
        
        if (import.meta.env.DEV) {
          const paramsAfter = glyphInstance._glyph.parameters?.map((p: any) => ({ name: p.name, value: p.value })) || []
          const paramChanges: any[] = []
          for (let i = 0; i < Math.max(paramsBefore.length, paramsAfter.length); i++) {
            const oldParam = paramsBefore[i]
            const newParam = paramsAfter[i]
            if (oldParam && newParam && oldParam.value !== newParam.value) {
              paramChanges.push({
                name: oldParam.name,
                oldValue: oldParam.value,
                newValue: newParam.value
              })
            }
          }
          console.log('[ScriptExecutor.executeDragEnd] After onSkeletonDragEnd:', {
            componentUUID,
            hasTempData: !!glyphInstance.tempData,
            parametersAfter: paramsAfter,
            paramChanges: paramChanges.length > 0 ? paramChanges : 'NO CHANGES',
            allParamsBefore: paramsBefore,
            allParamsAfter: paramsAfter
          })
        }
      } catch (error) {
        console.error('Error in onSkeletonDragEnd:', error)
      }
    } else {
      if (import.meta.env.DEV) {
        console.warn('[ScriptExecutor.executeDragEnd] No onSkeletonDragEnd callback for', componentUUID, '- parameters will be synced from onSkeletonDrag')
      }
      // 没有回调也要清理 tempData（如果有）
      glyphInstance.tempData = null
    }
  }
}
