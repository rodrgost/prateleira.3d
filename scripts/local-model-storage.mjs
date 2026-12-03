import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { lstat, mkdir, readdir, rename, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'

const modelRoute = '/api/local-models/'
const maxModelSize = 250 * 1024 * 1024
const loopbackHosts = ['localhost', '127.0.0.1', '::1']
const windowsDeviceName = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])\./i

function isSameOriginLocalRequest(req) {
  const { localPort, remoteAddress } = req.socket
  const port = localPort === 80 ? '' : `:${localPort}`
  const hosts = ['localhost', '127.0.0.1', '[::1]'].map((host) => host + port)
  const host = req.headers.host
  return Boolean(
    localPort && remoteAddress && [...loopbackHosts, '::ffff:127.0.0.1'].includes(remoteAddress)
    && host && hosts.includes(host)
    && (req.headers.origin === `http://${host}` || (req.method === 'GET' && !req.headers.origin))
    && req.headers['sec-fetch-site'] === 'same-origin',
  )
}

/** @returns {import('vite').Plugin} */
export function localModelStorage(directory = join(homedir(), 'prateleira.3d')) {
  return {
    name: 'prateleira-local-model-storage',
    apply: 'serve',
    configureServer(server) {
      const host = server.config.server.host
      if (host && (typeof host !== 'string' || !loopbackHosts.includes(host))) return

      server.middlewares.use((req, res, next) => {
        if (!req.url?.startsWith(modelRoute)) return next()
        void storeLocalModel(req, res, req.url.slice(modelRoute.length), directory)
      })
    },
  }
}

async function storeLocalModel(req, res, name, directory) {
  if (!isSameOriginLocalRequest(req)) {
    res.writeHead(403).end()
    return
  }
  if (req.method === 'GET' && name === '') {
    try {
      let sizeBytes = 0
      let modelCount = 0
      const entries = await readdir(directory, { withFileTypes: true }).catch((error) => {
        if (error.code === 'ENOENT') return []
        throw error
      })
      for (const entry of entries) {
        if (!entry.isFile()) continue
        const info = await lstat(join(directory, entry.name))
        sizeBytes += info.size
        if (/\.(glb|gltf)$/i.test(entry.name)) modelCount++
      }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        .end(JSON.stringify({ path: directory, sizeBytes, modelCount }))
    } catch {
      res.writeHead(500).end()
    }
    return
  }
  if (!['PUT', 'DELETE'].includes(req.method) || !(name === 'config.json' && req.method === 'PUT' || /^[a-zA-Z0-9_-]{1,128}\.(glb|gltf)$/.test(name)) || windowsDeviceName.test(name)) {
    res.writeHead(400).end()
    return
  }
  if (req.method === 'DELETE') {
    try {
      // No recursive removal: this endpoint can only remove an individual model.
      await rm(join(directory, name), { force: true })
      res.writeHead(204).end()
    } catch (error) {
      console.warn('Falha ao excluir modelo da pasta padrão:', error)
      res.writeHead(500).end()
    }
    return
  }
  const size = Number(req.headers['content-length'])
  if (req.headers['content-type'] !== 'application/octet-stream' || !Number.isSafeInteger(size) || size <= 0 || size > maxModelSize) {
    res.writeHead(400).end()
    return
  }

  const tempFile = join(directory, `.${randomUUID()}.tmp`)
  try {
    await mkdir(directory, { recursive: true })
    if (!(await lstat(directory)).isDirectory()) {
      res.writeHead(409).end()
      return
    }
    await pipeline(req, createWriteStream(tempFile, { flags: 'wx' }))
    await rename(tempFile, join(directory, name))
    res.writeHead(204).end()
  } catch (error) {
    await rm(tempFile, { force: true }).catch(() => undefined)
    console.warn('Falha ao salvar modelo na pasta padrão:', error)
    if (!res.destroyed) res.writeHead(500).end()
  }
}
