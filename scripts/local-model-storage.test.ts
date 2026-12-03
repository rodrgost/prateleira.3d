import type { IncomingMessage, ServerResponse } from 'node:http'
import { mkdtemp, readFile, readdir, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import type { ViteDevServer } from 'vite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { localModelStorage } from './local-model-storage.mjs'

type Middleware = (req: IncomingMessage, res: ServerResponse, next: () => void) => void

describe('default model folder on the local server', () => {
  let fixture: string
  let directory: string

  beforeEach(async () => {
    fixture = await mkdtemp(join(tmpdir(), 'prateleira-storage-test-'))
    directory = join(fixture, 'prateleira.3d')
  })

  afterEach(async () => {
    await rm(fixture, { recursive: true, force: true })
  })

  function middleware(host?: string) {
    let handler: Middleware | undefined
    const plugin = localModelStorage(directory)
    const configure = plugin.configureServer
    if (typeof configure !== 'function') throw new Error('Expected a Vite middleware hook')
    configure({
      config: { server: { host } },
      middlewares: { use: (callback: Middleware) => { handler = callback } },
    } as unknown as ViteDevServer)
    return handler
  }

  function put(handler: Middleware, name: string, contents: string, origin = 'http://localhost:5173', method = 'PUT') {
    const body = Buffer.from(contents)
    const req = Object.assign(Readable.from([body]), {
      url: '/api/local-models/' + name,
      method,
      headers: {
        host: 'localhost:5173',
        origin,
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/octet-stream',
        'content-length': String(body.length),
      },
      socket: { localPort: 5173, remoteAddress: '127.0.0.1' },
    }) as unknown as IncomingMessage
    return new Promise<number>((resolve, reject) => {
      const res = {
        writeHead: (status: number) => ({ end: () => resolve(status) }),
      } as unknown as ServerResponse
      handler(req, res, () => reject(new Error('Route was not handled')))
    })
  }

  it('creates the folder only on a valid write and stores or replaces the model file', async () => {
    const handler = middleware()!
    await expect(stat(directory)).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(put(handler, 'chair.glb', 'first')).resolves.toBe(204)
    await expect(put(handler, 'chair.glb', 'second')).resolves.toBe(204)
    expect(await readFile(join(directory, 'chair.glb'), 'utf8')).toBe('second')
    expect(await readdir(directory)).toEqual(['chair.glb'])
  })

  it('reports the actual folder, total bytes and model count without creating it', async () => {
    const handler = middleware()!
    async function summary() {
      const req = {
        url: '/api/local-models/', method: 'GET',
        headers: { host: 'localhost:5173', origin: 'http://localhost:5173', 'sec-fetch-site': 'same-origin' },
        socket: { localPort: 5173, remoteAddress: '127.0.0.1' },
      } as unknown as IncomingMessage
      return new Promise((resolve, reject) => {
        const res = { writeHead: (status: number) => ({ end: (body: string) => {
          if (status !== 200) return reject(new Error(`Status ${status}`))
          resolve(JSON.parse(body))
        } }) } as unknown as ServerResponse
        handler(req, res, () => reject(new Error('Route was not handled')))
      })
    }
    expect(await summary()).toEqual({ path: directory, sizeBytes: 0, modelCount: 0 })
    await expect(stat(directory)).rejects.toMatchObject({ code: 'ENOENT' })
    await put(handler, 'chair.glb', 'chair')
    await put(handler, 'table.gltf', 'table')
    expect(await summary()).toEqual({ path: directory, sizeBytes: 10, modelCount: 2 })
    await put(handler, 'chair.glb', '', undefined, 'DELETE')
    expect(await summary()).toEqual({ path: directory, sizeBytes: 5, modelCount: 1 })
    await expect(put(handler, '', '', 'http://other.example', 'GET')).resolves.toBe(403)
  })

  it('replaces config.json atomically and rejects arbitrary JSON filenames and deletion', async () => {
    const handler = middleware()!
    await expect(put(handler, 'config.json', '{"version":1}')).resolves.toBe(204)
    await expect(put(handler, 'config.json', '{"version":1,"models":[]}')).resolves.toBe(204)
    expect(await readFile(join(directory, 'config.json'), 'utf8')).toBe('{"version":1,"models":[]}')
    expect(await readdir(directory)).toEqual(['config.json'])
    await expect(put(handler, 'other.json', '{}')).resolves.toBe(400)
    await expect(put(handler, 'config.json', '', undefined, 'DELETE')).resolves.toBe(400)
  })

  it('rejects other origins and unsafe filenames before creating the directory', async () => {
    const handler = middleware()!
    await expect(put(handler, 'chair.glb', 'model', 'http://other.example')).resolves.toBe(403)
    await expect(put(handler, '../chair.glb', 'model')).resolves.toBe(400)
    await expect(put(handler, 'nul.glb', 'model')).resolves.toBe(400)
    await expect(stat(directory)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(middleware('0.0.0.0')).toBeUndefined()
  })

  it('deletes only the requested model and accepts repeated deletion', async () => {
    const handler = middleware()!
    await expect(put(handler, 'missing.glb', '', undefined, 'DELETE')).resolves.toBe(204)
    await expect(stat(directory)).rejects.toMatchObject({ code: 'ENOENT' })
    await put(handler, 'chair.glb', 'chair')
    await put(handler, 'table.glb', 'table')
    await expect(put(handler, 'chair.glb', '', undefined, 'DELETE')).resolves.toBe(204)
    await expect(put(handler, 'chair.glb', '', undefined, 'DELETE')).resolves.toBe(204)
    expect(await readdir(directory)).toEqual(['table.glb'])
    expect(await readFile(join(directory, 'table.glb'), 'utf8')).toBe('table')
  })

  it('rejects unsafe deletion requests and leaves the model in place', async () => {
    const handler = middleware()!
    await put(handler, 'chair.glb', 'chair')
    await expect(put(handler, 'chair.glb', '', 'http://other.example', 'DELETE')).resolves.toBe(403)
    await expect(put(handler, '../chair.glb', '', undefined, 'DELETE')).resolves.toBe(400)
    await expect(put(handler, 'chair.glb', '', undefined, 'POST')).resolves.toBe(400)
    expect(await readFile(join(directory, 'chair.glb'), 'utf8')).toBe('chair')
  })
})
