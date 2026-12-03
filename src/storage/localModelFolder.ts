import { shelfDatabase, type StoredModel } from './db'
import { isTauriEnvironment } from '../features/desktop-pet/desktopPetService'

type ModelsDirectory = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
}

const directoryKey = 'models'
const subfolderName = 'Prateleira 3D'
const writablePermission = { mode: 'readwrite' } as const

export interface LocalStorageSummary {
  path: string
  sizeBytes?: number
  modelCount?: number
  note?: string
}

export async function getLocalStorageSummary(): Promise<LocalStorageSummary> {
  const handle = await getLocalModelFolder()
  if (handle) {
    const path = `${handle.name}/${subfolderName}`
    if (await handle.queryPermission(writablePermission) !== 'granted') {
      return { path, note: 'Autorize a pasta nas configurações para consultar.' }
    }
    let directory: FileSystemDirectoryHandle
    try {
      directory = await handle.getDirectoryHandle(subfolderName)
    } catch (error) {
      if (error instanceof DOMException && error.name === 'NotFoundError') return { path, sizeBytes: 0, modelCount: 0 }
      throw error
    }
    let sizeBytes = 0
    let modelCount = 0
    const files = directory as FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemHandle> }
    for await (const entry of files.values()) {
      if (entry.kind !== 'file') continue
      const file = await (entry as FileSystemFileHandle).getFile()
      sizeBytes += file.size
      if (/\.(glb|gltf)$/i.test(file.name)) modelCount++
    }
    return { path, sizeBytes, modelCount }
  }
  if (isTauriEnvironment()) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<LocalStorageSummary>('get_system_models_storage')
  }
  if (canUseDefaultModelFolder()) {
    const response = await fetch('/api/local-models/', { cache: 'no-store' })
    if (!response.ok) throw new Error('Não foi possível consultar a pasta local.')
    return response.json()
  }
  const models = await shelfDatabase.models.toArray()
  return {
    path: 'Neste navegador · IndexedDB',
    sizeBytes: models.reduce((total, model) => total + (model.file?.size ?? 0) + (model.thumbnail?.size ?? 0), 0),
    modelCount: models.filter((model) => model.file).length,
    note: 'Selecione uma pasta nas configurações para manter cópias locais.',
  }
}

export function supportsLocalModelFolder(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window
    && typeof window.showDirectoryPicker === 'function'
}

export function canUseDefaultModelFolder(): boolean {
  const host = window.location?.hostname
  return import.meta.env.DEV && ['localhost', '127.0.0.1', '[::1]'].includes(host)
}

export async function getLocalModelFolder(): Promise<ModelsDirectory | undefined> {
  const entry = await shelfDatabase.localFolders.get(directoryKey)
  return entry?.handle as ModelsDirectory | undefined
}

export async function selectLocalModelFolder(): Promise<ModelsDirectory> {
  const pickerWindow: Window & {
    showDirectoryPicker?(options: { id: string; mode: 'readwrite' }): Promise<ModelsDirectory>
  } = window
  if (!pickerWindow.showDirectoryPicker) throw new Error('Seletor de pasta indisponível.')
  const handle = await pickerWindow.showDirectoryPicker({ id: 'prateleira-modelos', ...writablePermission })
  await withFolderWriteLock(() => shelfDatabase.localFolders.put({ id: directoryKey, handle }))
  return handle
}

export async function authorizeLocalModelFolder(handle: ModelsDirectory): Promise<boolean> {
  return (await handle.requestPermission(writablePermission)) === 'granted'
}

export async function unsetLocalModelFolder(): Promise<void> {
  await withFolderWriteLock(() => shelfDatabase.localFolders.delete(directoryKey))
}

async function writeModel(directory: FileSystemDirectoryHandle, model: StoredModel, blob: Blob): Promise<void> {
  const file = await directory.getFileHandle(`${model.id}.${model.format}`, { create: true })
  const stream = await file.createWritable()
  try {
    await stream.write(blob)
    await stream.close()
  } catch (error) {
    await stream.abort().catch(() => undefined)
    throw error
  }
}

async function modelsDirectory(handle: FileSystemDirectoryHandle, create = true): Promise<FileSystemDirectoryHandle> {
  return handle.name === subfolderName ? handle : handle.getDirectoryHandle(subfolderName, { create })
}

async function withFolderWriteLock<T>(write: () => Promise<T>): Promise<T> {
  return navigator.locks ? await navigator.locks.request('prateleira-model-folder', write) : write()
}

