import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  copyModelToLocalFolder,
  deleteModelFromLocalFolder,
  getLocalModelFolder,
  requireLocalModelFolder,
  syncNativeLocalFolder,
  getLocalStorageSummary,
  selectLocalModelFolder,
  syncLocalModelFolder,
  saveLocalCatalog,
  saveGroundTextureToLocalFolder,
  watchLocalCatalog,
  unsetLocalModelFolder,
} from './localModelFolder'
import type { StoredModel } from './db'
import { groundTextureFile } from './groundTextureFiles'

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
  const modelFiles = new Map<string, Blob>()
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
          getFile: async () => new File([entries.get(name)!], name, { lastModified: entries.get(name) instanceof File ? (entries.get(name) as File).lastModified : Date.now() }),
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
      if (_name === 'models') return directory(modelFiles)
      if (!legacyFiles.size) throw new DOMException('Missing folder', 'NotFoundError')
      return directory(legacyFiles)
    }),
  }

  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: vi.fn() })
    tables.invoke.mockReset()
    tables.invoke.mockImplementation(async (command) => command === 'get_local_library_root' ? 'C:\\Library' : undefined)
    tables.shelves.toArray.mockResolvedValue([])
    tables.shelves.count.mockResolvedValue(0)
    tables.shelves.get.mockResolvedValue(undefined)
    files.clear()
    modelFiles.clear()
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
    vi.stubGlobal('window', Object.assign(new EventTarget(), { showDirectoryPicker: vi.fn(async () => chosenFolder) }))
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

  it('saves a custom base in the selected local models folder before applying settings', async () => {
    await selectLocalModelFolder()
    const image = groundTextureFile('data:image/jpeg;base64,YmFzZQ==')!
    await saveGroundTextureToLocalFolder(image)
    expect(await modelFiles.get(image.name)?.text()).toBe('base')
    chosenFolder.queryPermission.mockResolvedValue('denied')
    await expect(saveGroundTextureToLocalFolder(image)).rejects.toThrow('Autorize a pasta local')
  })

  it('copies existing custom bases out of settings when saving the catalog', async () => {
    const source = 'data:image/jpeg;base64,YmFzZQ=='
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => key === 'prateleira-global-settings'
        ? JSON.stringify({ theme: 'dark', viewer: { groundTexture: source } }) : null,
    })
    await selectLocalModelFolder()
    await saveLocalCatalog()
    expect(await modelFiles.get(groundTextureFile(source)!.name)?.text()).toBe('base')
    expect(JSON.parse(await files.get('config.json')!.text()).globalSettings.viewer.groundTexture).toBe(source)
  })

  it('persists the folder and copies both existing and newly saved files', async () => {
    const handle = await selectLocalModelFolder()
    expect(await getLocalModelFolder()).toBe(handle)
    await expect(syncLocalModelFolder(handle)).resolves.toEqual({ copied: 1, imported: 0, failed: 0 })
    expect(await modelFiles.get('existing.glb')?.text()).toBe('existing bytes')
    expect(modelFiles.has('cloud.glb')).toBe(false)
    expect(files.has('existing.glb')).toBe(false)
    expect(files.has('config.json')).toBe(true)
    expect(chosenFolder.getDirectoryHandle).toHaveBeenCalledWith('Prateleira 3D', { create: false })
    expect(chosenFolder.getDirectoryHandle).toHaveBeenCalledWith('models', { create: true })

    models.set('new', model('new', new Blob(['new bytes'])))
    await expect(copyModelToLocalFolder('new')).resolves.toBe(true)
    expect(await modelFiles.get('new.glb')?.text()).toBe('new bytes')
  })

  it('prefers models/ over legacy flat files and keeps config.json at the root', async () => {
    models.clear()
    modelFiles.set('same.glb', new Blob(['current']))
    files.set('same.glb', new Blob(['legacy']))
    files.set('config.json', new Blob([JSON.stringify({ version: 1,
      globalSettings: { theme: 'dark', viewer: {} }, shelves: [], models: [{ ...model('same'), name: 'Current name' }],
    })]))
    await syncLocalModelFolder(await selectLocalModelFolder())
    expect(await models.get('same')?.file?.text()).toBe('current')
    expect(models.get('same')?.name).toBe('Current name')
    expect(modelFiles.has('config.json')).toBe(false)
    expect(await files.get('same.glb')?.text()).toBe('legacy')
  })

  it('copies binary files and covers using the same names as Drive, including cloud-only covers', async () => {
    await selectLocalModelFolder()
    models.set('existing', { ...models.get('existing')!, thumbnail: new Blob(['cover'], { type: 'image/png' }) })
    models.set('cloud', { ...models.get('cloud')!, thumbnail: new Blob(['cloud cover'], { type: 'image/png' }) })
    await copyModelToLocalFolder('existing')
    await copyModelToLocalFolder('cloud')
    expect(await modelFiles.get('existing.glb')?.text()).toBe('existing bytes')
    expect(await modelFiles.get('existing.thumb.png')?.text()).toBe('cover')
    expect(await modelFiles.get('cloud.thumb.png')?.text()).toBe('cloud cover')
    expect(modelFiles.has('cloud.glb')).toBe(false)
    expect(files.has('existing.thumb.png')).toBe(false)
  })

  it('updates regenerated covers even when the size stays the same and skips unchanged image writes', async () => {
    await selectLocalModelFolder()
    models.set('existing', { ...models.get('existing')!, thumbnail: new Blob(['old']) })
    await saveLocalCatalog()
    const directorySpy = chosenFolder.getDirectoryHandle
    const write = vi.fn()
    directorySpy.mockImplementation(async name => {
      const source = directory(name === 'models' ? modelFiles : legacyFiles)
      const original = source.getFileHandle
      source.getFileHandle = async (fileName, options) => {
        if (options?.create) write(fileName)
        return original(fileName, options)
      }
      return source
    })
    try {
      await saveLocalCatalog()
      expect(write).not.toHaveBeenCalled()
      models.set('existing', { ...models.get('existing')!, thumbnail: new Blob(['new']) })
      await saveLocalCatalog()
      expect(write).toHaveBeenCalledWith('existing.thumb.png')
      expect(await modelFiles.get('existing.thumb.png')?.text()).toBe('new')
    } finally {
      directorySpy.mockImplementation(async name => {
        if (name === 'models') return directory(modelFiles)
        if (!legacyFiles.size) throw new DOMException('Missing folder', 'NotFoundError')
        return directory(legacyFiles)
      })
    }
  })

  it('recovers covers for models with and without binaries while preserving current browser covers', async () => {
    modelFiles.set('existing.thumb.png', new Blob(['disk cover']))
    modelFiles.set('cloud.thumb.png', new Blob(['cloud cover']))
    modelFiles.set('orphan.thumb.png', new Blob(['unrelated cover']))
    models.set('existing', { ...models.get('existing')!, thumbnail: new Blob(['current edit']) })
    await syncLocalModelFolder(await selectLocalModelFolder())
    expect(await models.get('cloud')?.thumbnail?.text()).toBe('cloud cover')
    expect(models.get('cloud')?.file).toBeUndefined()
    expect(await models.get('existing')?.thumbnail?.text()).toBe('current edit')
    expect(await modelFiles.get('existing.thumb.png')?.text()).toBe('current edit')
    expect(models.has('orphan')).toBe(false)
  })

  it('does not report a saved catalog if writing a cover fails', async () => {
    await selectLocalModelFolder()
    models.set('cloud', { ...models.get('cloud')!, thumbnail: new Blob(['cover']) })
    chosenFolder.getDirectoryHandle.mockRejectedValueOnce(new Error('Disk full'))
    await expect(saveLocalCatalog()).rejects.toThrow('Disk full')
    expect(files.has('config.json')).toBe(false)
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

  it('recovers legacy nested files and metadata into the selected folder into models/ while keeping old copies', async () => {
    models.clear()
    legacyFiles.set('old.glb', new Blob(['old binary']))
    legacyFiles.set('config.json', new Blob([JSON.stringify({ version: 1,
      globalSettings: { theme: 'dark', viewer: {} }, shelves: [],
      models: [{ ...model('old'), name: 'Modelo antigo' }],
    })]))
    await expect(syncLocalModelFolder(await selectLocalModelFolder())).resolves.toEqual({ copied: 1, imported: 1, failed: 0 })
    expect(await modelFiles.get('old.glb')!.text()).toBe('old binary')
    expect(JSON.parse(await files.get('config.json')!.text()).models[0].name).toBe('Modelo antigo')
    expect(legacyFiles.has('old.glb')).toBe(true)
    expect(chosenFolder.getDirectoryHandle).toHaveBeenCalledWith('models', { create: true })
    await deleteModelFromLocalFolder(model('old'))
    expect(modelFiles.has('old.glb')).toBe(false)
    expect(legacyFiles.has('old.glb')).toBe(false)
  })

  it('reports the selected folder itself and its files in the storage summary', async () => {
    await selectLocalModelFolder()
    files.set('model.glb', new Blob(['model']))
    files.set('config.json', new Blob(['{}']))
    await expect(getLocalStorageSummary()).resolves.toEqual({ path: 'Modelos', sizeBytes: 7, modelCount: 1 })
    expect(chosenFolder.getDirectoryHandle).toHaveBeenCalledWith('models', { create: false })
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

  it('records the first import time rather than the source file modification date and preserves it on sync', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-03T12:00:00Z'))
    files.set('new.glb', new File(['binary'], 'new.glb', { lastModified: Date.UTC(2010, 0, 1) }))
    const handle = await selectLocalModelFolder()
    await syncLocalModelFolder(handle)
    expect(models.get('new')).toMatchObject({ createdAt: '2026-12-03T12:00:00.000Z', importedAt: '2026-12-03T12:00:00.000Z' })
    vi.setSystemTime(new Date('2026-12-05T12:00:00Z'))
    await syncLocalModelFolder(handle)
    const catalog = JSON.parse(await files.get('config.json')!.text())
    expect(catalog.models.find((entry: StoredModel) => entry.id === 'new').importedAt).toBe('2026-12-03T12:00:00.000Z')
  })

  it('automatically saves database and settings changes while protecting an initially empty library', async () => {
    vi.useFakeTimers()
    await selectLocalModelFolder()
    const write = vi.spyOn(chosenFolder, 'getFileHandle')
    const onError = vi.fn()
    const stop = watchLocalCatalog(onError)
    const observer = (tables.observe.mock.calls[0] as unknown as [{ next: (data: { models: StoredModel[]; shelves: [] }) => void }])[0]
    observer.next({ models: [], shelves: [] })
    await vi.advanceTimersByTimeAsync(250)
    expect(write).not.toHaveBeenCalled()
    observer.next({ models: [...models.values()], shelves: [] })
    await vi.advanceTimersByTimeAsync(250)
    expect(write).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new Event('prateleira-settings-saved'))
    await vi.advanceTimersByTimeAsync(250)
    expect(write).toHaveBeenCalledTimes(2)
    expect(onError).not.toHaveBeenCalled()
    stop()
    window.dispatchEvent(new Event('prateleira-settings-saved'))
    await vi.advanceTimersByTimeAsync(250)
    expect(write).toHaveBeenCalledTimes(2)
  })

  it('restores metadata, shelves and settings from config.json in an empty library', async () => {
    models.clear()
    const settings = { theme: 'dark', defaultViewMode: 'compact', viewer: { autoRotate: true } }
    const shelf = { id: 'shelf', name: 'Coleção', modelIds: ['restored'], createdAt: '2026-01-01', viewMode: 'compact', sortBy: 'date-desc', showcaseDurationMs: 10000 }
    files.set('restored.glb', new Blob(['binary model']))
    files.set('config.json', new Blob([JSON.stringify({ version: 1, globalSettings: settings, shelves: [shelf], models: [
      { ...model('restored'), name: 'Nome original', tags: ['tag'], shelfId: 'shelf', importedAt: '2026-02-01T12:00:00Z' },
    ] })]))
    await expect(syncLocalModelFolder(await selectLocalModelFolder())).resolves.toEqual({ copied: 1, imported: 1, failed: 0 })
    expect(models.get('restored')).toMatchObject({ name: 'Nome original', tags: ['tag'], shelfId: 'shelf', importedAt: '2026-02-01T12:00:00Z' })
    expect(await models.get('restored')!.file!.text()).toBe('binary model')
    expect(tables.shelves.put).toHaveBeenCalledWith(shelf)
    expect(localStorage.setItem).toHaveBeenCalledWith('prateleira-global-settings', JSON.stringify(settings))
  })

  it('leaves an invalid manifest untouched and refuses to synchronize', async () => {
    files.set('config.json', new Blob(['invalid JSON']))
    await expect(syncLocalModelFolder(await selectLocalModelFolder())).rejects.toThrow()
    expect(await files.get('config.json')!.text()).toBe('invalid JSON')
    expect(modelFiles.has('existing.glb')).toBe(false)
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

  it('requires a selected folder and never writes to a default server destination', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(requireLocalModelFolder()).rejects.toThrow('Selecione')
    await expect(copyModelToLocalFolder('existing')).resolves.toBe(false)
    await saveLocalCatalog()
    expect(fetchMock).not.toHaveBeenCalled()
    await selectLocalModelFolder()
    await expect(requireLocalModelFolder()).resolves.toBeUndefined()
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
    expect(chosenFolder.getDirectoryHandle).toHaveBeenCalledWith('models', { create: true })
    expect(modelFiles.has('existing.glb')).toBe(true)
  })

  it('reports pending copies when access is lost and keeps files after unlinking', async () => {
    await syncLocalModelFolder(await selectLocalModelFolder())
    chosenFolder.queryPermission.mockResolvedValue('prompt')
    models.set('existing', model('existing', new Blob(['updated bytes'])))
    await expect(copyModelToLocalFolder('existing')).resolves.toBe(false)
    expect(await modelFiles.get('existing.glb')?.text()).toBe('existing bytes')

    await unsetLocalModelFolder()
    expect(await getLocalModelFolder()).toBeUndefined()
    await expect(copyModelToLocalFolder('existing')).resolves.toBe(false)
    expect(await modelFiles.get('existing.glb')?.text()).toBe('existing bytes')
  })

  it('writes desktop models to the configured library and restores its catalog first', async () => {
    vi.stubGlobal('window', Object.assign(new EventTarget(), { __TAURI_INTERNALS__: {} }))
    tables.invoke.mockImplementation(async command => {
      if (command === 'get_local_library_root') return 'C:\\Library'
      if (command === 'write_local_model') return 'C:\\Library\\models\\native.glb'
      if (command === 'read_local_library') return { catalog: JSON.stringify({ version: 1,
        globalSettings: { theme: 'dark', viewer: {} }, shelves: [], models: [model('native')],
      }), files: [{ name: 'native.glb', bytes: [1, 2, 3] }] }
    })
    await syncNativeLocalFolder()
    expect(models.get('native')?.file?.size).toBe(3)
    expect(models.get('native')?.managedLocalPath).toBe('C:\\Library\\models\\native.glb')
    expect(tables.invoke).toHaveBeenCalledWith('write_local_model', { fileName: 'native.glb', bytes: [1, 2, 3] })
    expect(tables.invoke).toHaveBeenCalledWith('save_system_catalog', { content: expect.any(String) })
  })

  it('restores and saves desktop covers independently of 3D downloads', async () => {
    vi.stubGlobal('window', Object.assign(new EventTarget(), { __TAURI_INTERNALS__: {} }))
    tables.invoke.mockImplementation(async command => {
      if (command === 'get_local_library_root') return 'C:\\Library'
      if (command === 'read_local_library') return { catalog: null, files: [{ name: 'cloud.thumb.png', bytes: [1, 2] }] }
    })
    await syncNativeLocalFolder()
    expect(models.get('cloud')?.file).toBeUndefined()
    expect(models.get('cloud')?.thumbnail?.type).toBe('image/png')
    expect(models.has('cloud.thumb.png')).toBe(false)
    expect(tables.invoke).toHaveBeenCalledWith('write_local_model', { fileName: 'cloud.thumb.png', bytes: [1, 2] })
    tables.invoke.mockClear()
    await saveLocalCatalog()
    expect(tables.invoke).toHaveBeenCalledWith('write_local_model', { fileName: 'cloud.thumb.png', bytes: [1, 2] })
    await deleteModelFromLocalFolder(model('cloud'))
    expect(tables.invoke).toHaveBeenCalledWith('delete_local_model', { fileName: 'cloud.thumb.png' })
  })

  it('deletes model copies in both formats and preserves unrelated files', async () => {
    await syncLocalModelFolder(await selectLocalModelFolder())
    files.set('existing.gltf', new Blob(['old format']))
    files.set('other.glb', new Blob(['other model']))
    modelFiles.set('existing.thumb.png', new Blob(['cover']))
    modelFiles.set('personal.png', new Blob(['unrelated']))
    await deleteModelFromLocalFolder(model('existing'))
    expect([...files.keys()]).toEqual(['config.json', 'other.glb'])
    expect([...modelFiles.keys()]).toEqual(['personal.png'])
    expect(modelFiles.has('existing.glb')).toBe(false)
    await expect(deleteModelFromLocalFolder(model('existing'))).resolves.toBeUndefined()
  })

  it('refuses deletion when the configured folder permission is lost', async () => {
    await syncLocalModelFolder(await selectLocalModelFolder())
    chosenFolder.queryPermission.mockResolvedValue('prompt')
    const removeFromLibrary = vi.fn()
    await expect(deleteModelFromLocalFolder(model('existing'), removeFromLibrary)).rejects.toThrow('Autorize a pasta local')
    expect(removeFromLibrary).not.toHaveBeenCalled()
    expect(modelFiles.has('existing.glb')).toBe(true)
  })

  it('deletes from the default folder even when a selected folder is also configured', async () => {
    vi.stubGlobal('window', { ...window, location: { hostname: 'localhost' } })
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetchMock)
    await syncLocalModelFolder(await selectLocalModelFolder())
    await deleteModelFromLocalFolder(model('existing'))
    expect(modelFiles.has('existing.glb')).toBe(false)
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
      expect(modelFiles.has('existing.glb')).toBe(false)
    })
    await deleteModelFromLocalFolder(model('existing'), removeFromLibrary)
    expect(removeFromLibrary).toHaveBeenCalledOnce()
  })

  it('deletes only tracked native copies and retains the record when native deletion fails', async () => {
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} })
    await deleteModelFromLocalFolder(model('existing'))
    expect(tables.invoke).toHaveBeenCalledWith('delete_local_model', { fileName: 'existing.glb' })
    const nativeModel = { ...model('existing'), managedLocalPath: 'C:\\Models\\existing.glb' }
    await deleteModelFromLocalFolder(nativeModel)
    expect(tables.invoke).toHaveBeenCalledWith('delete_system_model_file', { filePath: nativeModel.managedLocalPath })
    tables.invoke.mockImplementation(async command => {
      if (command === 'get_local_library_root') return 'C:\\Library'
      if (command === 'delete_system_model_file') throw new Error('Arquivo em uso')
    })
    const removeFromLibrary = vi.fn()
    await expect(deleteModelFromLocalFolder(nativeModel, removeFromLibrary)).rejects.toThrow('Arquivo em uso')
    expect(removeFromLibrary).not.toHaveBeenCalled()
  })
})

function model(id: string, file?: Blob): StoredModel {
  return { id, name: id, format: 'glb', createdAt: '2026-12-01', sizeBytes: file?.size ?? 0, tags: [], file }
}
