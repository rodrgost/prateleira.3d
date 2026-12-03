import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  copyModelToLocalFolder,
  deleteModelFromLocalFolder,
  getLocalModelFolder,
  getLocalStorageSummary,
  selectLocalModelFolder,
  syncLocalModelFolder,
  saveLocalCatalog,
  watchLocalCatalog,
  unsetLocalModelFolder,
} from './localModelFolder'
import type { StoredModel } from './db'

type FolderRecord = { id: string; handle: FileSystemDirectoryHandle }

const tables = vi.hoisted(() => ({
  invoke: vi.fn(),
  observe: vi.fn(() => ({ unsubscribe: vi.fn() })),
  localFolders: {
    get: vi.fn<() => Promise<FolderRecord | undefined>>(),
    put: vi.fn<(entry: FolderRecord) => Promise<string>>(),
    delete: vi.fn<() => Promise<void>>(),
  },
  shelves: { toArray: vi.fn(async () => []), count: vi.fn(async () => 0), get: vi.fn(), put: vi.fn() },
  models: {
    get: vi.fn<(id: string) => Promise<StoredModel | undefined>>(),
    put: vi.fn<(entry: StoredModel) => Promise<string>>(),
    toCollection: vi.fn(),
    toArray: vi.fn(),
    count: vi.fn(),
  },
}))

vi.mock('./db', () => ({ shelfDatabase: tables }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: tables.invoke }))
vi.mock('dexie', () => ({ liveQuery: () => ({ subscribe: tables.observe }) }))

