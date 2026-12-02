import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createHi3DTask,
  downloadHi3DModel,
  forgetHi3DCredentials,
  getHi3DAccessToken,
  getStoredHi3DCredentials,
  Hi3DTaskFailedError,
  pollHi3DTask,
  saveHi3DCredentials,
} from './hi3dService'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Hi3D credential storage', () => {
  it('restores an explicitly saved key pair and removes it on request', () => {
    const stored = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => stored.delete(key),
    })

    expect(getStoredHi3DCredentials()).toBeNull()
    expect(() => saveHi3DCredentials('access', ' ')).toThrow('duas chaves')
    saveHi3DCredentials(' access ', ' secret ')
    expect(getStoredHi3DCredentials()).toEqual({ accessKey: 'access', secretKey: 'secret' })
    forgetHi3DCredentials()
    expect(getStoredHi3DCredentials()).toBeNull()
  })

  it('treats corrupted browser data as empty', () => {
    vi.stubGlobal('localStorage', { getItem: () => 'invalid-json' })
    expect(getStoredHi3DCredentials()).toBeNull()
  })
})

describe('Hi3D image generation', () => {
  it('exchanges the two user credentials and uploads a multipart GLB generation task', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ code: 200, data: { accessToken: 'provider-token' } }))
      .mockResolvedValueOnce(Response.json({ code: 200, data: { task_id: 'task-123' } }))
    vi.stubGlobal('fetch', fetchMock)
    const signal = new AbortController().signal

    const token = await getHi3DAccessToken('access', 'secret', signal)
    const file = new File(['image'], 'chair.png', { type: 'image/png' })
    await expect(createHi3DTask(file, token, signal)).resolves.toBe('task-123')

    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/hi3d/auth/token', expect.objectContaining({
      method: 'POST', headers: { Authorization: `Basic ${btoa('access:secret')}`, 'Content-Type': 'application/json' },
    }))
    const [url, request] = fetchMock.mock.calls[1]
    const form = request?.body as FormData
    expect(url).toBe('/api/hi3d/submit-task')
    expect(request?.headers).toEqual({ Authorization: 'Bearer provider-token' })
    expect(form.get('images')).toBe(file)
    expect(form.get('format')).toBe('2')
    expect(form.get('request_type')).toBe('3')
    expect(form.get('model')).toBe('hi3dv3.0')
  })

  it('polls one task ID until success and downloads the signed GLB without auth headers', async () => {
    vi.useFakeTimers()
    const resultUrl = 'https://hitem3dstatic.zaohaowu.net/models/chair.glb?signature=test%2Bvalue'
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ code: 200, data: { state: 'processing' } }))
      .mockResolvedValueOnce(Response.json({ code: '200', data: { state: 'success', url: resultUrl } }))
      .mockResolvedValueOnce(new Response('glTF'))
    vi.stubGlobal('fetch', fetchMock)
    const status = vi.fn()
    const signal = new AbortController().signal

    const resultPromise = pollHi3DTask('task.x/123', 'token', status, signal)
    await vi.advanceTimersByTimeAsync(5000)
    const result = await resultPromise
    const file = await downloadHi3DModel(result.modelUrl, 'cadeira', signal)

    expect(status).toHaveBeenCalledWith('A Hi3D está gerando o modelo...')
    expect(fetchMock.mock.calls.slice(0, 2).map(([url]) => url)).toEqual([
      '/api/hi3d/query-task?task_id=task.x%2F123', '/api/hi3d/query-task?task_id=task.x%2F123',
    ])
    expect(fetchMock).toHaveBeenLastCalledWith('/api/hi3d/model-file/models/chair.glb?signature=test%2Bvalue', {
      signal, credentials: 'omit', cache: 'no-store',
    })
    expect(file.name).toBe('cadeira.glb')
  })

  it('reports provider errors and rejects invalid image or model content', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ code: 40010000, msg: 'client credentials are invalid' }))
      .mockResolvedValueOnce(Response.json({ code: 200, data: { state: 'failed' } }))
      .mockResolvedValueOnce(new Response('<html>'))
    vi.stubGlobal('fetch', fetchMock)
    const signal = new AbortController().signal

    await expect(createHi3DTask(new File(['image'], 'chair.gif', { type: 'image/gif' }), 'token', signal))
      .rejects.toThrow('PNG, JPG ou WebP')
    expect(fetchMock).not.toHaveBeenCalled()
    await expect(getHi3DAccessToken('access', 'secret', signal)).rejects.toThrow('40010000')
    await expect(pollHi3DTask('task-123', 'token', vi.fn(), signal)).rejects.toBeInstanceOf(Hi3DTaskFailedError)
    await expect(downloadHi3DModel('https://hitem3dstatic.zaohaowu.net/chair.glb', 'cadeira', signal))
      .rejects.toThrow('GLB válido')
  })
})
