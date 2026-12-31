'use client'

/** Follows a running import/export job (`GET /api/jobs/:id`) once per second
 *  until it ends or disappears. Shared by the import panel and the clip page. */
import { useEffect, useRef } from 'react'
import { SessionExpired, type CallResult } from '../lib/api-call'
import { pollResult, type PollResult } from '../lib/import-job'
import { apiJobPath } from '../lib/urls'

const POLL_MS = 1000

/**
 * @param jobId the job to follow; null → nothing is polled
 * @param call fetches a path; a thrown `SessionExpired` ends the polling, any
 *   other error counts as transient
 * @param onPoll receives every answer together with the job it belongs to
 */
export function useJobPoll(
  jobId: string | null,
  call: (path: string) => Promise<CallResult>,
  onPoll: (jobId: string, poll: PollResult) => void,
): void {
  // The callbacks change with every render; polling must not restart for that.
  const latest = useRef({ call, onPoll })
  useEffect(() => {
    latest.current = { call, onPoll }
  })

  useEffect(() => {
    if (!jobId) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const tick = async () => {
      let poll: PollResult
      try {
        poll = pollResult(await latest.current.call(apiJobPath(jobId)))
      } catch (err) {
        if (err instanceof SessionExpired) return
        poll = { status: 'error' }
      }
      if (stopped) return
      latest.current.onPoll(jobId, poll)
      const ended = poll.status === 404 || (poll.status === 200 && poll.view.status !== 'running')
      if (!ended) timer = setTimeout(tick, POLL_MS)
    }

    void tick()
    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
    }
  }, [jobId])
}
