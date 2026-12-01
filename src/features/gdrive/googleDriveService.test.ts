import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { disconnectGoogle, trashModelBackup } from './googleDriveService'

vi.mock('../../storage/db', () => ({ shelfDatabase: {} }))
vi.mock('../../storage/localModelFolder', () => ({}))

describe('trashModelBackup', () => {
  beforeEach(() => {
    const storage = new Map<string, string>()
    vi.stubGlobal('window', {})
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      removeItem: (key: string) => storage.delete(key),
    })
    disconnectGoogle()
    storage.set('prateleira_gdrive_access_token', 'test-token')
    storage.set('prateleira_gdrive_token_expires', String(Date.now() + 60000))
  })

  afterEach(() => {
    disconnectGoogle()
    vi.unstubAllGlobals()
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
})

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
