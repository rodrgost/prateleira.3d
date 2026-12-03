import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  copyModelToLocalFolder,
  deleteModelFromLocalFolder,
  getLocalModelFolder,
  selectLocalModelFolder,
  syncLocalModelFolder,
  unsetLocalModelFolder,
} from './localModelFolder'
import type { StoredModel } from './db'

type FolderRecord = { id: string; handle: FileSystemDirectoryHandle }

const tables = vi.hoisted(() => ({
  invoke: vi.fn(),
  localFolders: {
    get: vi.fn<() => Promise<FolderRecord | undefined>>(),
    put: vi.fn<(entry: FolderRecord) => Promise<string>>(),
    delete: vi.fn<() => Promise<void>>(),
  },
  models: {
    get: vi.fn<(id: string) => Promise<StoredModel | undefined>>(),
    put: vi.fn<(entry: StoredModel) => Promise<string>>(),
    toCollection: vi.fn(),
  },
}))

vi.mock('./db', () => ({ shelfDatabase: tables }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: tables.invoke }))

describe('local model folder', () => {
  const files = new Map<string, Blob>()
  const models = new Map<string, StoredModel>()
  const chosenFolder = {
    name: 'Modelos',
    values: async function* () {},
    queryPermission: vi.fn<() => Promise<PermissionState>>(),
    isSameEntry: vi.fn(),
    getDirectoryHandle: vi.fn(async () => ({
      values: async function* () {
        for (const [name, blob] of files) {
          yield { kind: 'file', name, getFile: async () => new File([blob], name) }
        }
      },
      removeEntry: async (name: string) => {
        if (!files.delete(name)) throw new DOMException('Missing file', 'NotFoundError')
      },
      getFileHandle: async (name: string) => ({
        createWritable: async () => ({
          write: async (contents: Blob) => { files.set(name, contents) },
          close: async () => undefined,
        }),
      }),
    })),
  }

  beforeEach(() => {
    files.clear()
    models.clear()
    let saved: FolderRecord | undefined
    tables.localFolders.get.mockImplementation(async () => saved)
    tables.localFolders.put.mockImplementation(async (entry) => {
      saved = entry
      return entry.id
    })
    tables.localFolders.delete.mockImplementation(async () => { saved = undefined })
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
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('persists the folder and copies both existing and newly saved files', async () => {
    const handle = await selectLocalModelFolder()
    expect(await getLocalModelFolder()).toBe(handle)
    await expect(syncLocalModelFolder(handle)).resolves.toEqual({ copied: 1, imported: 0, failed: 0 })
    expect(await files.get('existing.glb')?.text()).toBe('existing bytes')
    expect(files.has('cloud.glb')).toBe(false)
    expect(chosenFolder.getDirectoryHandle).toHaveBeenCalledWith('Prateleira 3D', { create: true })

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
    const directory = await chosenFolder.getDirectoryHandle()
    const selected = { ...chosenFolder, ...directory, name: 'Prateleira 3D' }
    selected.isSameEntry.mockResolvedValue(true)
    tables.localFolders.get.mockResolvedValue({ id: 'models', handle: selected as unknown as FileSystemDirectoryHandle })
    chosenFolder.getDirectoryHandle.mockClear()
    await syncLocalModelFolder(selected as unknown as Awaited<ReturnType<typeof selectLocalModelFolder>>)
    expect(chosenFolder.getDirectoryHandle).not.toHaveBeenCalled()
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
    expect([...files.keys()]).toEqual(['other.glb'])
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
