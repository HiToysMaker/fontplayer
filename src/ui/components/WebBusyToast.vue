<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { isWebBusy, getWebBusyLabel } from '@/features/editor/services/webBusy'
import { isTauri } from '@/utils/env'

const { t } = useI18n()

// 仅 web 端显示：Tauri 本地加载无延迟，不需要任何 loading 反馈
function visible() {
  return !isTauri() && isWebBusy()
}

function label() {
  return getWebBusyLabel() || t('welcome.loading')
}
</script>

<template>
  <div v-if="visible()" class="web-busy-toast">
    <span class="web-busy-dot" />
    <span class="web-busy-dot" />
    <span class="web-busy-dot" />
    <span class="web-busy-text">{{ label() }}</span>
  </div>
</template>

<style scoped>
.web-busy-toast {
  position: fixed;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  z-index: 3000;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 20px;
  background-color: var(--dark-2);
  border: 1px solid var(--dark-4);
  border-radius: var(--radius-md);
  box-shadow: var(--shadow-dialog);
}

.web-busy-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: var(--accent);
  animation: web-busy-pulse 1s ease-in-out infinite;
}

.web-busy-dot:nth-child(2) {
  animation-delay: 0.15s;
}

.web-busy-dot:nth-child(3) {
  animation-delay: 0.3s;
}

.web-busy-text {
  margin-left: 6px;
  font-size: 13px;
  color: var(--light-2);
}

@keyframes web-busy-pulse {
  0%, 100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.35;
    transform: scale(0.8);
  }
}
</style>
