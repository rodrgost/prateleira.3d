import { afterEach, describe, expect, it, vi } from 'vitest'
import { forgetAiCredentials, getAiCredentials, saveAiCredentials } from './aiCredentials'
import { AiTaskFailedError, createAiTask, downloadAiModel, pollAiTask } from './aiGenerationService'

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })
const signal = () => new AbortController().signal
const image = () => new File(['image'], 'chair.png', { type: 'image/png' })

describe('AI provider credentials', () => {
  it('preserves existing Hi3D credentials and saves/removes each provider independently', () => {
    const values = new Map([['prateleira_hi3d_credentials', JSON.stringify({ accessKey: 'old-access', secretKey: 'old-secret' })]])
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    })
    saveAiCredentials('meshy', { accessKey: ' meshy-key ', secretKey: '' })
    saveAiCredentials('tripo', { accessKey: 'tripo-key', secretKey: '' })
    forgetAiCredentials('meshy')
    expect(getAiCredentials('meshy')).toBeNull()
    expect(getAiCredentials('tripo')?.accessKey).toBe('tripo-key')
    expect(getAiCredentials('hi3d')).toEqual({ accessKey: 'old-access', secretKey: 'old-secret' })
  })
})

describe('Meshy generation', () => {
  it('sends a data URI only to Meshy, queries the task, and downloads the GLB without credentials', async () => {
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ result: 'mesh-task' }))
      .mockResolvedValueOnce(Response.json({ status: 'SUCCEEDED', model_urls: { glb: 'https://assets.meshy.ai/chair.glb?signature=x' } }))
      .mockResolvedValueOnce(new Response('glTF'))
    vi.stubGlobal('fetch', fetchMock)
    const abortSignal = signal()
    const id = await createAiTask('meshy', image(), 'mesh-key', abortSignal)
    const request = fetchMock.mock.calls[0]
    expect(request[0]).toBe('/api/meshy/image-to-3d')
    expect(JSON.parse(request[1]?.body as string)).toMatchObject({ image_url: 'data:image/png;base64,aW1hZ2U=', target_formats: ['glb'] })
    expect(request[1]?.headers).toMatchObject({ Authorization: 'Bearer mesh-key' })
    const result = await pollAiTask('meshy', id, 'mesh-key', vi.fn(), abortSignal)
    expect(fetchMock.mock.calls[1][0]).toBe('/api/meshy/image-to-3d/mesh-task')
    const file = await downloadAiModel('meshy', result.modelUrl, 'chair', abortSignal)
    expect(file.name).toBe('chair.glb')
    expect(fetchMock).toHaveBeenLastCalledWith('/api/meshy/model-file/chair.glb?signature=x', { signal: abortSignal, credentials: 'omit', cache: 'no-store' })
  })
})

describe('Tripo generation', () => {
  it('uploads the image before creating a task and polls the same task until completion', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ code: 0, data: { file_token: 'file-123' } }))
      .mockResolvedValueOnce(Response.json({ code: 0, data: { task_id: 'tripo-task' } }))
      .mockResolvedValueOnce(Response.json({ code: 0, data: { status: 'running', progress: 20 } }))
      .mockResolvedValueOnce(Response.json({ code: 0, data: { status: 'success', output: { model_url: 'https://cdn.tripo3d.ai/model.glb' } } }))
    vi.stubGlobal('fetch', fetchMock)
    const id = await createAiTask('tripo', image(), 'tripo-key', signal())
    expect(fetchMock.mock.calls[0][0]).toBe('/api/tripo/files')
    expect((fetchMock.mock.calls[0][1]?.body as FormData).get('file')).toBeInstanceOf(File)
    expect(JSON.parse(fetchMock.mock.calls[1][1]?.body as string)).toMatchObject({ input: 'file-123', texture: true, pbr: true })
    const pending = pollAiTask('tripo', id, 'tripo-key', vi.fn(), signal())
    await vi.advanceTimersByTimeAsync(5000)
    await expect(pending).resolves.toEqual({ modelUrl: 'https://cdn.tripo3d.ai/model.glb', thumbnailUrl: undefined })
    expect(fetchMock.mock.calls.slice(2).map(call => call[0])).toEqual(['/api/tripo/tasks/tripo-task', '/api/tripo/tasks/tripo-task'])
  })

  it('rejects unsupported images before sending requests and reports terminal failures', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ code: 0, data: { status: 'failed', error_message: 'Invalid image' } }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(createAiTask('tripo', new File(['image'], 'chair.webp', { type: 'image/webp' }), 'key', signal())).rejects.toThrow('PNG ou JPG')
    expect(fetchMock).not.toHaveBeenCalled()
    await expect(pollAiTask('tripo', 'task', 'key', vi.fn(), signal())).rejects.toBeInstanceOf(AiTaskFailedError)
  })

  it('aborts the polling delay without sending another request', async () => {
    vi.useFakeTimers()
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ code: 0, data: { status: 'queued' } }))
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    const pending = pollAiTask('tripo', 'task', 'key', vi.fn(), controller.signal)
    const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    await vi.advanceTimersByTimeAsync(0)
    controller.abort()
    await rejected
    await vi.advanceTimersByTimeAsync(5000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
