import type { MenuHandlerContext, MenuHandlersMap } from './menuHandlerTypes'
import { doCut, doCopy, doPaste, doDelete } from '@/features/editor/actions/editActions'

export function createEditHandlers(ctx: MenuHandlerContext): MenuHandlersMap {
  const { message, t } = ctx

  // 撤销/重做暂未实现: 点击时明确提示 (而非无响应)
  const handleUndo = () => {
    message.info(t('menus.edit.unsupported'))
  }

  const handleRedo = () => {
    message.info(t('menus.edit.unsupported'))
  }

  const handleCut = () => {
    doCut()
  }

  const handleCopy = () => {
    doCopy()
  }

  const handlePaste = () => {
    doPaste()
  }

  const handleDelete = () => {
    doDelete()
  }

  return {
    'undo': handleUndo,
    'redo': handleRedo,
    'cut': handleCut,
    'copy': handleCopy,
    'paste': handlePaste,
    'delete': handleDelete,
  }
}

