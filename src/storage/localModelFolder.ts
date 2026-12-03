import { shelfDatabase, type StoredModel } from './db'
import { isTauriEnvironment } from '../features/desktop-pet/desktopPetService'
import { liveQuery } from 'dexie'
import { createCatalogBackup, parseCatalogBackup } from './catalogBackup'
import { getStoredGlobalSettings, saveStoredGlobalSettings } from './settingsStorage'
import { catalogGroundTextureFiles, type GroundTextureFile } from './groundTextureFiles'
import { getModelImportedAt } from '../domain/modelDates'

type ModelsDirectory = FileSystemDirectoryHandle & {
  queryPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(options: { mode: 'readwrite' }): Promise<PermissionState>
}

const directoryKey = 'models'
const subfolderName = 'Prateleira 3D'
const modelsFolderName = 'models'

export const localFolderChangedEvent = 'prateleira-local-folder-changed'

export async function getNativeLocalFolder(): Promise<string | null> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<string | null>('get_local_library_root')
}

export async function hasConfiguredLocalFolder(): Promise<boolean> {
  return isTauriEnvironment() ? Boolean(await getNativeLocalFolder()) : Boolean(await getLocalModelFolder())
}

export async function requireLocalModelFolder(): Promise<void> {
  if (!await hasConfiguredLocalFolder()) {
    window.dispatchEvent(new Event(localFolderChangedEvent))
    throw new Error('Selecione a pasta local dos modelos para continuar.')
  }
}

export async function selectNativeLocalFolder(): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog')
  const path = await open({ directory: true, multiple: false, title: 'Selecionar pasta raiz da Prateleira 3D' })
  if (typeof path !== 'string') return null
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('set_local_library_root', { path })
  return path
}

export async function syncNativeLocalFolder(): Promise<void> {
  await requireLocalModelFolder()
  await withFolderWriteLock(async () => {
    const { invoke } = await import('@tauri-apps/api/core')
    const snapshot = await invoke<{ catalog: string | null; files: { name: string; bytes: number[] }[] }>('read_local_library')
    const config = snapshot.catalog ? parseCatalogBackup(snapshot.catalog) : undefined
    const empty = await shelfDatabase.models.count() === 0 && await shelfDatabase.shelves.count() === 0
    if (config) {
      for (const shelf of config.shelves) {
        if (!await shelfDatabase.shelves.get(shelf.id)) await shelfDatabase.shelves.put(shelf)
      }
      if (empty) saveStoredGlobalSettings(config.globalSettings)
    }
    for (const file of snapshot.files) {
      if (!/\.(glb|gltf)$/i.test(file.name)) continue
      const id = file.name.replace(/\.(glb|gltf)$/i, '')
      const existing = await shelfDatabase.models.get(id)
      if (existing?.file) continue
      const metadata = config?.models.find(model => model.id === id)
      const blob = new Blob([new Uint8Array(file.bytes)])
      const importedAt = getModelImportedAt(existing) ?? getModelImportedAt(metadata) ?? new Date().toISOString()
      await shelfDatabase.models.put({
        ...metadata, ...existing, id, name: existing?.name ?? metadata?.name ?? id,
        tags: existing?.tags ?? metadata?.tags ?? [],
        createdAt: existing?.createdAt ?? metadata?.createdAt ?? importedAt,
        importedAt,
        format: file.name.toLowerCase().endsWith('.gltf') ? 'gltf' : 'glb', sizeBytes: blob.size, file: blob,
      })
    }
    for (const metadata of config?.models ?? []) {
      if (!await shelfDatabase.models.get(metadata.id)) await shelfDatabase.models.put(metadata)
    }
    // A light backup can contain a cover even when its 3D file is still in Drive.
    for (const model of await shelfDatabase.models.toArray()) {
      if (model.thumbnail) continue
      const cover = snapshot.files.find(file => file.name === `${model.id}.thumb.png`)
      if (cover) await shelfDatabase.models.put({ ...model, thumbnail: new Blob([new Uint8Array(cover.bytes)], { type: 'image/png' }) })
    }
    for (const model of await shelfDatabase.models.toArray()) {
      if (model.file) {
        const managedLocalPath = await invoke<string>('write_local_model', { fileName: `${model.id}.${model.format}`, bytes: Array.from(new Uint8Array(await model.file.arrayBuffer())) })
        await shelfDatabase.models.put({ ...model, managedLocalPath })
      }
      await writeNativeThumbnail(model)
    }
    for (const file of catalogGroundTextureFiles(getStoredGlobalSettings(), await shelfDatabase.shelves.toArray())) {
      await invoke('write_local_model', { fileName: file.name, bytes: Array.from(new Uint8Array(await file.blob.arrayBuffer())) })
    }
    await invoke('save_system_catalog', { content: await (await catalogBlob()).text() })
  })
}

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
    const path = handle.name
    if (await handle.queryPermission(writablePermission) !== 'granted') {
      return { path, note: 'Autorize a pasta nas configurações para consultar.' }
    }
    let sizeBytes = 0
    let modelCount = 0
    for (const source of await modelSources(handle)) {
      for await (const entry of source.values()) {
        if (entry.kind !== 'file') continue
        const file = await (entry as FileSystemFileHandle).getFile()
        sizeBytes += file.size
        if (/\.(glb|gltf)$/i.test(file.name)) modelCount++
      }
    }
    return { path, sizeBytes, modelCount }
  }
  if (isTauriEnvironment()) {
    const { invoke } = await import('@tauri-apps/api/core')
    return invoke<LocalStorageSummary>('get_system_models_storage')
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
  window.dispatchEvent(new Event(localFolderChangedEvent))
}