describe('local model folder', () => {
  const files = new Map<string, Blob>()
  const models = new Map<string, StoredModel>()
  const legacyFiles = new Map<string, Blob>()
  function directory(entries: Map<string, Blob>) {
    return {
      values: async function* () {
        for (const [name, blob] of entries) {
          yield { kind: 'file', name, getFile: async () => new File([blob], name) }
        }
      },
      removeEntry: async (name: string) => {
        if (!entries.delete(name)) throw new DOMException('Missing file', 'NotFoundError')
      },
      getFileHandle: async (name: string, options?: { create?: boolean }) => {
        if (!options?.create && !entries.has(name)) throw new DOMException('Missing file', 'NotFoundError')
        return {
          getFile: async () => new File([entries.get(name)!], name),
          createWritable: async () => ({
            write: async (contents: Blob) => { entries.set(name, contents) },
            close: async () => undefined,
          }),
        }
      },
    }
  }
  const chosenFolder = {
    ...directory(files),
    name: 'Modelos',
    queryPermission: vi.fn<() => Promise<PermissionState>>(),
    isSameEntry: vi.fn(),
    getDirectoryHandle: vi.fn(async (_name: string, _options?: { create?: boolean }) => {
      if (!legacyFiles.size) throw new DOMException('Missing folder', 'NotFoundError')
      return directory(legacyFiles)
    }),
  }

  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() })
    tables.shelves.toArray.mockResolvedValue([])
    tables.shelves.count.mockResolvedValue(0)
    tables.shelves.get.mockResolvedValue(undefined)
    files.clear()
    legacyFiles.clear()
    models.clear()
    let saved: FolderRecord | undefined
    tables.localFolders.get.mockImplementation(async () => saved)
    tables.localFolders.put.mockImplementation(async (entry) => {
      saved = entry
      return entry.id
    })
    tables.localFolders.delete.mockImplementation(async () => { saved = undefined })
    tables.models.toArray.mockImplementation(async () => [...models.values()])
    tables.models.count.mockImplementation(async () => models.size)
    tables.models.get.mockImplementation(async (id) => models.get(id))
    tables.models.put.mockImplementation(async (entry) => { models.set(entry.id, entry); return entry.id })
    tables.models.toCollection.mockImplementation(() => ({ primaryKeys: async () => [...models.keys()] }))
    vi.stubGlobal('window', { showDirectoryPicker: vi.fn(async () => chosenFolder) })
    vi.stubGlobal('navigator', {})
    chosenFolder.queryPermission.mockResolvedValue('granted')
    chosenFolder.isSameEntry.mockImplementation(async (other) => other === chosenFolder)
    models.set('existing', model('existing', new Blob(['existing bytes'])))
    models.set('cloud', model('cloud'))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('persists the folder and copies both existing and newly saved files', async () => {
    const handle = await selectLocalModelFolder()
    expect(await getLocalModelFolder()).toBe(handle)
    await expect(syncLocalModelFolder(handle)).resolves.toEqual({ copied: 1, imported: 0, failed: 0 })
    expect(await files.get('existing.glb')?.text()).toBe('existing bytes')
    expect(files.has('cloud.glb')).toBe(false)
    expect(chosenFolder.getDirectoryHandle).toHaveBeenCalledWith('Prateleira 3D', { create: false })
    expect(chosenFolder.getDirectoryHandle).not.toHaveBeenCalledWith(expect.anything(), { create: true })

    models.set('new', model('new', new Blob(['new bytes'])))
    await expect(copyModelToLocalFolder('new')).resolves.toBe(true)
    expect(await files.get('new.glb')?.text()).toBe('new bytes')
  })

  it('restores a library on another URL from existing files without duplicating models', async () => {
    models.clear()
    files.set('downloaded.glb', new Blob(['model from another URL']))
    files.set('notes.txt', new Blob(['unrelated']))
    const handle = await selectLocalModelFolder()
    await expect(syncLocalModelFolder(handle)).resolves.toEqual({ copied: 1, imported: 1, failed: 0 })
    expect(await models.get('downloaded')?.file?.text()).toBe('model from another URL')
    expect(models.has('notes')).toBe(false)
    await expect(syncLocalModelFolder(handle)).resolves.toEqual({ copied: 1, imported: 0, failed: 0 })
  })

  it('recovers legacy nested files and metadata into the selected folder without creating directories', async () => {
    models.clear()
    legacyFiles.set('old.glb', new Blob(['old binary']))
    legacyFiles.set('config.json', new Blob([JSON.stringify({ version: 1,
      globalSettings: { theme: 'dark', viewer: {} }, shelves: [],
      models: [{ ...model('old'), name: 'Modelo antigo' }],
    })]))
    await expect(syncLocalModelFolder(await selectLocalModelFolder())).resolves.toEqual({ copied: 1, imported: 1, failed: 0 })
    expect(await files.get('old.glb')!.text()).toBe('old binary')
    expect(JSON.parse(await files.get('config.json')!.text()).models[0].name).toBe('Modelo antigo')
    expect(legacyFiles.has('old.glb')).toBe(true)
    expect(chosenFolder.getDirectoryHandle).not.toHaveBeenCalledWith(expect.anything(), { create: true })
    await deleteModelFromLocalFolder(model('old'))
    expect(files.has('old.glb')).toBe(false)
    expect(legacyFiles.has('old.glb')).toBe(false)
  })

  it('reports the selected folder itself and its files in the storage summary', async () => {
    await selectLocalModelFolder()
    files.set('model.glb', new Blob(['model']))
    files.set('config.json', new Blob(['{}']))
    await expect(getLocalStorageSummary()).resolves.toEqual({ path: 'Modelos', sizeBytes: 7, modelCount: 1 })
    expect(chosenFolder.getDirectoryHandle).not.toHaveBeenCalled()
  })

  it('writes Drive-compatible metadata and updates names and deletions without serializing binary data', async () => {
    await selectLocalModelFolder()
    await saveLocalCatalog()
    let config = JSON.parse(await files.get('config.json')!.text())
    expect(config).toMatchObject({ version: 1, shelves: [], models: [{ id: 'existing' }, { id: 'cloud' }] })
    expect(config.models[0]).not.toHaveProperty('file')
    models.set('existing', { ...models.get('existing')!, name: 'Renamed', tags: ['favorite'] })
    models.delete('cloud')
    await saveLocalCatalog()
    config = JSON.parse(await files.get('config.json')!.text())
    expect(config.models).toHaveLength(1)
    expect(config.models[0]).toMatchObject({ name: 'Renamed', tags: ['favorite'] })
  })

  it('automatically saves database and settings changes while protecting an initially empty library', async () => {
    vi.useFakeTimers()
    vi.stubGlobal('window', Object.assign(new EventTarget(), { location: { hostname: 'localhost' } }))
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    const onError = vi.fn()
    const stop = watchLocalCatalog(onError)
    const observer = (tables.observe.mock.calls[0] as unknown as [{ next: (data: { models: StoredModel[]; shelves: [] }) => void }])[0]
    observer.next({ models: [], shelves: [] })
    await vi.advanceTimersByTimeAsync(250)
    expect(fetchMock).not.toHaveBeenCalled()
    observer.next({ models: [...models.values()], shelves: [] })
    await vi.advanceTimersByTimeAsync(250)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new Event('prateleira-settings-saved'))
    await vi.advanceTimersByTimeAsync(250)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(onError).not.toHaveBeenCalled()
    stop()
    window.dispatchEvent(new Event('prateleira-settings-saved'))
    await vi.advanceTimersByTimeAsync(250)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('restores metadata, shelves and settings from config.json in an empty library', async () => {
    models.clear()
    const settings = { theme: 'dark', defaultViewMode: 'compact', viewer: { autoRotate: true } }
    const shelf = { id: 'shelf', name: 'Coleção', modelIds: ['restored'], createdAt: '2026-01-01' }
    files.set('restored.glb', new Blob(['binary model']))
    files.set('config.json', new Blob([JSON.stringify({ version: 1, globalSettings: settings, shelves: [shelf], models: [
      { ...model('restored'), name: 'Nome original', tags: ['tag'], shelfId: 'shelf' },
    ] })]))
    await expect(syncLocalModelFolder(await selectLocalModelFolder())).resolves.toEqual({ copied: 1, imported: 1, failed: 0 })
    expect(models.get('restored')).toMatchObject({ name: 'Nome original', tags: ['tag'], shelfId: 'shelf' })
    expect(await models.get('restored')!.file!.text()).toBe('binary model')
    expect(tables.shelves.put).toHaveBeenCalledWith(shelf)
    expect(localStorage.setItem).toHaveBeenCalledWith('prateleira-global-settings', JSON.stringify(settings))
  })

  it('leaves an invalid manifest untouched and refuses to synchronize', async () => {
    files.set('config.json', new Blob(['invalid JSON']))
    await expect(syncLocalModelFolder(await selectLocalModelFolder())).rejects.toThrow()
    expect(await files.get('config.json')!.text()).toBe('invalid JSON')
    expect(files.has('existing.glb')).toBe(false)
  })

  it('reports permission loss without replacing the manifest', async () => {
    await selectLocalModelFolder()
    files.set('config.json', new Blob(['original']))
    chosenFolder.queryPermission.mockResolvedValue('prompt')
    await expect(saveLocalCatalog()).rejects.toThrow('Autorize')
    expect(await files.get('config.json')!.text()).toBe('original')
  })

  it('keeps existing local edits and settings when synchronizing an older manifest', async () => {
    files.set('config.json', new Blob([JSON.stringify({ version: 1,
      globalSettings: { theme: 'dark', viewer: {} }, shelves: [],
      models: [{ ...model('existing'), name: 'Old name', tags: ['old'] }],
    })]))
    await syncLocalModelFolder(await selectLocalModelFolder())
    expect(models.get('existing')!.name).not.toBe('Old name')
    expect(localStorage.setItem).not.toHaveBeenCalled()
  })

  it('also reads config.json directly from the selected default folder', async () => {
    models.clear()
    files.set('root.glb', new Blob(['binary']))
    files.set('config.json', new Blob([JSON.stringify({
      version: 1, globalSettings: { theme: 'light', viewer: {} }, shelves: [],
      models: [{ ...model('root'), name: 'Nome da pasta padrão' }],
    })]))
    await syncLocalModelFolder(await selectLocalModelFolder())
    expect(models.get('root')!.name).toBe('Nome da pasta padrão')
  })

  it('retains metadata and reports missing model files during recovery', async () => {
    models.clear()
    files.set('config.json', new Blob([JSON.stringify({ version: 1,
      globalSettings: { theme: 'dark', viewer: {} }, shelves: [], models: [model('missing')],
    })]))
    await expect(syncLocalModelFolder(await selectLocalModelFolder())).resolves.toEqual({ copied: 0, imported: 0, failed: 1 })
    expect(models.has('missing')).toBe(true)
    expect(JSON.parse(await files.get('config.json')!.text()).models).toHaveLength(1)
  })

  it('saves the manifest in the default localhost folder and reports write errors', async () => {
    vi.stubGlobal('window', { location: { hostname: 'localhost' } })
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    await saveLocalCatalog()
    expect(fetchMock).toHaveBeenCalledWith('/api/local-models/config.json', expect.objectContaining({ method: 'PUT' }))
    fetchMock.mockResolvedValue(new Response(null, { status: 500 }))
    await expect(saveLocalCatalog()).rejects.toThrow('config.json')
  })

  it('updates the desktop catalog through the dedicated command', async () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} })
    await saveLocalCatalog()
    expect(tables.invoke).toHaveBeenCalledWith('save_system_catalog', { content: expect.any(String) })
    expect(JSON.parse(tables.invoke.mock.calls.at(-1)![1].content)).toMatchObject({ version: 1, models: [{ id: 'existing' }, { id: 'cloud' }] })
  })

  it('fills a cloud-only record while preserving its catalog metadata and existing local edits', async () => {
    files.set('cloud.glb', new Blob(['downloaded cloud file']))
    files.set('existing.glb', new Blob(['older disk copy']))
    models.set('cloud', { ...model('cloud'), name: 'My model', tags: ['favorite'], shelfId: 'shelf' })
    await syncLocalModelFolder(await selectLocalModelFolder())
    expect(models.get('cloud')).toMatchObject({ name: 'My model', tags: ['favorite'], shelfId: 'shelf' })
    expect(await models.get('cloud')?.file?.text()).toBe('downloaded cloud file')
    expect(await models.get('existing')?.file?.text()).toBe('existing bytes')
  })

  it('reads models stored directly in the selected folder', async () => {
    const rootValues = vi.spyOn(chosenFolder, 'values').mockImplementation(async function* () {
      yield { kind: 'file', name: 'root.gltf', getFile: async () => new File(['{}'], 'root.gltf') } as never
    })
    await syncLocalModelFolder(await selectLocalModelFolder())
    expect(models.get('root')).toMatchObject({ id: 'root', format: 'gltf' })
    rootValues.mockRestore()
  })

  it('uses the selected Prateleira 3D folder directly instead of nesting another folder', async () => {
    const selected = { ...chosenFolder, name: 'Prateleira 3D' }
    selected.isSameEntry.mockResolvedValue(true)
    tables.localFolders.get.mockResolvedValue({ id: 'models', handle: selected as unknown as FileSystemDirectoryHandle })
    chosenFolder.getDirectoryHandle.mockClear()
    await syncLocalModelFolder(selected as unknown as Awaited<ReturnType<typeof selectLocalModelFolder>>)
    expect(chosenFolder.getDirectoryHandle).not.toHaveBeenCalledWith(expect.anything(), { create: true })
    expect(files.has('existing.glb')).toBe(true)
  })

  it('reports pending copies when access is lost and keeps files after unlinking', async () => {
    await syncLocalModelFolder(await selectLocalModelFolder())
    chosenFolder.queryPermission.mockResolvedValue('prompt')
    models.set('existing', model('existing', new Blob(['updated bytes'])))
    await expect(copyModelToLocalFolder('existing')).resolves.toBe(false)
    expect(await files.get('existing.glb')?.text()).toBe('existing bytes')

    await unsetLocalModelFolder()
    expect(await getLocalModelFolder()).toBeUndefined()
    await expect(copyModelToLocalFolder('existing')).resolves.toBe(true)
    expect(await files.get('existing.glb')?.text()).toBe('existing bytes')
  })

  it('uses the default folder only for a cloud download on localhost with no folder selected', async () => {
    vi.stubGlobal('window', { ...window, location: { hostname: 'localhost' } })
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)

    await copyModelToLocalFolder('existing')
    expect(fetchMock).not.toHaveBeenCalled()
    await expect(copyModelToLocalFolder('existing', { useDefaultFolder: true })).resolves.toBe(true)
    expect(fetchMock).toHaveBeenCalledWith('/api/local-models/existing.glb', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: models.get('existing')?.file,
    })

    await selectLocalModelFolder()
    await copyModelToLocalFolder('existing', { useDefaultFolder: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(files.has('existing.glb')).toBe(true)

    await unsetLocalModelFolder()
    vi.stubGlobal('window', { ...window, location: { hostname: 'prateleira.example' } })
    await copyModelToLocalFolder('existing', { useDefaultFolder: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('deletes model copies in both formats and preserves unrelated files', async () => {
    await syncLocalModelFolder(await selectLocalModelFolder())
    files.set('existing.gltf', new Blob(['old format']))
    files.set('other.glb', new Blob(['other model']))
    await deleteModelFromLocalFolder(model('existing'))
    expect([...files.keys()]).toEqual(['config.json', 'other.glb'])
    await expect(deleteModelFromLocalFolder(model('existing'))).resolves.toBeUndefined()
  })

  it('refuses deletion when the configured folder permission is lost', async () => {
    await syncLocalModelFolder(await selectLocalModelFolder())
    chosenFolder.queryPermission.mockResolvedValue('prompt')
    const removeFromLibrary = vi.fn()
    await expect(deleteModelFromLocalFolder(model('existing'), removeFromLibrary)).rejects.toThrow('Autorize a pasta local')
    expect(removeFromLibrary).not.toHaveBeenCalled()
    expect(files.has('existing.glb')).toBe(true)
  })

  it('deletes from the default folder even when a selected folder is also configured', async () => {
    vi.stubGlobal('window', { ...window, location: { hostname: 'localhost' } })
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    await syncLocalModelFolder(await selectLocalModelFolder())
    await deleteModelFromLocalFolder(model('existing'))
    expect(files.has('existing.glb')).toBe(false)
    expect(fetchMock).toHaveBeenCalledWith('/api/local-models/existing.glb', { method: 'DELETE' })
    expect(fetchMock).toHaveBeenCalledWith('/api/local-models/existing.gltf', { method: 'DELETE' })
  })

  it('reports a default folder deletion failure and does not call the server in production', async () => {
    vi.stubGlobal('window', { ...window, location: { hostname: 'localhost' } })
    const fetchMock = vi.fn(async () => new Response(null, { status: 500 }))
    vi.stubGlobal('fetch', fetchMock)
    await expect(deleteModelFromLocalFolder(model('existing'))).rejects.toThrow('pasta local padrão')
    fetchMock.mockClear()
    vi.stubGlobal('window', { location: { hostname: 'prateleira.example' } })
    await deleteModelFromLocalFolder(model('existing'))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('removes the library record only after its local copy is deleted under the folder lock', async () => {
    await syncLocalModelFolder(await selectLocalModelFolder())
    let locked = false
    vi.stubGlobal('navigator', { locks: { request: async (_name: string, action: () => Promise<void>) => {
      locked = true
      try { await action() } finally { locked = false }
    } } })
    const removeFromLibrary = vi.fn(async () => {
      expect(locked).toBe(true)
      expect(files.has('existing.glb')).toBe(false)
    })
    await deleteModelFromLocalFolder(model('existing'), removeFromLibrary)
    expect(removeFromLibrary).toHaveBeenCalledOnce()
  })

  it('deletes only tracked native copies and retains the record when native deletion fails', async () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} })
    await deleteModelFromLocalFolder(model('existing'))
    expect(tables.invoke).not.toHaveBeenCalled()
    const nativeModel = { ...model('existing'), managedLocalPath: 'C:\\Models\\existing.glb' }
    tables.invoke.mockResolvedValueOnce(undefined)
    await deleteModelFromLocalFolder(nativeModel)
    expect(tables.invoke).toHaveBeenCalledWith('delete_system_model_file', { filePath: nativeModel.managedLocalPath })
    tables.invoke.mockRejectedValueOnce(new Error('Arquivo em uso'))
    const removeFromLibrary = vi.fn()
    await expect(deleteModelFromLocalFolder(nativeModel, removeFromLibrary)).rejects.toThrow('Arquivo em uso')
    expect(removeFromLibrary).not.toHaveBeenCalled()
  })
})

function model(id: string, file?: Blob): StoredModel {
  return { id, name: id, format: 'glb', createdAt: '2026-12-01', sizeBytes: file?.size ?? 0, tags: [], file }
}
