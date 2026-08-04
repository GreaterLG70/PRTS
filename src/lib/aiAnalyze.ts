import { rust, type PingResult } from './rust'
import { useAppStore } from '../store'

// 旧版 v2.2 的多节点延迟检测目标
const NODES = ['survoid.top', 'www.baidu.com', 'github.com', 'cloud.tencent.com', 'www.aliyun.com']

interface NetContext {
  activeName: string
  mean: number // 平均延迟
  jitter: number // 抖动（标准差）
  loss: number // 丢包率 0~1
  okCount: number
}

function buildContext(c: NetContext): string {
  const lossPct = (c.loss * 100).toFixed(0)
  return [
    '请基于以下网络指标给出中文诊断结论与优化建议（3 条以内，简洁）。',
    `活动网卡：${c.activeName}`,
    `多节点平均延迟：${Number.isNaN(c.mean) ? '无' : c.mean.toFixed(0) + ' ms'}`,
    `延迟抖动：${c.jitter.toFixed(0)} ms`,
    `丢包率：${lossPct}%`,
    `可达节点：${c.okCount}/${NODES.length}`,
  ].join('\n')
}

async function callDeepseek(apiKey: string, model: string, prompt: string): Promise<string> {
  const resp = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      messages: [
        {
          role: 'system',
          content:
            '你是一名网络诊断助手，擅长根据延迟、抖动、丢包等指标，用简洁中文给出诊断结论与可操作的优化建议。',
        },
        { role: 'user', content: prompt },
      ],
      temperature: 0.3,
    }),
  })
  if (!resp.ok) {
    const t = await resp.text().catch(() => '')
    throw new Error(`DeepSeek 返回 ${resp.status}${t ? '：' + t.slice(0, 120) : ''}`)
  }
  const data = await resp.json()
  const text: string = data?.choices?.[0]?.message?.content
  return text?.trim() || '（DeepSeek 未返回内容）'
}

function ruleBased(c: NetContext): string {
  const parts: string[] = []
  if (Number.isNaN(c.mean)) {
    parts.push('未能探测到任何可达节点，请检查网络连接或防火墙设置。')
    return parts.join('')
  }
  parts.push(`当前活动网卡「${c.activeName}」多节点平均延迟 ${c.mean.toFixed(0)} ms、抖动 ${c.jitter.toFixed(0)} ms。`)
  if (c.loss >= 0.2) {
    parts.push('丢包率偏高，网络不稳定，建议检查路由器 / 网线，或切换更稳定的网络。')
  } else if (c.jitter > 30) {
    parts.push('延迟抖动较大，游戏或视频通话可能偶发卡顿，建议优先使用有线网络。')
  } else if (c.mean > 150) {
    parts.push('整体延迟偏高，可能离骨干网较远或出口拥塞，下载时影响有限但实时应用体验下降。')
  } else {
    parts.push('网络质量良好，延迟稳定、无明显丢包，可放心下载、游戏与视频。')
  }
  parts.push('（未配置 DeepSeek Key，以上为本地规则分析；在「设置」填入 Key 可获得由大模型生成的深度诊断。）')
  return parts.join('')
}

/**
 * 基于已有数据做一次网络分析：
 * - 若设置了 DeepSeek Key，则从本机直接调用 DeepSeek 生成诊断；
 * - 否则回退到本地规则分析。
 * 结果写入 store.analysis，供「网络」页展示。
 */
export async function runAiAnalysis() {
  const s = useAppStore.getState()
  s.setAnalysisBusy(true)
  try {
    const net = await rust.getNetworkStats()
    const pings = await Promise.all(
      NODES.map((h) =>
        rust.pingHost(h).catch(() => ({ host: h, ms: -1, ok: false } as PingResult)),
      ),
    )
    const ok = pings.filter((p) => p.ok && p.ms >= 0)
    const mean = ok.length ? ok.reduce((a, b) => a + b.ms, 0) / ok.length : NaN
    const jitter = ok.length
      ? Math.sqrt(ok.reduce((a, b) => a + (b.ms - mean) ** 2, 0) / ok.length)
      : 0
    const loss = 1 - pings.filter((p) => p.ok).length / NODES.length
    const active =
      net.interfaces.length > 0
        ? net.interfaces.reduce((a, b) =>
            b.received + b.transmitted > a.received + a.transmitted ? b : a,
          )
        : null

    const ctx: NetContext = {
      activeName: active?.name ?? '未知',
      mean,
      jitter,
      loss,
      okCount: ok.length,
    }

    if (s.dsKey.trim()) {
      const text = await callDeepseek(s.dsKey.trim(), s.dsModel.trim() || 'deepseek-chat', buildContext(ctx))
      s.setAnalysis(text)
    } else {
      s.setAnalysis(ruleBased(ctx))
    }
  } catch (e) {
    s.setAnalysis('分析失败：' + String(e))
  } finally {
    s.setAnalysisBusy(false)
  }
}
