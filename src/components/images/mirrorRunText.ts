import type { MirrorRun, MirrorResult } from './types'

const STATUS_ORDER: Record<MirrorResult['status'], number> = { failed: 0, skipped: 1, ok: 2 }

export function sortedResults(run: MirrorRun) {
  return [...(run.details ?? [])].sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status])
}

// Plain text of the whole run, to paste into a ticket or chat.
export function mirrorRunText(run: MirrorRun) {
  const lines = [
    `Pull to Harbor #${run.id} (${run.status})`,
    `Started: ${run.started_at}${run.finished_at ? `, finished: ${run.finished_at}` : ''}`,
  ]
  if (run.error) lines.push(run.error)
  for (const result of sortedResults(run)) {
    lines.push('', `[${result.status}] ${result.image} -> ${result.tag}`)
    if (result.error) lines.push(`Error: ${result.error}`)
    if (result.target) lines.push(`Target: ${result.target}`)
    for (const step of result.steps) lines.push(`  ${step}`)
  }
  return lines.join('\n')
}