async function writeModel(directory: FileSystemDirectoryHandle, model: StoredModel, blob: Blob): Promise<void> {
  await writeLocalFile(directory, `${model.id}.${model.format}`, blob)
}

async function writeNativeThumbnail(model: StoredModel): Promise<void> {
  if (!model.thumbnail) return
  const { invoke } = await import('@tauri-apps/api/core')
  await invoke('write_local_model', { fileName: `${model.id}.thumb.png`, bytes: Array.from(new Uint8Array(await model.thumbnail.arrayBuffer())) })
}

async function writeThumbnail(directory: FileSystemDirectoryHandle, model: StoredModel): Promise<void> {
  if (!model.thumbnail) return
  const name = `${model.id}.thumb.png`
  // Avoid rewriting unchanged covers, while also detecting edits with the same file size.
  try {
    const existing = await (await directory.getFileHandle(name)).getFile()
    if (existing.size === model.thumbnail.size) {
      const [oldBytes, newBytes] = await Promise.all([existing.arrayBuffer(), model.thumbnail.arrayBuffer()])
      const old = new Uint8Array(oldBytes)
      if (new Uint8Array(newBytes).every((byte, index) => old[index] === byte)) return
    }
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error
  }
  await writeLocalFile(directory, name, model.thumbnail)
}

async function writeLocalFile(directory: FileSystemDirectoryHandle, name: string, blob: Blob): Promise<void> {
  const file = await directory.getFileHandle(name, { create: true })
  const stream = await file.createWritable()
  try {
    await stream.write(blob)
    await stream.close()
  } catch (error) {
    await stream.abort().catch(() => undefined)
    throw error
  }
}

/** Prefer models/, while still recovering flat and legacy nested libraries. */
async function modelSources(handle: FileSystemDirectoryHandle): Promise<FileSystemDirectoryHandle[]> {
  const sources: FileSystemDirectoryHandle[] = [handle]
  for (const name of [modelsFolderName, subfolderName]) {
    try {
      const directory = await handle.getDirectoryHandle(name, { create: false })
      if (name === modelsFolderName) sources.unshift(directory)
      else sources.push(directory)
    } catch (error) {
      if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error
    }
  }
  return sources
}

async function withFolderWriteLock<T>(write: () => Promise<T>): Promise<T> {
  return navigator.locks ? await navigator.locks.request('prateleira-model-folder', write) : write()
}

async function catalogBlob(): Promise<Blob> {
  const [models, shelves] = await Promise.all([shelfDatabase.models.toArray(), shelfDatabase.shelves.toArray()])
  return new Blob([JSON.stringify(createCatalogBackup(models, shelves, getStoredGlobalSettings()), null, 2)], { type: 'application/json' })
}

