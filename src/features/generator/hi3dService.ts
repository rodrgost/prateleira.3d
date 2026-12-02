import { validateModelFile } from '../../domain/fileValidation'

const API = '/api/hi3d'
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp'])
const MAX_IMAGE_SIZE = 20 * 1024 * 1024
const MODEL_CDN = 'hitem3dstatic.zaohaowu.net'
const POLL_INTERVAL = 5000
const POLL_ATTEMPTS = 120
const CREDENTIALS_KEY = 'prateleira_hi3d_credentials'

interface Hi3DCredentials {
  accessKey: string
  secretKey: string
}

export function getStoredHi3DCredentials(): Hi3DCredentials | null {
  try {
    const value = localStorage.getItem(CREDENTIALS_KEY)
    if (!value) return null
    const parsed = JSON.parse(value)
    if (typeof parsed?.accessKey !== 'string' || typeof parsed.secretKey !== 'string') return null
    const accessKey = parsed.accessKey.trim()
    const secretKey = parsed.secretKey.trim()
    return accessKey && secretKey ? { accessKey, secretKey } : null
  } catch {
    return null
  }
}

export function saveHi3DCredentials(accessKey: string, secretKey: string): Hi3DCredentials {
  const credentials = { accessKey: accessKey.trim(), secretKey: secretKey.trim() }
  if (!credentials.accessKey || !credentials.secretKey) throw new Error('Preencha as duas chaves da Hi3D.')
  localStorage.setItem(CREDENTIALS_KEY, JSON.stringify(credentials))
  return credentials
}

export function forgetHi3DCredentials(): void {
  localStorage.removeItem(CREDENTIALS_KEY)
}

export interface Hi3DTaskResult {
  modelUrl: string
  thumbnailUrl?: string
}

export class Hi3DTaskFailedError extends Error {}

export function getHi3DImageError(file: File): string | undefined {
  if (!IMAGE_TYPES.has(file.type)) return 'Selecione uma imagem PNG, JPG ou WebP.'
  if (!file.size) return 'A imagem está vazia.'
  if (file.size > MAX_IMAGE_SIZE) return 'A imagem ultrapassa o limite de 20 MB da Hi3D.'
}

async function requestData<T>(path: string, action: string, init: RequestInit): Promise<T> {
  const response = await fetch(`${API}${path}`, { ...init, credentials: 'omit', cache: 'no-store', redirect: 'error' })
  const payload: { code?: number | string; data?: T; msg?: string; message?: string } | null =
    await response.json().catch(() => null)
  if (!response.ok || String(payload?.code) !== '200' || !payload?.data) {
    const detail = payload?.msg || payload?.message
    const code = payload?.code ?? response.status
    throw new Error(`${action} na Hi3D (${code})${detail ? `: ${detail}` : '.'}`)
  }
  return payload.data
}

export async function getHi3DAccessToken(accessKey: string, secretKey: string, signal: AbortSignal): Promise<string> {
  const credentials = btoa(`${accessKey.trim()}:${secretKey.trim()}`)
  const auth = await requestData<{ accessToken?: string }>('/auth/token', 'Falha ao autenticar', {
    method: 'POST',
    headers: { Authorization: `Basic ${credentials}`, 'Content-Type': 'application/json' },
    signal,
  })
  if (!auth.accessToken) throw new Error('A Hi3D não retornou o token de acesso.')
  return auth.accessToken
}

export async function createHi3DTask(file: File, token: string, signal: AbortSignal): Promise<string> {
  const imageError = getHi3DImageError(file)
  if (imageError) throw new Error(imageError)

  const body = new FormData()
  body.append('images', file)
  body.append('request_type', '3')
  body.append('model', 'hi3dv3.0')
  body.append('resolution', '2048quality')
  body.append('format', '2')
  body.append('pbr', '1')
  const task = await requestData<{ task_id?: string }>('/submit-task', 'Falha ao enviar a imagem', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body,
    signal,
  })
  if (!task.task_id) throw new Error('A Hi3D não retornou o identificador da tarefa.')
  return task.task_id
}

function waitForNextQuery(signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, POLL_INTERVAL)
    function abort() {
      clearTimeout(timer)
      reject(signal.reason)
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

export async function pollHi3DTask(
  taskId: string,
  token: string,
  onStatus: (status: string) => void,
  signal: AbortSignal,
): Promise<Hi3DTaskResult> {
  const params = new URLSearchParams({ task_id: taskId })
  for (let attempt = 0; attempt < POLL_ATTEMPTS; attempt++) {
    signal.throwIfAborted()
    const task = await requestData<{ state: string; url?: string; cover_url?: string }>(
      `/query-task?${params}`, 'Falha ao consultar a tarefa', {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      },
    )
    switch (task.state) {
      case 'success':
        if (!task.url) throw new Error('A Hi3D concluiu a tarefa sem retornar o arquivo GLB.')
        return { modelUrl: task.url, thumbnailUrl: task.cover_url }
      case 'failed':
        throw new Hi3DTaskFailedError(`A Hi3D informou que a tarefa ${taskId} falhou.`)
      case 'created':
      case 'queueing':
        onStatus('Aguardando na fila da Hi3D...')
        break
      case 'processing':
        onStatus('A Hi3D está gerando o modelo...')
        break
      default:
        throw new Error('A Hi3D retornou um estado de tarefa desconhecido.')
    }
    if (attempt + 1 < POLL_ATTEMPTS) await waitForNextQuery(signal)
  }
  throw new Error('A Hi3D ainda não concluiu a tarefa. Use Retomar consulta para verificar o mesmo modelo.')
}

export async function downloadHi3DModel(resultUrl: string, name: string, signal: AbortSignal): Promise<File> {
  const asset = new URL(resultUrl)
  if (asset.protocol !== 'https:' || asset.username || asset.password || asset.port) {
    throw new Error('A Hi3D retornou um endereço de download inválido.')
  }
  const url = asset.hostname === MODEL_CDN ? `${API}/model-file${asset.pathname}${asset.search}` : asset.href
  const response = await fetch(url, { signal, credentials: 'omit', cache: 'no-store' })
  if (!response.ok) throw new Error(`Falha ao baixar o modelo da Hi3D (${response.status}).`)
  const file = new File([await response.blob()], `${name}.glb`, { type: 'model/gltf-binary' })
  const validation = await validateModelFile(file)
  if (!validation.valid) throw new Error(validation.message)
  return file
}
