import { getCurrentWindow } from '@tauri-apps/api/window'

/**
 * 无边框窗口缺少系统缩放手柄，这里在窗口三条边补上 4px 的
 * 透明缩放区（左 / 右 / 下），按住即可调整窗口大小。
 * 顶部由标题栏拖拽区负责移动，故不在此处理上边。
 */
type EdgeDir = 'West' | 'East' | 'South'

const EDGES: { dir: EdgeDir; className: string; cursor: string }[] = [
  { dir: 'West', className: 'left-0 top-0 bottom-0 w-1', cursor: 'cursor-ew-resize' },
  { dir: 'East', className: 'right-0 top-0 bottom-0 w-1', cursor: 'cursor-ew-resize' },
  { dir: 'South', className: 'bottom-0 left-0 right-0 h-1', cursor: 'cursor-ns-resize' },
]

export function WindowFrame() {
  const startResize = (dir: EdgeDir) => (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    getCurrentWindow()
      .startResizeDragging(dir)
      .catch(() => {})
  }

  return (
    <>
      {EDGES.map((edge) => (
        <div
          key={edge.dir}
          onMouseDown={startResize(edge.dir)}
          className={`fixed z-[60] ${edge.className} ${edge.cursor}`}
        />
      ))}
    </>
  )
}