async function writeCatalog(directory: FileSystemDirectoryHandle): Promise<void> {
  const modelsDirectory = await directory.getDirectoryHandle(modelsFolderName, { create: true })
  for (const model of await shelfDatabase.models.toArray()) await writeThumbnail(modelsDirectory, model)
  for (const file of catalogGroundTextureFiles(getStoredGlobalSettings(), await shelfDatabase.shelves.toArray())) {
    await writeLocalFile(modelsDirectory, file.name, file.blob)
  }
  const blob = await catalogBlob()
  const file = await directory.getFileHandle('config.json', { create: true })
  const stream = await file.createWritable()
  try {
    await stream.write(blob)
    await stream.close()
  } catch (error) {
    await stream.abort().catch(() => undefined)
    throw error
  }
}

export async function saveLocalCatalog(): Promise<void> {
  await withFolderWriteLock(async () => {
    const handle = await getLocalModelFolder()
    if (handle) {
      if (await handle.queryPermission(writablePermission) !== 'granted') {
        throw new Error('Autorize a pasta local nas configurações para atualizar o config.json.')
      }
      await writeCatalog(handle)
    } else if (isTauriEnvironment() && await getNativeLocalFolder()) {
      const { invoke } = await import('@tauri-apps/api/core')
      for (const model of await shelfDatabase.models.toArray()) await writeNativeThumbnail(model)
      for (const file of catalogGroundTextureFiles(getStoredGlobalSettings(), await shelfDatabase.shelves.toArray())) {
        await invoke('write_local_model', { fileName: file.name, bytes: Array.from(new Uint8Array(await file.blob.arrayBuffer())) })
      }
      await invoke('save_system_catalog', { content: await (await catalogBlob()).text() })
    }
  })
}

/** Save the uploaded base before applying it, even while global settings are a draft. */
export async function saveGroundTextureToLocalFolder(file: GroundTextureFile): Promise<void> {
  await requireLocalModelFolder()
  await withFolderWriteLock(async () => {
    const handle = await getLocalModelFolder()
    if (handle) {
      if (await handle.queryPermission(writablePermission) !== 'granted') {
        throw new Error('Autorize a pasta local nas configurações para salvar a imagem da base.')
      }
      await writeLocalFile(await handle.getDirectoryHandle(modelsFolderName, { create: true }), file.name, file.blob)
    } else {
      const { invoke } = await import('@tauri-apps/api/core')
      await invoke('write_local_model', { fileName: file.name, bytes: Array.from(new Uint8Array(await file.blob.arrayBuffer())) })
    }
  })
}

/** Observe persisted data, including changes made by the editor and Drive downloads. */
export function watchLocalCatalog(onError: (error: unknown) => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined
  let initial = true
  const schedule = () => {
    clearTimeout(timer)
    timer = setTimeout(() => { void saveLocalCatalog().catch(onError) }, 200)
  }
  const subscription = liveQuery(async () => ({
    models: await shelfDatabase.models.toArray(), shelves: await shelfDatabase.shelves.toArray(),
  })).subscribe({
    next: ({ models, shelves }) => {
      // A fresh browser must not replace an existing folder's backup with an empty catalog.
      if (!initial || models.length || shelves.length) schedule()
      initial = false
    },
    error: onError,
  })
  window.addEventListener('prateleira-settings-saved', schedule)
  return () => {
    clearTimeout(timer)
    subscription.unsubscribe()
    window.removeEventListener('prateleira-settings-saved', schedule)
  }
}

