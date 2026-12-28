import { describe, expect, it } from 'vitest'
import { buildApp } from '../src/app.js'

const post = (app: Awaited<ReturnType<typeof buildApp>>, forwardedFor?: string) =>
  app.inject({ method: 'POST', url: '/mcp', headers: forwardedFor ? { 'x-forwarded-for': forwardedFor } : {} })

describe('rate limit of the MCP service', () => {
  it('answers 429 after the limit, but never for the health check', async () => {
    const app = await buildApp({ rateLimitMax: 2, logger: false })
    expect((await post(app)).statusCode).toBe(401)
    expect((await post(app)).statusCode).toBe(401)
    const limited = await post(app)
    expect(limited.statusCode).toBe(429)
    expect(limited.headers['retry-after']).toBeDefined()
    for (let i = 0; i < 5; i++) expect((await app.inject('/healthz')).statusCode).toBe(200)
    await app.close()
  })

  it('counts per client behind a trusted proxy, by the hop the proxy added', async () => {
    const app = await buildApp({ rateLimitMax: 1, trustProxy: 1, logger: false })
    expect((await post(app, '192.0.2.1')).statusCode).toBe(401)
    expect((await post(app, '192.0.2.2')).statusCode).toBe(401)
    // A forged left entry does not give a fresh counter.
    expect((await post(app, '198.51.100.9, 192.0.2.1')).statusCode).toBe(429)
    await app.close()
  })

  it('ignores X-Forwarded-For without a trusted proxy', async () => {
    const app = await buildApp({ rateLimitMax: 1, logger: false })
    expect((await post(app, '192.0.2.1')).statusCode).toBe(401)
    expect((await post(app, '192.0.2.2')).statusCode).toBe(429)
    await app.close()
  })
})
