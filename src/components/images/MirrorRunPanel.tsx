'use client'

import { useState } from 'react'
import { Check, CheckCircle2, ChevronDown, ChevronRight, Copy, Loader2, MinusCircle, XCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDateTime, type MirrorResult, type MirrorRun } from './types'
import { mirrorRunText, sortedResults } from './mirrorRunText'

const COLLAPSED_KEY = 'k8s-fleet-manager.mirrorRunCollapsed'

function readCollapsed(): number | null {
  try {
    const value = Number(localStorage.getItem(COLLAPSED_KEY))
    return Number.isFinite(value) && value > 0 ? value : null
  } catch {
    return null
  }
}

function writeCollapsed(id: number | null) {
  try {
    if (id === null) localStorage.removeItem(COLLAPSED_KEY)
    else localStorage.setItem(COLLAPSED_KEY, String(id))
  } catch {
    // not persisted, fine
  }
}

function StatusIcon({ status }: { status: MirrorResult['status'] }) {
  if (status === 'ok') return <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
  if (status === 'skipped') return <MinusCircle className="h-4 w-4 shrink-0 text-amber-400" />
  return <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
}

function ResultRow({ result }: { result: MirrorResult }) {
  const [showSteps, setShowSteps] = useState(false)
  return (
    <li className="rounded-md border border-slate-700/60 bg-slate-950/40 px-3 py-2">
      <div className="flex items-start gap-2">
        <StatusIcon status={result.status} />
        <div className="min-w-0 flex-1">
          <p className="break-all font-mono text-xs text-slate-200">
            {result.image} <span className="text-slate-500">→</span> {result.tag}
          </p>
          {result.error && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-rose-200">{result.error}</p>}
          {result.target && <p className="mt-1 break-all text-xs text-slate-400">In Harbor: {result.target}</p>}
          {result.steps.length > 0 && (
            <button
              type="button"
              onClick={() => setShowSteps(value => !value)}
              className="mt-1 inline-flex items-center gap-1 text-xs text-slate-400 hover:text-slate-200"
              aria-expanded={showSteps}
            >
              {showSteps ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
              {showSteps ? 'Hide steps' : `Show steps (${result.steps.length})`}
            </button>
          )}
          {showSteps && (
            <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-all rounded bg-slate-950 p-2 font-mono text-[11px] leading-relaxed text-slate-300">
              {result.steps.join('\n')}
            </pre>
          )}
        </div>
      </div>
    </li>
  )
}

// Result of the last pull to Harbor. Collapses to one line; "Details" shows every
// image with its full error and the Harbor steps behind it.
export default function MirrorRunPanel({ run }: { run: MirrorRun }) {
  const running = run.status === 'running'
  const results = sortedResults(run)
  const failed = results.filter(result => result.status === 'failed').length
  const skipped = results.filter(result => result.status === 'skipped').length
  const bad = run.status === 'failed' || run.failed > 0 || failed > 0

  // Until the user clicks, a run follows the defaults: collapsed only if it was collapsed
  // before (remembered for this run only, so the next pull shows up open again), and
  // details open when something failed.
  const [view, setView] = useState<{ id: number; collapsed?: boolean; details?: boolean }>({ id: run.id })
  const own = view.id === run.id ? view : { id: run.id }
  const collapsed = own.collapsed ?? readCollapsed() === run.id
  const showDetails = own.details ?? bad
  const [copied, setCopied] = useState(false)

  const toggleCollapsed = () => {
    setView({ ...own, collapsed: !collapsed })
    writeCollapsed(collapsed ? null : run.id)
  }
  const toggleDetails = () => setView({ ...own, details: !showDetails })

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(mirrorRunText(run))
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // clipboard not available (http): the details stay on screen
    }
  }

  const tone = running
    ? 'border-sky-500/30 bg-sky-500/10 text-sky-200'
    : bad
      ? 'border-rose-500/30 bg-rose-500/10 text-rose-200'
      : skipped > 0
        ? 'border-amber-500/30 bg-amber-500/10 text-amber-200'
        : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'

  const title = running
    ? `Pulling images to Harbor since ${formatDateTime(run.started_at)}${results.length ? ` (${results.length} done)` : ''}. This keeps running if you leave the page.`
    : run.error || 'Pull to Harbor finished.'

  return (
    <div className={cn('mb-4 rounded-lg border text-sm', tone)}>
      <div className="flex items-start gap-2 px-4 py-3">
        <button
          type="button"
          onClick={toggleCollapsed}
          className="mt-0.5 shrink-0 opacity-70 hover:opacity-100"
          aria-expanded={!collapsed}
          aria-label={collapsed ? 'Expand pull result' : 'Collapse pull result'}
          title={collapsed ? 'Expand' : 'Collapse'}
        >
          {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {running && <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" />}
        <div className="min-w-0 flex-1">
          <p className={cn(collapsed ? 'truncate' : 'whitespace-pre-wrap break-words')}>{title}</p>
          {!collapsed && run.finished_at && <span className="mt-1 block text-xs opacity-70">{formatDateTime(run.finished_at)}</span>}
        </div>
        {!collapsed && results.length > 0 && (
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={toggleDetails}
              className="rounded px-2 py-1 text-xs font-medium hover:bg-white/10"
              aria-expanded={showDetails}
            >
              {showDetails ? 'Hide details' : 'Details'}
            </button>
            <button type="button" onClick={copy} className="rounded p-1 hover:bg-white/10" title="Copy details">
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            </button>
          </div>
        )}
      </div>
      {!collapsed && showDetails && results.length > 0 && (
        <ul className="space-y-2 border-t border-white/10 px-4 py-3">
          {results.map(result => (
            <ResultRow key={`${result.image}\n${result.tag}`} result={result} />
          ))}
        </ul>
      )}
    </div>
  )
}
