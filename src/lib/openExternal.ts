import { open } from '@tauri-apps/plugin-shell'

/**
 * 在系统默认浏览器中打开外部链接。
 * Tauri 下用 shell 插件的 open()；非 Tauri 环境（如网页预览）回退到 window.open。
 */
export async function openExternal(url: string) {
  try {
    await open(url)
  } catch {
    window.open(url, '_blank', 'noopener')
  }
}
