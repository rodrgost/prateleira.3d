import { validateModelFile } from '../../domain/fileValidation'
import { AI_PROVIDERS, type AiProvider, type AiCredentials } from './aiCredentials'
import { createHi3DTask, downloadHi3DModel, getHi3DAccessToken, getHi3DImageError, Hi3DTaskFailedError, pollHi3DTask, type Hi3DTaskResult } from './hi3dService'

export { Hi3DTaskFailedError as AiTaskFailedError }

export function getAiImageError(file: File, provider: AiProvider) {
  if (provider === 'tripo' && !['image/png', 'image/jpeg', 'image/jpg'].includes(file.type)) return 'Selecione uma imagem PNG ou JPG para a Tripo.'
  return getHi3DImageError(file)?.replace('da Hi3D', `da ${AI_PROVIDERS[provider]}`)
}

export async function authenticateProvider(provider: AiProvider, credentials: AiCredentials, signal: AbortSignal) {
  return provider === 'hi3d' ? getHi3DAccessToken(credentials.accessKey, credentials.secretKey, signal) : credentials.accessKey
}

interface Task {
  task_id?: string; file_token?: string; status?: string; progress?: number
  model_urls?: { glb?: string }; thumbnail_url?: string
  output?: { model_url?: string; rendered_image_url?: string }
  task_error?: { message?: string }; error?: { message?: string }; error_message?: string
}

async function request(provider: 'meshy' | 'tripo', path: string, token: string, signal: AbortSignal, body?: BodyInit): Promise<Task & { result?: string }> {
  const response = await fetch(`/api/${provider}${path}`, {
    method: body ? 'POST' : 'GET', signal, credentials: 'omit', cache: 'no-store', redirect: 'error',
    headers: { Authorization: `Bearer ${token}`, ...(typeof body === 'string' ? { 'Content-Type': 'application/json' } : {}) }, body,
  })
  const payload = await response.json().catch(() => null)
  if (!response.ok || !payload || (provider === 'tripo' && payload.code !== 0)) {
    throw new Error(`Falha na ${AI_PROVIDERS[provider]} (${payload?.code ?? response.status}): ${payload?.message || payload?.msg || 'resposta inválida.'}`)
  }
  return provider === 'tripo' ? payload.data ?? {} : payload
}

async function dataUrl(file: File, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted()
  const bytes = new Uint8Array(await file.arrayBuffer())
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += 32768) chunks.push(String.fromCharCode(...bytes.subarray(i, i + 32768)))
  signal.throwIfAborted()
  return `data:${file.type};base64,${btoa(chunks.join(''))}`
}

export async function createAiTask(provider: AiProvider, file: File, token: string, signal: AbortSignal): Promise<string> {
  const error = getAiImageError(file, provider)
  if (error) throw new Error(error)
  if (provider === 'hi3d') return createHi3DTask(file, token, signal)
  let task: Task & { result?: string }
  if (provider === 'meshy') {
    task = await request(provider, '/image-to-3d', token, signal, JSON.stringify({ image_url: await dataUrl(file, signal), ai_model: 'meshy-7.1', should_texture: true, target_formats: ['glb'] }))
  } else {
    const form = new FormData()
    form.append('file', file)
    const uploaded = await request(provider, '/files', token, signal, form)
    if (!uploaded.file_token) throw new Error('A Tripo não retornou o identificador da imagem.')
    task = await request(provider, '/generation/image-to-model', token, signal, JSON.stringify({ input: uploaded.file_token, model: 'v3.1-20260211', texture: true, pbr: true }))
  }
  const id = provider === 'meshy' ? task.result : task.task_id
  if (!id) throw new Error(`A ${AI_PROVIDERS[provider]} não retornou o identificador da tarefa.`)
  return id
}

function wait(signal: AbortSignal) {
  signal.throwIfAborted()
  return new Promise<void>((resolve, reject) => {
    const abort = () => { clearTimeout(timer); reject(signal.reason) }
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, 5000)
    signal.addEventListener('abort', abort, { once: true })
  })
}

export async function pollAiTask(provider: AiProvider, id: string, token: string, onStatus: (status: string) => void, signal: AbortSignal): Promise<Hi3DTaskResult> {
  if (provider === 'hi3d') return pollHi3DTask(id, token, onStatus, signal)
  for (let i = 0; i < 120; i++) {
    signal.throwIfAborted()
    const task = await request(provider, `${provider === 'meshy' ? '/image-to-3d/' : '/tasks/'}${encodeURIComponent(id)}`, token, signal)
    const status = task.status?.toLowerCase()
    if (status === 'succeeded' || status === 'success') {
      const modelUrl = provider === 'meshy' ? task.model_urls?.glb : task.output?.model_url
      if (!modelUrl) throw new Error(`A ${AI_PROVIDERS[provider]} concluiu sem retornar o GLB.`)
      return { modelUrl, thumbnailUrl: task.thumbnail_url ?? task.output?.rendered_image_url }
    }
    if (['failed', 'canceled', 'cancelled', 'banned', 'expired'].includes(status ?? '')) {
      throw new Hi3DTaskFailedError(`A tarefa na ${AI_PROVIDERS[provider]} terminou: ${status}. ${task.task_error?.message ?? task.error_message ?? task.error?.message ?? ''}`)
    }
    if (!['pending', 'queued', 'running', 'processing', 'in_progress'].includes(status ?? '')) throw new Error('Estado de tarefa desconhecido.')
    onStatus(`A ${AI_PROVIDERS[provider]} está gerando o modelo${typeof task.progress === 'number' ? ` (${task.progress}%)` : ''}...`)
    if (i < 119) await wait(signal)
  }
  throw new Error('A geração ainda não terminou. Use Retomar consulta para consultar a mesma tarefa.')
}

export async function downloadAiModel(provider: AiProvider, resultUrl: string, name: string, signal: AbortSignal) {
  if (provider === 'hi3d') return downloadHi3DModel(resultUrl, name, signal)
  const asset = new URL(resultUrl)
  if (asset.protocol !== 'https:' || asset.username || asset.password || asset.port) throw new Error('Endereço do modelo inválido.')
  const proxyHost = provider === 'meshy' ? 'assets.meshy.ai' : 'cdn.tripo3d.ai'
  const url = asset.hostname === proxyHost ? `/api/${provider}/model-file${asset.pathname}${asset.search}` : asset.href
  const response = await fetch(url, { signal, credentials: 'omit', cache: 'no-store' })
  if (!response.ok) throw new Error(`Falha ao baixar o modelo (${response.status}).`)
  const file = new File([await response.blob()], `${name}.glb`, { type: 'model/gltf-binary' })
  const validation = await validateModelFile(file)
  if (!validation.valid) throw new Error(validation.message)
  return file
}
