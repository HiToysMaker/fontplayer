import { watch } from 'vue'
import type { App } from 'vue'
import { createI18n } from 'vue-i18n'

// 语言选择持久化：脚本编辑器 / 应用编辑器等独立窗口（window.open / WebviewWindow）
// 是全新页面加载，不共享主窗口的 i18n 实例；从 localStorage 恢复上次选择，
// 主窗口切换语言时写回，保证所有窗口语言一致。
const LOCALE_STORAGE_KEY = 'fontplayer-locale'

function readSavedLocale(): 'zh' | 'en' {
  try {
    const v = localStorage.getItem(LOCALE_STORAGE_KEY)
    if (v === 'en' || v === 'zh') return v
  } catch {
    // localStorage 不可用（隐私模式等）时忽略
  }
  return 'zh'
}
import { dialogs } from './dialogs'
import { panels } from './panels'
import { menus } from './menus'
import { welcome } from './welcome'
import { programming } from './programming'
import { effects } from './effects'
import { typesetting } from './typesetting'
import { applications } from './applications'

const messages = {
	zh: {
		menus: menus.zh,
		dialogs: dialogs.zh,
		panels: panels.zh,
		welcome: welcome.zh,
		programming: programming.zh,
		effects: effects.zh,
		typesetting: typesetting.zh,
		applications: applications.zh,
	},
	en: {
		menus: menus.en,
		dialogs: dialogs.en,
		panels: panels.en,
		welcome: welcome.en,
		programming: programming.en,
		effects: effects.en,
		typesetting: typesetting.en,
		applications: applications.en,
	},
}

const i18nOptions = {
	locale: readSavedLocale(),
	fallbackLocale: 'en',
	allowComposition: true,
	messages,
}

const i18n = createI18n(i18nOptions)

// 语言变化写回 localStorage（各窗口切换后，新开的窗口继承同一语言）
watch(
  () => i18n.global.locale,
  (localeValue) => {
    try {
      if (localeValue === 'zh' || localeValue === 'en') {
        localStorage.setItem(LOCALE_STORAGE_KEY, localeValue)
      }
    } catch {
      // 忽略存储失败
    }
  },
)

export function setupI18n(app: App) {
	app.use(i18n)
}

export {
	i18n,
	i18nOptions,
	menus,
	dialogs,
	panels,
	welcome,
}

export default i18n
