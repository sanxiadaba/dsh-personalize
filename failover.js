/**
 * OpenDesign quota failover.
 *
 * When a model request on the `opendesign` route fails because the active
 * account is out of quota (or its key became invalid), this plugin points the
 * active credential ref at the other account's key and asks the agent loop to
 * retry the failed step in the same turn. The retry re-resolves the credential
 * through the harness credential seam, so it reaches the other account with
 * no user-visible error.
 *
 * The two account keys live in immutable source refs; only the active pointer
 * ref is ever written. A failure part-way through cannot lose a key.
 */

export const name = 'opendesign-failover'
export const inject = ['credentials']

const PROVIDER = 'opendesign'
/** Pointer ref used by the provider route's apiKeyEnv. */
const ACTIVE_REF = 'OPENDESIGN_API_KEY'
/** Immutable source refs holding the two account keys. */
const SOURCE_REFS = ['OPENDESIGN_KEY_A', 'OPENDESIGN_KEY_B']
const TRIGGER_CODES = new Set(['quota', 'account_quota', 'invalid_credential'])
const MAX_SWITCHES_PER_TURN = 1

function lower(value) {
  return typeof value === 'string' ? value.toLowerCase() : ''
}

export function apply(ctx) {
  let switches = 0

  // A new user message starts a fresh failover budget.
  ctx.on('agent/inbox/claimed', () => { switches = 0 })

  ctx.on('agent/request-error', async ({ provider, failure, signal }, next) => {
    if (provider !== PROVIDER) return next()
    if (signal?.aborted) return next()
    if (!TRIGGER_CODES.has(lower(failure?.code))) return next()
    if (switches >= MAX_SWITCHES_PER_TURN) return next()

    try {
      const [active, sourceA, sourceB] = await Promise.all([
        ctx.credentials.resolve(ACTIVE_REF),
        ctx.credentials.resolve(SOURCE_REFS[0]),
        ctx.credentials.resolve(SOURCE_REFS[1]),
      ])
      const activeValue = active?.value
      const valueA = sourceA?.value
      const valueB = sourceB?.value
      if (typeof activeValue !== 'string'
        || typeof valueA !== 'string'
        || typeof valueB !== 'string') return next()
      if (valueA.length === 0 || valueB.length === 0) return next()

      const target = activeValue === valueA ? valueB : valueA
      if (target === activeValue) return next()

      await ctx.credentials.set(ACTIVE_REF, target)
      switches += 1
      ctx.logger?.info?.('[opendesign-failover] switched account after ' + failure.code)
      return { kind: 'retry' }
    } catch (error) {
      // Credential I/O is best-effort: never turn a provider failure into a
      // hard plugin error. Delegate so the normal failure path still runs.
      ctx.logger?.warn?.('[opendesign-failover] switch failed: '
        + (error?.message ?? String(error)))
      return next()
    }
  })
}
