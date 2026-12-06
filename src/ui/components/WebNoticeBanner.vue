<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { useI18n } from 'vue-i18n'
import { isTauri } from '@/utils/env'

const { t } = useI18n()

// duration（毫秒）：不传 = 常驻；传入 = 到时自动消失。
// 仅网页端显示（桌面端功能完整，不打扰 Tauri 客户端体验）。
const props = withDefaults(defineProps<{ duration?: number }>(), { duration: undefined })

const visible = ref(!isTauri())
let timer: ReturnType<typeof setTimeout> | null = null

onMounted(() => {
  if (!visible.value || !props.duration) return
  timer = setTimeout(() => {
    visible.value = false
  }, props.duration)
})

onUnmounted(() => {
  if (timer) clearTimeout(timer)
})
</script>

<template>
  <div v-if="visible" class="web-notice-banner">
    <span class="notice-title">{{ t('welcome.webNoticeTitle') }}</span>
    <span class="notice-text">{{ t('welcome.webNoticeBody') }}</span>
  </div>
</template>

<style scoped>
.web-notice-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  box-sizing: border-box;
  padding: 8px 16px;
  background-color: var(--accent-soft);
  border-bottom: 1px solid var(--accent-ring);
  flex-shrink: 0;
}

.notice-title {
  color: var(--accent);
  font-weight: 700;
  font-size: 13px;
  white-space: nowrap;
  flex-shrink: 0;
}

.notice-text {
  color: var(--light-1);
  font-size: 13px;
  line-height: 1.5;
}
</style>
