import { getCurrentWindow } from '@tauri-apps/api/window'
import { Minus, Square, X } from 'lucide-react'

/**
 * 无边框窗口的自定义窗口控制按钮：最小化 / 最大化 / 关闭。
 * 替代原生标题栏（decorations:false 时已无原生按钮）。
 *
 * 关键细节：按钮必须 `onMouseDown` 阻止冒泡。
 * 因为按钮通常嵌在带 `data-tauri-drag-region` 的标题栏里，
 * 若不阻止，点按钮的 mousedown 会冒泡到拖拽区 → 误触发窗口拖动。
 */
export function WindowControls() {
  const win = getCurrentWindow()
  const guard =
    (fn: () => Promise<unknown>) => (e: React.MouseEvent) => {
      e.stopPropagation() // 阻止冒泡，避免误触发拖拽
      fn().catch(() => {})
    }

  return (
    <div className="flex items-center gap-1">
      <button
        onMouseDown={(e) => e.stopPropagation()}
        onClick={guard(() => win.minimize())}
        className="w-9 h-9 rounded-lg flex items-center justify-center text-content-dim hover:bg-white/10 hover:text-content transition-colors"
        title="最小化"
      >
        <Minus size={16} />
      </button>
      <button
        onMouseDown={(e) => e.stopPropagation()}
        onClick={guard(() => win.toggleMaximize())}
        className="w-9 h-9 rounded-lg flex items-center justify-center text-content-dim hover:bg-white/10 hover:text-content transition-colors"
        title="最大化"
      >
        <Square size={13} />
      </button>
      <button
        onMouseDown={(e) => e.stopPropagation()}
        onClick={guard(() => win.close())}
        className="w-9 h-9 rounded-lg flex items-center justify-center text-content-dim hover:bg-danger/15 hover:text-danger transition-colors"
        title="关闭（最小化到托盘）"
      >
        <X size={16} />
      </button>
    </div>
  )
}