export async function copyModelToLocalFolder(modelId: string, options: { useDefaultFolder?: boolean } = {}): Promise<boolean> {
  if (!supportsLocalModelFolder() && !options.useDefaultFolder) return true
  try {
    return await withFolderWriteLock(async () => {
      const handle = await getLocalModelFolder()
      if (!handle && !options.useDefaultFolder) return true
      const model = await shelfDatabase.models.get(modelId)
      if (!model?.file) return true
      if (!handle) {
        if (!canUseDefaultModelFolder()) return true
        const fileName = encodeURIComponent(`${model.id}.${model.format}`)
        const response = await fetch(`/api/local-models/${fileName}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: model.file,
        })
        return response.status === 204
      }
      if (await handle.queryPermission(writablePermission) !== 'granted') return false
      const directory = await modelsDirectory(handle)
      await writeModel(directory, model, model.file)
      return true
    })
  } catch (error) {
    console.warn('Falha ao copiar arquivo para a pasta local de modelos:', error)
    return false
  }
}

/** Remove only the application's copies, leaving imported source files untouched. */
export async function deleteModelFromLocalFolder(model: StoredModel, removeFromLibrary?: () => Promise<void>): Promise<void> {
  await withFolderWriteLock(async () => {
    const handle = await getLocalModelFolder()
    if (handle) {
      if (await handle.queryPermission(writablePermission) !== 'granted') {
        throw new Error('Autorize a pasta local em Armazenamento Local e tente excluir novamente.')
      }
      try {
        const directory = await modelsDirectory(handle, false)
        for (const format of ['glb', 'gltf']) {
          try {
            await directory.removeEntry(`${model.id}.${format}`)
          } catch (error) {
            if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error
          }
        }
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error
      }
    }
    // A previous download may have used the default folder before a folder was selected.
    if (canUseDefaultModelFolder()) {
      for (const format of ['glb', 'gltf']) {
        const response = await fetch(`/api/local-models/${encodeURIComponent(model.id)}.${format}`, { method: 'DELETE' })
        if (response.status !== 204) throw new Error('Não foi possível excluir a cópia na pasta local padrão.')
      }
    }
    if (isTauriEnvironment() && model.managedLocalPath) {
      const { invoke } = await import('@tauri-apps/api/core')
      await invoke('delete_system_model_file', { filePath: model.managedLocalPath })
    }
    // Keep folder synchronization from recreating the file before the record is removed.
    await removeFromLibrary?.()
  })
}

export async function syncLocalModelFolder(handle: ModelsDirectory): Promise<{ copied: number; imported: number; failed: number }> {
  return withFolderWriteLock(async () => {
    const linked = await getLocalModelFolder()
    if (!linked || !await linked.isSameEntry(handle)) {
      throw new Error('A pasta configurada mudou.')
    }
    const directory = await modelsDirectory(handle)
    let copied = 0
    let imported = 0
    let failed = 0
    // Older downloads were saved directly in the selected folder. Read both layouts.
    for (const source of directory === handle ? [handle] : [directory, handle]) {
      for await (const entry of source.values()) {
        if (entry.kind !== 'file' || !/\.(glb|gltf)$/i.test(entry.name)) continue
        const format = entry.name.toLowerCase().endsWith('.glb') ? 'glb' : 'gltf'
        const id = entry.name.replace(/\.(glb|gltf)$/i, '')
        if (!id) continue
        try {
          const existing = await shelfDatabase.models.get(id)
          // Preserve this URL's edits, metadata, and already downloaded files.
          if (existing?.file) continue
          const file = await (entry as FileSystemFileHandle).getFile()
          await shelfDatabase.models.put({
            ...existing,
            id,
            name: existing?.name ?? id,
            tags: existing?.tags ?? [],
            createdAt: existing?.createdAt ?? new Date(file.lastModified).toISOString(),
            format,
            sizeBytes: file.size,
            file,
          })
          imported++
        } catch (error) {
          console.warn('Falha ao ler modelo da pasta local:', error)
          failed++
        }
      }
    }
    const ids = await shelfDatabase.models.toCollection().primaryKeys()
    for (const id of ids) {
      const model = await shelfDatabase.models.get(id)
      if (!model?.file) continue
      try {
        await writeModel(directory, model, model.file)
        copied++
      } catch (error) {
        console.warn('Falha ao copiar modelo para a pasta local:', error)
        failed++
      }
    }
    return { copied, imported, failed }
  })
}