export async function copyModelToLocalFolder(modelId: string): Promise<boolean> {
  try {
    return await withFolderWriteLock(async () => {
      const model = await shelfDatabase.models.get(modelId)
      if (!model || (!model.file && !model.thumbnail)) return true
      await requireLocalModelFolder()
      if (isTauriEnvironment()) {
        const { invoke } = await import('@tauri-apps/api/core')
        if (model.file) {
          const managedLocalPath = await invoke<string>('write_local_model', { fileName: `${model.id}.${model.format}`, bytes: Array.from(new Uint8Array(await model.file.arrayBuffer())) })
          await shelfDatabase.models.put({ ...model, managedLocalPath })
        }
        await writeNativeThumbnail(model)
        return true
      }
      const handle = await getLocalModelFolder()
      if (!handle) return false
      if (await handle.queryPermission(writablePermission) !== 'granted') return false
      const directory = await handle.getDirectoryHandle(modelsFolderName, { create: true })
      if (model.file) await writeModel(directory, model, model.file)
      await writeThumbnail(directory, model)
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
      for (const directory of await modelSources(handle)) {
        for (const format of ['glb', 'gltf', 'thumb.png']) {
          try {
            await directory.removeEntry(`${model.id}.${format}`)
          } catch (error) {
            if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error
          }
        }
      }
    }
    // A previous download may have used the default folder before a folder was selected.
    if (canUseDefaultModelFolder()) {
      for (const format of ['glb', 'gltf']) {
        const response = await fetch(`/api/local-models/${encodeURIComponent(model.id)}.${format}`, { method: 'DELETE' })
        if (response.status !== 204) throw new Error('Não foi possível excluir a cópia na pasta local padrão.')
      }
    }
    if (isTauriEnvironment() && await getNativeLocalFolder()) {
      const { invoke } = await import('@tauri-apps/api/core')
      for (const format of ['glb', 'gltf', 'thumb.png']) {
        await invoke('delete_local_model', { fileName: `${model.id}.${format}` })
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
    const sources = await modelSources(handle)
    let copied = 0
    let imported = 0
    let failed = 0
    // Read before writing anything: a damaged manifest must remain available for recovery.
    let configFile: File | undefined
    for (const source of [handle, ...sources.filter(source => source !== handle)]) {
      try {
        configFile = await (await source.getFileHandle('config.json')).getFile()
        break
      } catch (error) {
        if (!(error instanceof DOMException && error.name === 'NotFoundError')) throw error
      }
    }
    const config = configFile ? parseCatalogBackup(await configFile.text()) : undefined
    const emptyLibrary = await shelfDatabase.models.count() === 0 && await shelfDatabase.shelves.count() === 0
    if (config) {
      for (const shelf of config.shelves) {
        if (!await shelfDatabase.shelves.get(shelf.id)) await shelfDatabase.shelves.put(shelf)
      }
      if (emptyLibrary) saveStoredGlobalSettings(config.globalSettings)
    }
    // Read the selected folder first, then any legacy nested copies.
    for (const source of sources) {
      for await (const entry of source.values()) {
        if (entry.kind !== 'file' || !/\.(glb|gltf)$/i.test(entry.name)) continue
        const format = entry.name.toLowerCase().endsWith('.glb') ? 'glb' : 'gltf'
        const id = entry.name.replace(/\.(glb|gltf)$/i, '')
        if (!id) continue
        try {
          const existing = await shelfDatabase.models.get(id)
          const metadata = config?.models.find(model => model.id === id)
          // Preserve this URL's edits, metadata, and already downloaded files.
          if (existing?.file) continue
          const file = await (entry as FileSystemFileHandle).getFile()
          const importedAt = getModelImportedAt(existing) ?? getModelImportedAt(metadata) ?? new Date().toISOString()
          await shelfDatabase.models.put({
            ...metadata,
            ...existing,
            id,
            name: existing?.name ?? metadata?.name ?? id,
            tags: existing?.tags ?? metadata?.tags ?? [],
            createdAt: existing?.createdAt ?? metadata?.createdAt ?? importedAt,
            importedAt,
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
    // Do not discard references whose binary files are missing from the backup.
    if (config) {
      for (const metadata of config.models) {
        if (!await shelfDatabase.models.get(metadata.id)) {
          await shelfDatabase.models.put(metadata)
          failed++
        }
      }
    }
    // Recover covers independently of binaries, preserving any existing browser edits.
    for (const model of await shelfDatabase.models.toArray()) {
      if (model.thumbnail) continue
      for (const source of sources) {
        try {
          const file = await (await source.getFileHandle(`${model.id}.thumb.png`)).getFile()
          await shelfDatabase.models.put({ ...model, thumbnail: file.slice(0, file.size, 'image/png') })
          break
        } catch (error) {
          if (error instanceof DOMException && error.name === 'NotFoundError') continue
          console.warn('Falha ao ler capa da pasta local:', error)
          failed++
          break
        }
      }
    }
    const directory = await handle.getDirectoryHandle(modelsFolderName, { create: true })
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
    await writeCatalog(handle)
    return { copied, imported, failed }
  })
}
