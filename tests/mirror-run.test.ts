import { describe, expect, it } from 'vitest'
import { errorText, mirrorSummary, skipReason, type MirrorResult } from '@/lib/images/mirror-run'
import { harborResponseText } from '@/lib/images/harbor'
import { mirrorRunText } from '@/components/images/mirrorRunText'

const result = (status: MirrorResult['status'], extra: Partial<MirrorResult> = {}): MirrorResult => ({
  image: 'docker.io/library/nginx:1.27.0',
  tag: '1.27.4',
  source: 'docker.io/library/nginx:1.27.4',
  status,
  steps: [],
  startedAt: '2026-12-15T10:00:00.000Z',
  finishedAt: '2026-12-15T10:00:05.000Z',
  ...extra,
})

describe('harborResponseText', () => {
  it('joins Harbor error codes and messages', () => {
    const body = JSON.stringify({ errors: [{ code: 'NOT_FOUND', message: 'artifact directpull/nginx:1.27.4 not found' }] })
    expect(harborResponseText(body)).toBe('NOT_FOUND: artifact directpull/nginx:1.27.4 not found')
  })

  it('keeps a plain-text body and cuts a very long one', () => {
    expect(harborResponseText('  bad gateway \n')).toBe('bad gateway')
    const long = 'x'.repeat(2500)
    expect(harborResponseText(long)).toMatch(/^x{2000}… \(2500 characters\)$/)
    expect(harborResponseText('')).toBe('')
  })
})

describe('skipReason', () => {
  it('explains why a selected tag is no longer pulled', () => {
    expect(skipReason(undefined, '1.2.3')).toMatch(/no longer in the version report/)
    expect(skipReason({ status: 'current' }, '1.2.3')).toMatch(/"current"/)
    expect(skipReason({ status: 'update', latest_version: '2.0.0', latest_in_major: '1.3.0' }, '1.2.3')).toBe(
      'Tag 1.2.3 is no longer offered by the version check (now 2.0.0 or 1.3.0)'
    )
  })
})

describe('mirrorSummary', () => {
  it('counts pulled, failed and skipped versions', () => {
    const summary = mirrorSummary([result('ok'), result('failed'), result('failed'), result('skipped')])
    expect(summary).toEqual({ mirrored: 1, failed: 2, text: 'Pulled 1 version to Harbor. 2 failed. 1 skipped.' })
    expect(mirrorSummary([]).text).toBe('Pulled 0 versions to Harbor.')
  })
})

describe('errorText', () => {
  it('adds a network error code that the message does not mention', () => {
    expect(errorText(Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }))).toBe('socket hang up (ECONNRESET)')
    expect(errorText(Object.assign(new Error('connect ECONNREFUSED 10.0.0.1:443'), { code: 'ECONNREFUSED' }))).toBe('connect ECONNREFUSED 10.0.0.1:443')
    expect(errorText(undefined)).toBe('Mirror failed')
  })
})

describe('mirrorRunText', () => {
  it('lists failures first with their error and steps', () => {
    const text = mirrorRunText({
      id: 7,
      status: 'completed',
      started_at: '2026-12-15T10:00:00Z',
      finished_at: '2026-12-15T10:01:00Z',
      mirrored: 1,
      failed: 1,
      error: 'Pulled 1 version to Harbor. 1 failed.',
      details: [
        result('ok', { target: 'harbor.local/managed_nexus/library/nginx:1.27.4' }),
        result('failed', { image: 'quay.io/x/y:1.0.0', tag: '1.1.0', error: 'Harbor copy failed: denied', steps: ['10:00:01 POST /api -> HTTP 403: denied'] }),
      ],
    })
    expect(text.indexOf('[failed]')).toBeLessThan(text.indexOf('[ok]'))
    expect(text).toContain('Error: Harbor copy failed: denied')
    expect(text).toContain('  10:00:01 POST /api -> HTTP 403: denied')
  })
})
