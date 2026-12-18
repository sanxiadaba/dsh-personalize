/**
 * OpenDesign quota failover.
 *
 * Stage 1 — the OpenDesign account pool backs itself up: when a request on
 * the `opendesign` route fails with a quota / credential code, the active
 * credential pointer is rotated to the next account in the pool and the
 * failed step is retried in the same turn (the retry re-resolves the
 * credential).
 *
 * Stage 2 — all accounts exhausted: point the agent at `hy4-flash` with high
 * reasoning effort, then, once the failed turn has ended, queue an empty retry
 * message so the next turn continues automatically on the fallback model.
 * The step's selection is frozen at step start, so a flat {kind:'retry'} would
 * keep calling OpenDesign; the fallback needs a fresh turn.
 *
 * The account keys live in immutable source refs; only the active pointer
 * ref is ever written. A failure part-way through cannot lose a key.
 */

import { randomUUID } from 'node:crypto'

export const name = 'opendesign-failover'
export const inject = ['credentials']

const PROVIDER = 'opendesign'
/** Pointer ref used by the provider route's apiKeyEnv. */
const ACTIVE_REF = 'OPENDESIGN_API_KEY'
/** Immutable source refs holding the account keys, in rotation order. */
const SOURCE_REFS = ['OPENDESIGN_KEY_A', 'OPENDESIGN_KEY_B', 'OPENDESIGN_KEY_C']
const TRIGGER_CODES = new Set(['quota', 'account_quota', 'invalid_credential'])
const MAX_ACCOUNT_SWITCHES_PER_TURN = SOURCE_REFS.length - 1

/** Route the agent continues on once all OpenDesign accounts are exhausted. */
const FALLBACK = Object.freeze({
  provider: 'hy4-flash',
  model: 'hy4-flash',
  reasoningEffort: 'high',
})

function lower(value) {
  return typeof value === 'string' ? value.toLowerCase() : ''
}

/** Empty retry message: resumes the open task in a fresh turn. */
function retryMessage() {
  return {
    id: randomUUID(),
    role: 'user',
    content: [],
    source: { kind: 'retry' },
  }
}

export function apply(ctx) {
  let switches = 0

  // A new user message starts a fresh failover budget.
  ctx.on('agent/inbox/claimed', () => { switches = 0 })

  ctx.on('agent/request-error', async ({ agent, provider, failure, signal }, next) => {
    if (provider !== PROVIDER) return next()
    if (signal?.aborted) return next()
    if (!TRIGGER_CODES.has(lower(failure?.code))) return next()

    // Stage 1: let the other OpenDesign account cover this failure.
    if (switches < MAX_ACCOUNT_SWITCHES_PER_TURN) {
      try {
        const [active, ...sources] = await Promise.all([
          ctx.credentials.resolve(ACTIVE_REF),
          ...SOURCE_REFS.map(ref => ctx.credentials.resolve(ref)),
        ])
        const activeValue = active?.value
        const candidates = sources
          .map(source => source?.value)
          .filter(value => typeof value === 'string' && value.length > 0)
        if (typeof activeValue !== 'string' || candidates.length === 0) return next()

        const current = candidates.indexOf(activeValue)
        const target = current === -1
          ? candidates[0]
          : candidates[(current + 1) % candidates.length]
        if (target !== activeValue) {
          await ctx.credentials.set(ACTIVE_REF, target)
          switches += 1
          ctx.logger?.info?.('[opendesign-failover] switched account after ' + failure.code)
          return { kind: 'retry' }
        }
      } catch (error) {
        // Credential I/O is best-effort: never turn a provider failure into a
        // hard plugin error. Delegate so the normal failure path still runs.
        ctx.logger?.warn?.('[opendesign-failover] switch failed: '
          + (error?.message ?? String(error)))
        return next()
      }
    }

    // Stage 2: both accounts are exhausted → continue on hy4-flash (high).
    try {
      agent.model.select(FALLBACK)
      const resume = () => {
        try {
          agent.followup(retryMessage())
        } catch (error) {
          ctx.logger?.warn?.('[opendesign-failover] fallback follow-up failed: '
            + (error?.message ?? String(error)))
        }
      }
      // followup() during the running errored driver does not wake it; wait for
      // the driver to become idle, then queue the retry from a fresh turn.
      agent.whenIdle().then(resume, resume)
      ctx.logger?.info?.('[opendesign-failover] switched to hy4-flash (high) after ' + failure.code)
      return undefined
    } catch (error) {
      ctx.logger?.warn?.('[opendesign-failover] fallback failed: '
        + (error?.message ?? String(error)))
      return next()
    }
  })
}
