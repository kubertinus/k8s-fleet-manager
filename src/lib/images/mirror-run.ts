import { getPool, initializeDatabase } from '@/lib/database'
import { loadHarborMirrorSettings, mirrorImage } from './harbor'

// One pull at a time. The browser only starts it; the copy keeps going if that request ends.
let active = false
let reconciled = false

// A restart drops the in-memory run but leaves its row on "running". The first report
// load after startup marks that row failed. Later loads must not touch a live pull.
export async function reconcileMirrorRun() {
  if (reconciled || active) return
  reconciled = true
  await getPool().query(
    "UPDATE image_mirror_runs SET status = 'failed', finished_at = NOW(), error = 'Interrupted (application restarted)' WHERE status = 'running' AND started_at < NOW() - INTERVAL '15 seconds'"
  )
}

export interface MirrorPull {
  image: string
  tag: string
}

// Only a tag the version check already offered: the newest tag, or the newest in the current major.
export function acceptedMirrorTag(
  row: { status?: string; latest_version?: string | null; latest_in_major?: string | null } | undefined,
  tag: string
) {
  if (!row || row.status !== 'update') return false
  if (row.latest_version && tag === row.latest_version) return true
  return !!row.latest_in_major && tag === row.latest_in_major
}

export async function startImageMirror(pulls: MirrorPull[]): Promise<number | null> {
  await initializeDatabase()
  if (active) return null
  active = true
  const pool = getPool()
  try {
    await pool.query(
      "UPDATE image_mirror_runs SET status = 'failed', finished_at = NOW(), error = 'Interrupted (application restarted)' WHERE status = 'running'"
    )
    const inserted = await pool.query(
      "INSERT INTO image_mirror_runs (status) VALUES ('running') RETURNING id"
    )
    const id = inserted.rows[0].id as number
    void runImageMirror(id, pulls).finally(() => {
      active = false
    })
    return id
  } catch (error) {
    active = false
    throw error
  }
}

// Per image: what happened and every step on the way, for the details on the images page.
export interface MirrorResult {
  image: string
  tag: string
  source: string
  target?: string
  status: 'ok' | 'failed' | 'skipped'
  error?: string
  steps: string[]
  startedAt: string
  finishedAt: string
}

const MAX_STEPS = 60

export function errorText(error: any) {
  const message = error?.message || String(error || 'Mirror failed')
  const code = typeof error?.code === 'string' && !message.includes(error.code) ? ` (${error.code})` : ''
  return `${message}${code}`
}

// Why the version check no longer offers this tag (the report changed after the selection).
export function skipReason(
  row: { status?: string; latest_version?: string | null; latest_in_major?: string | null } | undefined,
  tag: string
) {
  if (!row) return 'Image is no longer in the version report; run a new scan'
  if (row.status !== 'update') return `Version check status is now "${row.status}", not "update"; run a new scan`
  const offered = [row.latest_version, row.latest_in_major].filter(Boolean).join(' or ')
  return `Tag ${tag} is no longer offered by the version check${offered ? ` (now ${offered})` : ''}`
}

export function mirrorSummary(results: MirrorResult[]) {
  const count = (status: MirrorResult['status']) => results.filter(result => result.status === status).length
  const mirrored = count('ok')
  const failed = count('failed')
  const skipped = count('skipped')
  const parts = [`Pulled ${mirrored} version${mirrored === 1 ? '' : 's'} to Harbor.`]
  if (failed) parts.push(`${failed} failed.`)
  if (skipped) parts.push(`${skipped} skipped.`)
  return { mirrored, failed, text: parts.join(' ') }
}

async function runImageMirror(id: number, pulls: MirrorPull[]) {
  const pool = getPool()
  const results: MirrorResult[] = []
  const save = (status: 'completed' | 'failed', error: string) => {
    const summary = mirrorSummary(results)
    return pool.query(
      'UPDATE image_mirror_runs SET status = $2, finished_at = NOW(), mirrored = $3, failed = $4, error = $5, details = $6 WHERE id = $1',
      [id, status, summary.mirrored, summary.failed, error, JSON.stringify(results)]
    )
  }
  try {
    const settings = await loadHarborMirrorSettings()
    const seen = new Set<string>()
    const unique = pulls.filter(pull => {
      const key = `${pull.image}\n${pull.tag}`
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    const versions = await pool.query(
      'SELECT image, registry, repository, status, latest_version, latest_in_major FROM image_versions WHERE image = ANY($1)',
      [unique.map(pull => pull.image)]
    )
    const byImage = new Map<string, any>(versions.rows.map((row: any) => [row.image, row]))
    for (const pull of unique) {
      const row = byImage.get(pull.image)
      const startedAt = new Date().toISOString()
      if (!acceptedMirrorTag(row, pull.tag)) {
        const reason = skipReason(row, pull.tag)
        results.push({ image: pull.image, tag: pull.tag, source: pull.image, status: 'skipped', error: reason, steps: [reason], startedAt, finishedAt: startedAt })
        console.log(`[image-mirror] ${pull.image} (${pull.tag}) skipped: ${reason}`)
        continue
      }
      const tagged = `${row.registry}/${row.repository}:${pull.tag}`
      const steps: string[] = []
      const log = (line: string) => {
        if (steps.length < MAX_STEPS) steps.push(`${new Date().toISOString().slice(11, 19)} ${line}`)
      }
      try {
        const result = await mirrorImage(settings, tagged, log)
        results.push({ image: pull.image, tag: pull.tag, source: tagged, target: result.target, status: 'ok', steps, startedAt, finishedAt: new Date().toISOString() })
        console.log(`[image-mirror] ${tagged} -> ${result.target}`)
      } catch (error: any) {
        const message = errorText(error)
        log(`Failed: ${message}`)
        results.push({ image: pull.image, tag: pull.tag, source: tagged, status: 'failed', error: message, steps, startedAt, finishedAt: new Date().toISOString() })
        console.error(`[image-mirror] ${tagged} failed:`, message)
      }
      // Each finished image is visible while the rest is still running.
      await pool.query('UPDATE image_mirror_runs SET details = $2 WHERE id = $1', [id, JSON.stringify(results)])
    }
    await save('completed', mirrorSummary(results).text)
  } catch (error: any) {
    await save('failed', errorText(error) || 'Failed to pull images to Harbor')
  }
}
