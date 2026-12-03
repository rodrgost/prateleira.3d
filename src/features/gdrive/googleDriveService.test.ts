import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { backupAllDataToDrive, restoreMetadataOnlyFromDrive, disconnectGoogle, getStoredUser, runDriveDeletionWithReconnect, saveStoredUser, trashModelBackup, saveGroundTextureToDrive } from './googleDriveService'
import { groundTextureFile } from '../../storage/groundTextureFiles'

const local = vi.hoisted(() => ({
  requireFolder: vi.fn(async () => undefined),
  saveCatalog: vi.fn(async () => undefined),
  models: vi.fn(async (): Promise<unknown[]> => []), shelfList: vi.fn(async () => []), update: vi.fn(async () => 1),
  get: vi.fn(async () => undefined), put: vi.fn(async () => undefined), shelves: vi.fn(async () => undefined),
}))
vi.mock('../../storage/db', () => ({ shelfDatabase: { models: { get: local.get, put: local.put, toArray: local.models, update: local.update }, shelves: { bulkPut: local.shelves, toArray: local.shelfList } } }))
vi.mock('../../storage/localModelFolder', () => ({ requireLocalModelFolder: local.requireFolder, saveLocalCatalog: local.saveCatalog }))

describe('trashModelBackup', () => {
  beforeEach(() => {
    const storage = new Map<string, string>()
    vi.stubGlobal('window', {})
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    })
    vi.clearAllMocks()
    disconnectGoogle()
    storage.set('prateleira_gdrive_client_id', 'test-client')
    storage.set('prateleira_gdrive_access_token', 'test-token')
    storage.set('prateleira_gdrive_token_expires', String(Date.now() + 60000))
  })

  afterEach(() => {
    disconnectGoogle()
    vi.unstubAllGlobals()
  })

  it.each([false, true])('records the Drive reference after backup (already uploaded: %s)', async (alreadyUploaded) => {
    saveStoredUser({ email: 'owner@example.test' })
    const file = new Blob(['model'])
    local.models.mockResolvedValueOnce([{
      id: 'chair', name: 'Cadeira', format: 'glb', sizeBytes: file.size,
      tags: [], createdAt: '2026-01-01', file,
    }])
    vi.stubGlobal('fetch', async (rawUrl: string) => {
      const url = new URL(rawUrl)
      const query = url.searchParams.get('q') ?? ''
      if (query.startsWith("name='Prateleira 3D'")) return Response.json({ files: [{ id: 'root' }] })
      if (query.startsWith("name='models'")) return Response.json({ files: [{ id: 'models' }] })
      if (query.startsWith("'root' in parents")) return Response.json({ files: [] })
      if (query.startsWith("'models' in parents")) return Response.json({ files: alreadyUploaded ? [{ id: 'binary', name: 'chair.glb', size: String(file.size) }] : [] })
      if (url.pathname === '/upload/drive/v3/files') return Response.json({ id: 'binary' })
      throw new Error(`Unexpected request: ${url}`)
    })
    await backupAllDataToDrive({ globalSettings: { theme: 'dark', defaultViewMode: 'showcase', viewer: {} } })
    expect(local.update).toHaveBeenCalledWith('chair', { driveFileId: 'binary' })
  })

  it('uploads custom base bytes while connected and skips an identical existing image', async () => {
    vi.stubGlobal('navigator', {})
    const image = groundTextureFile('data:image/jpeg;base64,YmFzZQ==')!
    let uploaded = false
    const upload = vi.fn()
    vi.stubGlobal('fetch', async (rawUrl: string, options?: RequestInit) => {
      const url = new URL(rawUrl)
      const query = url.searchParams.get('q') ?? ''
      if (query.startsWith("name='Prateleira 3D'")) return Response.json({ files: [{ id: 'root' }] })
      if (query.startsWith("name='models'")) return Response.json({ files: [{ id: 'models' }] })
      if (query.startsWith("'models' in parents")) return Response.json({ files: uploaded ? [{ id: 'base', name: image.name, size: image.blob.size }] : [] })
      if (url.pathname === '/upload/drive/v3/files') {
        const body = await (options!.body as Blob).text()
        expect(body).toContain(image.name)
        expect(body).toContain('image/jpeg')
        expect(body).toContain('base')
        upload()
        uploaded = true
        return Response.json({ id: 'base', name: image.name })
      }
      throw new Error(`Unexpected request: ${url}`)
    })
    await expect(saveGroundTextureToDrive(image)).resolves.toBe(true)
    await expect(saveGroundTextureToDrive(image)).resolves.toBe(true)
    expect(upload).toHaveBeenCalledOnce()
  })

  it('leaves custom bases local when Drive is disconnected', async () => {
    disconnectGoogle()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    await expect(saveGroundTextureToDrive(groundTextureFile('data:image/jpeg;base64,YmFzZQ==')!)).resolves.toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('persists the local JSON after a light Drive sync and before reporting completion', async () => {
    saveStoredUser({ email: 'owner@example.test' })
    const config = {
      models: [{ id: 'chair', name: 'Cadeira', format: 'glb', tags: [], createdAt: '2026-01-01', importedAt: '2026-02-01' }],
      shelves: [{ id: 'shelf', name: 'Sala', modelIds: ['chair'], viewMode: 'compact', sortBy: 'date-desc', showcaseDurationMs: 15000 }],
      globalSettings: { theme: 'dark', defaultViewMode: 'showcase', viewer: { autoRotate: true }, libraryPreferences: { all: { viewMode: 'compact' } } },
    }
    vi.stubGlobal('fetch', async (rawUrl: string) => {
      const url = new URL(rawUrl)
      const query = url.searchParams.get('q') ?? ''
      if (query.startsWith("name='Prateleira 3D'")) return Response.json({ files: [{ id: 'root' }] })
      if (query.startsWith("name='models'")) return Response.json({ files: [{ id: 'models' }] })
      if (query.startsWith("'root' in parents")) return Response.json({ files: [{ id: 'config', name: 'config.json' }] })
      if (query.startsWith("'models' in parents")) return Response.json({ files: [{ id: 'binary', name: 'chair.glb' }, { id: 'cover', name: 'chair.thumb.png' }] })
      if (url.pathname === '/drive/v3/files/config') return Response.json(config)
      if (url.pathname === '/drive/v3/files/cover') return new Response(new Blob(['cover'], { type: 'image/png' }))
      throw new Error(`Unexpected request: ${url}`)
    })
    const progress = vi.fn()
    await restoreMetadataOnlyFromDrive({ onProgress: progress })
    expect(local.requireFolder).toHaveBeenCalledOnce()
    expect(local.put).toHaveBeenCalledWith(expect.objectContaining({ id: 'chair', inCloud: true, driveFileId: 'binary' }))
    expect(local.put).toHaveBeenCalledWith(expect.objectContaining({ importedAt: '2026-02-01' }))
    expect(local.shelves).toHaveBeenCalledWith(config.shelves)
    expect(JSON.parse(localStorage.getItem('prateleira-global-settings')!)).toEqual(config.globalSettings)
    const persisted = local.put.mock.calls[0] as unknown as [{ thumbnail: Blob }]
    expect(await persisted[0].thumbnail.text()).toBe('cover')
    expect(local.saveCatalog).toHaveBeenCalledOnce()
    expect(local.saveCatalog.mock.invocationCallOrder[0]).toBeGreaterThan(local.shelves.mock.invocationCallOrder[0])
    expect(progress.mock.lastCall?.[0].phase).toBe('complete')
    expect(progress.mock.invocationCallOrder.at(-1)).toBeGreaterThan(local.saveCatalog.mock.invocationCallOrder[0])
  })

  it('removes the model from the manifest and sends only its backup files to the trash', async () => {
    const drive = mockDrive()

    await expect(trashModelBackup('chair')).resolves.toBe(true)

    expect(drive.getManifest()).toEqual({
      models: [{ id: 'table' }],
      shelves: [{ id: 'shelf', modelIds: ['table'] }],
    })
    expect(drive.activeFiles().map((file) => file.name)).toEqual(['table.glb', 'personal.png'])
    expect(drive.trashRequests).toEqual(['chair-glb', 'chair-gltf', 'chair-thumbnail'])
    await expect(trashModelBackup('chair')).resolves.toBe(false)
  })

  it('finishes a partial deletion on retry without updating unrelated files', async () => {
    const drive = mockDrive('chair-thumbnail')

    await expect(trashModelBackup('chair')).rejects.toThrow('Falha ao excluir arquivo')
    expect(drive.activeFiles().map((file) => file.name)).toContain('chair.thumb.png')
    await expect(trashModelBackup('chair')).resolves.toBe(true)

    expect(drive.trashRequests).toEqual(['chair-glb', 'chair-gltf', 'chair-thumbnail', 'chair-thumbnail'])
    expect(drive.activeFiles().map((file) => file.name)).toEqual(['table.glb', 'personal.png'])
  })

  it('requires reconnection before changing any files without an active token', async () => {
    disconnectGoogle()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(trashModelBackup('chair')).rejects.toThrow('Reconecte')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('opens the connection immediately for an expired session and continues deletion once connected', async () => {
    localStorage.removeItem('prateleira_gdrive_access_token')
    saveStoredUser({ email: 'owner@example.test' })
    const popup = mockGooglePopup((config) => {
      expect(config.login_hint).toBe('owner@example.test')
      config.callback({ access_token: 'renewed-token' })
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ email: 'owner@example.test' })))
    const remove = vi.fn().mockResolvedValue(true)
    const onReconnect = vi.fn()

    const deletion = runDriveDeletionWithReconnect(remove, onReconnect)
    expect(popup).toHaveBeenCalledTimes(1)
    expect(remove).not.toHaveBeenCalled()
    await expect(deletion).resolves.toBe(true)
    expect(remove).toHaveBeenCalledTimes(1)
    expect(onReconnect).toHaveBeenCalledTimes(1)
  })

  it('attempts reconnection only once after a Drive authentication error', async () => {
    saveStoredUser({ email: 'owner@example.test' })
    const popup = mockGooglePopup((config) => config.callback({ access_token: 'renewed-token' }))
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(Response.json({ email: 'owner@example.test' }))
      .mockResolvedValueOnce(new Response(null, { status: 401 })))
    const remove = vi.fn(() => trashModelBackup('chair'))

    await expect(runDriveDeletionWithReconnect(remove, vi.fn())).rejects.toThrow('sessão do Google Drive expirou')
    expect(remove).toHaveBeenCalledTimes(2)
    expect(popup).toHaveBeenCalledTimes(1)
  })

  it('keeps the deletion pending when the popup is blocked or the account is different', async () => {
    localStorage.removeItem('prateleira_gdrive_access_token')
    saveStoredUser({ email: 'owner@example.test' })
    const remove = vi.fn()

    mockGooglePopup((config) => config.error_callback?.({ type: 'popup_failed_to_open' }))
    await expect(runDriveDeletionWithReconnect(remove, vi.fn())).rejects.toThrow('bloqueou a janela')
    mockGooglePopup((config) => config.callback({ access_token: 'other-token' }))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ email: 'other@example.test' })))
    await expect(runDriveDeletionWithReconnect(remove, vi.fn())).rejects.toThrow('mesma conta')

    expect(remove).not.toHaveBeenCalled()
    expect(getStoredUser()?.email).toBe('owner@example.test')
  })
})

