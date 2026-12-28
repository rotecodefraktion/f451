/** Entry point of the f451 MCP service: reads the environment and starts `app.ts`. */

import { buildApp } from './app.js'

const PORT = Number(process.env.PORT ?? 3002)
const HOST = process.env.HOST ?? '0.0.0.0'

/** Same reading as in apps/api/src/server.ts: `true`, a hop count, or no trusted proxy. */
function readTrustProxy(value: string | undefined): boolean | number | undefined {
  if (!value) return undefined
  if (value === 'true') return true
  const hops = Number(value)
  return Number.isFinite(hops) ? hops : undefined
}

/** Unset or not a positive number → the default of `app.ts`. */
function readRateLimitMax(value: string | undefined): number | undefined {
  const max = Number(value)
  return max > 0 ? max : undefined
}

const app = await buildApp({
  trustProxy: readTrustProxy(process.env.F451_TRUST_PROXY),
  rateLimitMax: readRateLimitMax(process.env.F451_RATE_LIMIT_MCP_MAX),
})

try {
  await app.listen({ port: PORT, host: HOST })
  app.log.info({ apiUrl: process.env.F451_API_URL ?? 'http://api:3001' }, 'f451-MCP-Server bereit')
} catch (error) {
  app.log.error(error, 'f451-MCP-Server konnte nicht starten')
  process.exit(1)
}
