import { forgetHi3DCredentials, getStoredHi3DCredentials, saveHi3DCredentials } from './hi3dService'

export const AI_PROVIDERS = { hi3d: 'Hi3D', meshy: 'Meshy', tripo: 'Tripo' } as const
export type AiProvider = keyof typeof AI_PROVIDERS
export interface AiCredentials { accessKey: string; secretKey: string }

export function getAiCredentials(provider: AiProvider): AiCredentials | null {
  if (provider === 'hi3d') return getStoredHi3DCredentials()
  try {
    const key = localStorage.getItem(`prateleira_${provider}_api_key`)?.trim()
    return key ? { accessKey: key, secretKey: '' } : null
  } catch { return null }
}

export function saveAiCredentials(provider: AiProvider, credentials: AiCredentials) {
  if (provider === 'hi3d') return saveHi3DCredentials(credentials.accessKey, credentials.secretKey)
  if (!credentials.accessKey.trim()) throw new Error('Preencha a API Key.')
  localStorage.setItem(`prateleira_${provider}_api_key`, credentials.accessKey.trim())
}

export function forgetAiCredentials(provider: AiProvider) {
  if (provider === 'hi3d') return forgetHi3DCredentials()
  localStorage.removeItem(`prateleira_${provider}_api_key`)
}
