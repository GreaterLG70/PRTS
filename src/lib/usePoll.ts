import { useEffect, useRef, useState } from 'react'

export interface PollState<T> {
  data: T | null
  error: string | null
  loading: boolean
}

/**
 * 轮询钩子：按 intervalMs 周期性调用 fn，自动管理 loading/error。
 * 用 ref 持有最新 fn，避免闭包过期；组件卸载即停止定时器。
 */
export function usePoll<T>(fn: () => Promise<T>, intervalMs: number): PollState<T> {
  const [state, setState] = useState<PollState<T>>({ data: null, error: null, loading: true })
  const fnRef = useRef(fn)
  fnRef.current = fn

  useEffect(() => {
    let alive = true

    const tick = async () => {
      try {
        const r = await fnRef.current()
        if (alive) setState({ data: r, error: null, loading: false })
      } catch (e) {
        if (alive) setState({ data: null, error: String(e), loading: false })
      }
    }

    tick()
    const id = setInterval(tick, intervalMs)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [intervalMs])

  return state
}
