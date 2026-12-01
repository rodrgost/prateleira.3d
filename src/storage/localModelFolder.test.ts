import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  copyModelToLocalFolder,
  getLocalModelFolder,
  selectLocalModelFolder,
  syncLocalModelFolder,
  unsetLocalModelFolder,
} from './localModelFolder'
import type { StoredModel } from './db'

type FolderRecord = { id: string; handle: FileSystemDirectoryHandle }

const tables = vi.hoisted(() => ({
  localFolders: {
    get: vi.fn<() => Promise<FolderRecord | undefined>>(),
    put: vi.fn<(entry: FolderRecord) => Promise<string>>(),
    delete: vi.fn<() => Promise<void>>(),
  },
  models: {
    get: vi.fn<(id: string) => Promise<StoredModel | undefined>>(),
    toCollection: () => ({ primaryKeys: async () => ['existing', 'cloud'] }),
  },
}))

vi.mock('./db', () => ({ shelfDatabase: tables }))

describe('local model folder', () => {
  const files = new Map<string, Blob>()
  const models = new Map<string, StoredModel>()
  const chosenFolder = {
    name: 'Modelos',
    queryPermission: vi.fn<() => Promise<PermissionState>>(),
    isSameEntry: vi.fn(),
    getDirectoryHandle: vi.fn(async () => ({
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
    await expect(syncLocalModelFolder(handle)).resolves.toEqual({ copied: 1, failed: 0 })
    expect(await files.get('existing.glb')?.text()).toBe('existing bytes')
    expect(files.has('cloud.glb')).toBe(false)
    expect(chosenFolder.getDirectoryHandle).toHaveBeenCalledWith('Prateleira 3D', { create: true })

    models.set('new', model('new', new Blob(['new bytes'])))
    await expect(copyModelToLocalFolder('new')).resolves.toBe(true)
    expect(await files.get('new.glb')?.text()).toBe('new bytes')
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
})

function model(id: string, file?: Blob): StoredModel {
  return { id, name: id, format: 'glb', createdAt: '2026-12-01', sizeBytes: file?.size ?? 0, tags: [], file }
}