type GoogleTokenClientConfig = Parameters<NonNullable<Window['google']>['accounts']['oauth2']['initTokenClient']>[0]

function mockGooglePopup(open: (config: GoogleTokenClientConfig) => void) {
  const popup = vi.fn(open)
  vi.stubGlobal('window', { google: { accounts: { oauth2: {
    initTokenClient: (config: GoogleTokenClientConfig) => ({ requestAccessToken: () => popup(config) }),
  } } } })
  return popup
}

function mockDrive(failOnceFor?: string) {
  let manifest = {
    models: [{ id: 'chair' }, { id: 'table' }],
    shelves: [{ id: 'shelf', modelIds: ['chair', 'table'] }],
  }
  let files = [
    { id: 'chair-glb', name: 'chair.glb' },
    { id: 'chair-gltf', name: 'chair.gltf' },
    { id: 'chair-thumbnail', name: 'chair.thumb.png' },
    { id: 'table-glb', name: 'table.glb' },
    { id: 'personal', name: 'personal.png' },
  ]
  const trashRequests: string[] = []
  vi.stubGlobal('fetch', async (rawUrl: string, init: RequestInit = {}) => {
    const url = new URL(rawUrl)
    const query = url.searchParams.get('q') ?? ''
    if (query.startsWith("name='Prateleira 3D'")) return Response.json({ files: [{ id: 'root-folder' }] })
    if (query.startsWith("name='models'")) return Response.json({ files: [{ id: 'models-folder' }] })
    if (query.startsWith("'root-folder' in parents")) return Response.json({ files: [{ id: 'config', name: 'config.json' }] })
    if (query.startsWith("'models-folder' in parents")) return Response.json({ files })
    if (url.pathname === '/drive/v3/files/config' && url.searchParams.get('alt') === 'media') {
      return Response.json(manifest)
    }
    if (url.pathname === '/upload/drive/v3/files/config' && init.method === 'PATCH') {
      const body = await (init.body as Blob).text()
      const boundary = new Headers(init.headers).get('Content-Type')!.split('boundary=')[1]
      const json = body.split(`--${boundary}`)[2].split('\r\n\r\n')[1].trim()
      manifest = JSON.parse(json)
      return Response.json({ id: 'config' })
    }
    if (url.pathname.startsWith('/drive/v3/files/') && init.method === 'PATCH') {
      const id = url.pathname.split('/').pop()!
      expect(JSON.parse(init.body as string)).toEqual({ trashed: true })
      trashRequests.push(id)
      if (id === failOnceFor) {
        failOnceFor = undefined
        return new Response(null, { status: 503 })
      }
      files = files.filter((file) => file.id !== id)
      return Response.json({ id, trashed: true })
    }
    throw new Error(`Unexpected Drive request: ${init.method ?? 'GET'} ${url}`)
  })
  return { trashRequests, getManifest: () => manifest, activeFiles: () => files }
}
