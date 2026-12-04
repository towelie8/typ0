/**
 * Startet die API als HTTP-Server. Konfiguration über Umgebungsvariablen:
 * `PORT` (8090), `HOST` (127.0.0.1), `TYP0_DB` (Pfad der SQLite-Datei, `:memory:` für Tests),
 * `TYP0_DISABLE_RATE_LIMIT=1` (nur für E2E-Tests).
 * Gedacht für den Betrieb hinter nginx, das `X-Real-IP` und `X-Forwarded-Proto` setzt.
 */
import { createServer } from 'node:http'
import { createApp } from './app'
import { openDb } from './db'

/** Größte Anfrage ist ein Durchlauf mit allen Anschlägen; das sind wenige Kilobyte. */
const MAX_BODY_BYTES = 256 * 1024

const port = Number(process.env.PORT ?? 8090)
const host = process.env.HOST ?? '127.0.0.1'
const db = openDb(process.env.TYP0_DB ?? 'typ0.sqlite')
const app = createApp({ db, rateLimit: process.env.TYP0_DISABLE_RATE_LIMIT !== '1' })

const server = createServer(async (req, res) => {
  try {
    const chunks: Buffer[] = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        res.writeHead(413, { connection: 'close' }).end()
        return
      }
      chunks.push(chunk)
    }
    const headers = new Headers()
    for (const [name, value] of Object.entries(req.headers)) {
      if (typeof value === 'string') headers.set(name, value)
    }
    const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
    const request = new Request(`http://${req.headers.host ?? 'localhost'}${req.url}`, {
      method: req.method,
      headers,
      body: hasBody ? Buffer.concat(chunks) : undefined,
    })
    const realIp = req.headers['x-real-ip']
    const ip = (typeof realIp === 'string' ? realIp : req.socket.remoteAddress) ?? 'unknown'

    const response = await app(request, ip)
    response.headers.forEach((value, name) => res.setHeader(name, value))
    res.writeHead(response.status).end(Buffer.from(await response.arrayBuffer()))
  } catch (error) {
    // Etwa ein unlesbarer Host-Header oder eine unbekannte Methode.
    console.error(error)
    if (!res.headersSent) res.writeHead(400)
    res.end()
  }
})

server.listen(port, host, () => console.log(`typ0-API hört auf http://${host}:${port}`))

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => {
      db.close()
      process.exit(0)
    })
    server.closeAllConnections()
  })
}
