import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Box,
  Cloud,
  Download,
  Eye,
  FolderPlus,
  Grid3X3,
  LayoutGrid,
  Library,
  Moon,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCw,
  Search,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { validateModelFile } from '../domain/fileValidation'
import { generateModelThumbnail } from '../domain/thumbnail'
import { rotateGlbModel } from '../domain/modelTransform'
import type { GlobalSettings, LibraryPreferences, LibraryViewMode, ModelAsset, Shelf, ShelfViewerSettings, SortOption } from '../domain/types'
import { getModelImportTime } from '../domain/modelDates'
import { shelfDatabase } from '../storage/db'
import { createCatalogBackup } from '../storage/catalogBackup'
import { hasConfiguredLocalFolder, localFolderChangedEvent, copyModelToLocalFolder, deleteModelFromLocalFolder, getLocalStorageSummary, watchLocalCatalog, type LocalStorageSummary } from '../storage/localModelFolder'
import {
  getStoredGlobalSettings,
  resolveViewerSettings,
  resolveLibraryPreferences,
  saveStoredGlobalSettings,
} from '../storage/settingsStorage'
import { LocalModelFolderSettings } from '../features/settings/LocalModelFolderSettings'
import { GlobalSettingsModal } from '../features/settings/GlobalSettingsModal'
import { ShelfSettingsBar } from '../features/settings/ShelfSettingsBar'
import { AiModelGeneratorModal } from '../features/generator/AiModelGeneratorModal'
import { EditorPage } from '../features/editor/EditorPage'
import { ModelViewerModal } from '../features/viewer/ModelViewerModal'
import { ShelfShowcaseModal } from '../features/viewer/ShelfShowcaseModal'
import {
  ensureModelFileDownloaded,
  getStoredUser,
  isGoogleConnected,
  loadGoogleScript,
  runDriveDeletionWithReconnect,
  runDriveLibraryOperation,
  trashModelBackup,
} from '../features/gdrive/googleDriveService'
import { usePwaInstall } from '../pwa'
import type { GDriveActivity } from '../features/gdrive/types'
import { launchDesktopPet, isTauriEnvironment } from '../features/desktop-pet/desktopPetService'
import { ImportLocationModal } from '../features/import/ImportLocationModal'
import {
  type SelectedImportItem,
  getStoredImportPreference,
  processFileForImport,
  select3DFilesNative,
} from '../features/import/importService'

export function App() {
  const { isInstallable, promptInstall } = usePwaInstall()

  const [localFolderRequired, setLocalFolderRequired] = useState(true)
  const requiredFolderDialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (localFolderRequired) requiredFolderDialogRef.current?.showModal()
  }, [localFolderRequired])

  useEffect(() => {
    let active = true
    const check = () => {
      void hasConfiguredLocalFolder().then(configured => { if (active) setLocalFolderRequired(!configured) })
        .catch(() => { if (active) setLocalFolderRequired(true) })
    }
    check()
    window.addEventListener(localFolderChangedEvent, check)
    return () => { active = false; window.removeEventListener(localFolderChangedEvent, check) }
  }, [])

  const [activePage, setActivePage] = useState<'library' | 'editor'>('library')
  const [globalSettings, setGlobalSettings] = useState<GlobalSettings>(() => getStoredGlobalSettings())
  const [showGlobalSettingsModal, setShowGlobalSettingsModal] = useState(false)
  const [settingsInitialTab, setSettingsInitialTab] = useState<'viewer' | 'appearance' | 'storage' | 'gdrive' | 'ai'>('viewer')
  const [showAiGeneratorModal, setShowAiGeneratorModal] = useState(false)
  const [generationActivity, setGenerationActivity] = useState('')
  const [driveActivity, setDriveActivity] = useState<GDriveActivity | null>(null)
  const [showImportLocationModal, setShowImportLocationModal] = useState(false)
  const [pendingImportItems, setPendingImportItems] = useState<SelectedImportItem[]>([])

  const [activeShelfId, setActiveShelfId] = useState('all')
  const [query, setQuery] = useState('')
  const [models, setModels] = useState<ModelAsset[]>([])
  const [shelves, setShelves] = useState<Shelf[]>([])
  const activeShelf = shelves.find((shelf) => shelf.id === activeShelfId)
  const { viewMode, sortBy } = resolveLibraryPreferences(activeShelfId, activeShelf, globalSettings)
  const [message, setMessage] = useState('')
  const [isProcessing, setIsProcessing] = useState(false)

  // Auto-dismiss message after 5 seconds when not processing
  useEffect(() => {
    if (!message || isProcessing) return
    const timer = setTimeout(() => {
      setMessage('')
    }, 5000)
    return () => clearTimeout(timer)
  }, [message, isProcessing])

  const [selectedModel, setSelectedModel] = useState<ModelAsset | null>(null)
  const [selectedModelUrl, setSelectedModelUrl] = useState('')
  const [thumbnailUrls, setThumbnailUrls] = useState<Record<string, string>>({})
  const [shelfDialog, setShelfDialog] = useState<{ mode: 'create' } | null>(null)
  const [shelfName, setShelfName] = useState('')
  const [editingShelf, setEditingShelf] = useState<{ id: string; name: string } | null>(null)
  const [localStorageSummary, setLocalStorageSummary] = useState<LocalStorageSummary>({ path: 'Consultando armazenamento…' })
  const [storageUsed, setStorageUsed] = useState('calculando')

  const [editingModelId, setEditingModelId] = useState<string | null>(null)
  const [editingModelName, setEditingModelName] = useState('')

  const [theme, setTheme] = useState<'light' | 'dark'>(() => globalSettings.theme || 'dark')

  const [showcaseShelf, setShowcaseShelf] = useState<{
    shelfId: string
    shelfName: string
    models: ModelAsset[]
    settings: ShelfViewerSettings
  } | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const thumbnailUrlsRef = useRef<Record<string, string>>({})
  const deletingModelRef = useRef(false)

  useEffect(() => watchLocalCatalog((error) => {
    console.error('Falha ao salvar catálogo local:', error)
    setMessage(error instanceof Error ? error.message : 'Não foi possível atualizar o config.json local. Confira a pasta nas configurações.')
  }), [])

  // Theme effect
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  const toggleTheme = () => {
    const nextTheme: 'light' | 'dark' = theme === 'dark' ? 'light' : 'dark'
    setTheme(nextTheme)
    const updated: GlobalSettings = { ...globalSettings, theme: nextTheme }
    setGlobalSettings(updated)
    saveStoredGlobalSettings(updated)
  }

  // Load initial data
  const reloadAllData = useCallback(async () => {
    setIsProcessing(true)
    const [storedModels, storedShelves] = await Promise.all([
      shelfDatabase.models.toArray(),
      shelfDatabase.shelves.toArray(),
    ])
    setModels(storedModels)
    setShelves(storedShelves)

    const loadedThumbnails = Object.fromEntries(
      storedModels.filter((model) => model.thumbnail).map((model) => [model.id, URL.createObjectURL(model.thumbnail!)])
    )
    Object.values(thumbnailUrlsRef.current).forEach((url) => URL.revokeObjectURL(url))
    thumbnailUrlsRef.current = loadedThumbnails
    setThumbnailUrls(loadedThumbnails)

    const storedGlobal = getStoredGlobalSettings()
    setGlobalSettings(storedGlobal)
    setTheme(storedGlobal.theme || 'dark')
    setIsProcessing(false)
  }, [])

  useEffect(() => {
    void reloadAllData()
  }, [reloadAllData])

  useEffect(() => {
    if (getStoredUser()) void loadGoogleScript().catch(() => undefined)
  }, [])

  useEffect(() => {
    return () => {
      Object.values(thumbnailUrlsRef.current).forEach((url) => URL.revokeObjectURL(url))
    }
  }, [])

  // Storage calculation
  useEffect(() => {
    const updateStorage = async () => {
      const estimate = await navigator.storage?.estimate()
      if (estimate?.usage) setStorageUsed(formatBytes(estimate.usage))
      else if (models.length === 0) setStorageUsed('nenhum arquivo')
    }
    void updateStorage()
  }, [models])

  useEffect(() => {
    let cancelled = false
    void getLocalStorageSummary()
      .then((summary) => { if (!cancelled) setLocalStorageSummary(summary) })
      .catch(() => { if (!cancelled) setLocalStorageSummary({ path: 'Armazenamento local', note: 'Não foi possível consultar. Confira a pasta nas configurações.' }) })
    return () => { cancelled = true }
  }, [models, showGlobalSettingsModal])

  // ESC key handler
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setSelectedModel(null)
        setShowcaseShelf(null)
        setShelfDialog(null)
        setShowGlobalSettingsModal(false)
        setShowAiGeneratorModal(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  // Selected Model URL loader
  useEffect(() => {
    let objectUrl = ''
    if (selectedModel) {
      setIsProcessing(true)
      setMessage(`Carregando modelo 3D "${selectedModel.name}"...`)
      ensureModelFileDownloaded(selectedModel.id)
        .then((fileBlob) => {
          if (fileBlob) {
            objectUrl = URL.createObjectURL(fileBlob)
            setSelectedModelUrl(objectUrl)
            setModels((prev) =>
              prev.map((m) => (m.id === selectedModel.id ? { ...m, inCloud: false } : m))
            )
            setMessage('')
          } else {
            setMessage('Não foi possível carregar o arquivo 3D do modelo.')
          }
        })
        .catch((err) => {
          console.error(err)
          setMessage('Erro ao carregar modelo 3D do Google Drive.')
        })
        .finally(() => {
          setIsProcessing(false)
        })
    } else {
      setSelectedModelUrl('')
    }
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [selectedModel])

  // Handle items selected for import (check user preference or ask)
  function handleSelectedItems(items: SelectedImportItem[]) {
    if (items.length === 0) return

    // No navegador web (sem Tauri), não há acesso ao sistema de arquivos do computador;
    // os arquivos são salvos diretamente no IndexedDB da prateleira sem exibir modal de mover pastas.
    if (!isTauriEnvironment()) {
      void executeImport(items, false)
      return
    }

    const preference = getStoredImportPreference()
    if (preference !== 'ask') {
      void executeImport(items, preference === 'move')
    } else {
      setPendingImportItems(items)
      setShowImportLocationModal(true)
    }
  }

  // Execute import operation
  async function executeImport(items: SelectedImportItem[], moveToSystemFolder: boolean, destinationId = activeShelfId) {
    setIsProcessing(true)
    setMessage('Importando modelo(s) 3D...')
    const imported: ModelAsset[] = []
    let folderCopyFailures = 0
    const targetShelf = shelves.find((shelf) => shelf.id === destinationId)

    for (const item of items) {
      try {
        const processed = await processFileForImport(item, moveToSystemFolder)
        const fileToValidate =
          processed.blob instanceof File
            ? processed.blob
            : new File([processed.blob], processed.name, { type: processed.blob.type })
        const validation = await validateModelFile(fileToValidate)
        if (!validation.valid) {
          setMessage(validation.message)
          continue
        }
        const importedAt = new Date().toISOString()
        const model: ModelAsset = {
          id: crypto.randomUUID(),
          name: item.name || processed.name.replace(/\.(glb|gltf)$/i, ''),
          format: validation.format,
          sizeBytes: processed.blob.size,
          tags: [],
          createdAt: importedAt,
          importedAt,
        }
        const targetSettings = resolveViewerSettings(targetShelf?.settings, globalSettings, theme)
        const thumbnail = await generateModelThumbnail(processed.blob, targetSettings)
        const updatedShelf = await shelfDatabase.transaction('rw', shelfDatabase.models, shelfDatabase.shelves, async () => {
          const shelf = targetShelf && await shelfDatabase.shelves.get(targetShelf.id)
          model.shelfId = shelf?.id
          await shelfDatabase.models.put({
            ...model, file: processed.blob, thumbnail: thumbnail ?? undefined,
            managedLocalPath: processed.wasMoved ? processed.finalPath : undefined,
          })
          if (!shelf) return
          const updated = { ...shelf, modelIds: [...(shelf.modelIds || []), model.id] }
          await shelfDatabase.shelves.put(updated)
          return updated
        })
        if (updatedShelf) {
          setShelves((current) => current.map((shelf) => shelf.id === updatedShelf.id ? updatedShelf : shelf))
        }
        if (!await copyModelToLocalFolder(model.id)) folderCopyFailures++

        if (thumbnail) {
          const url = URL.createObjectURL(thumbnail)
          thumbnailUrlsRef.current[model.id] = url
          setThumbnailUrls((current) => ({ ...current, [model.id]: url }))
        }
        imported.push(model)
      } catch (err: any) {
        console.error('Erro ao importar item:', err)
        setMessage(`Erro ao importar ${item.name}: ${err?.message || err}`)
      }
    }

    if (imported.length > 0) {
      setModels((current) => [...imported, ...current])
      setMessage(
        `${imported.length} modelo(s) importado(s)${
          moveToSystemFolder ? ' e movido(s) para a pasta da biblioteca' : ''
        } com sucesso.` + (folderCopyFailures
          ? ` ${folderCopyFailures} cópia(s) pendente(s) na pasta local. Sincronize em Armazenamento.`
          : '')
      )
    }

    setIsProcessing(false)
    return imported
  }

  // Import files wrapper
  async function importFiles(files: FileList | File[]) {
    const items: SelectedImportItem[] = Array.from(files).map((file) => ({
      file,
      filePath: (file as any).path,
      name: file.name.replace(/\.(glb|gltf)$/i, ''),
      sizeBytes: file.size,
    }))
    handleSelectedItems(items)
  }

  // Model rotate 90°
  async function handleRotate90(model: ModelAsset) {
    try {
      setIsProcessing(true)
      const fileBlob = await ensureModelFileDownloaded(model.id)
      if (!fileBlob) {
        setMessage('Não foi possível obter o arquivo 3D para rotacionar.')
        return
      }
      const targetShelf = model.shelfId ? shelves.find((s) => s.id === model.shelfId) : undefined
      const targetSettings = resolveViewerSettings(targetShelf?.settings, globalSettings, theme)
      const rotatedFile = await rotateGlbModel(fileBlob, Math.PI / 2, model.name)
      const newThumbnail = await generateModelThumbnail(rotatedFile, targetSettings)

      const updated = await shelfDatabase.models.update(model.id, {
        file: rotatedFile,
        format: 'glb',
        thumbnail: newThumbnail ?? undefined,
        sizeBytes: rotatedFile.size,
      })
      if (!updated) return
      const copied = await copyModelToLocalFolder(model.id)

      if (newThumbnail) {
        if (thumbnailUrlsRef.current[model.id]) {
          URL.revokeObjectURL(thumbnailUrlsRef.current[model.id])
        }
        const url = URL.createObjectURL(newThumbnail)
        thumbnailUrlsRef.current[model.id] = url
        setThumbnailUrls((current) => ({ ...current, [model.id]: url }))
      }

      setModels((current) =>
        current.map((m) => (m.id === model.id ? { ...m, format: 'glb', sizeBytes: rotatedFile.size } : m))
      )
      setMessage(`Modelo "${model.name}" rotacionado 90°.` + (copied
        ? ''
        : ' A cópia na pasta local ficou pendente. Sincronize em Armazenamento.'))
    } catch (err) {
      console.error(err)
      setMessage('Erro ao rotacionar modelo 3D.')
    } finally {
      setIsProcessing(false)
    }
  }

  // Regenerate all thumbnails
  async function regenerateAllThumbnails() {
    try {
      setIsProcessing(true)
      setMessage('Gerando novas miniaturas em alta resolução...')

      const storedModels = await shelfDatabase.models.toArray()
      let count = 0
      for (let i = 0; i < storedModels.length; i++) {
        const stored = storedModels[i]
        if (!stored.file) continue
        setMessage(`Atualizando miniatura (${i + 1}/${storedModels.length}): ${stored.name}...`)
        const modelShelf = stored.shelfId ? shelves.find((s) => s.id === stored.shelfId) : undefined
        const modelSettings = resolveViewerSettings(modelShelf?.settings, globalSettings, theme)
        const newThumbnail = await generateModelThumbnail(stored.file, modelSettings)
        if (newThumbnail) {
          if (!await shelfDatabase.models.update(stored.id, { thumbnail: newThumbnail })) continue
          if (thumbnailUrlsRef.current[stored.id]) {
            URL.revokeObjectURL(thumbnailUrlsRef.current[stored.id])
          }
          const url = URL.createObjectURL(newThumbnail)
          thumbnailUrlsRef.current[stored.id] = url
          setThumbnailUrls((current) => ({ ...current, [stored.id]: url }))
          count++
        }
      }

      setMessage(`Miniaturas verticais atualizadas com sucesso (${count} modelos).`)
    } catch (err) {
      console.error('Erro ao regenerar todas as miniaturas:', err)
      setMessage('Erro ao atualizar miniaturas.')
    } finally {
      setIsProcessing(false)
    }
  }

  // Regenerate thumbnails for a specific shelf
  async function regenerateShelfThumbnails(shelfId: string, customSettings?: ShelfViewerSettings) {
    try {
      setIsProcessing(true)
      setMessage('Atualizando miniaturas com o ambiente configurado...')

      const targetShelf = shelves.find((s) => s.id === shelfId)
      const shelfSettings = customSettings || targetShelf?.settings
      const resolvedSettings = resolveViewerSettings(shelfSettings, globalSettings, theme)

      let targetModels: ModelAsset[] = []
      if (shelfId === 'all') {
        targetModels = models
      } else if (shelfId === 'unassigned') {
        targetModels = unassignedModels
      } else if (targetShelf) {
        if (targetShelf.modelIds && targetShelf.modelIds.length > 0) {
          const idMap = new Map(models.map((m) => [m.id, m]))
          const shelfModels = targetShelf.modelIds.map((id) => idMap.get(id)).filter(Boolean) as ModelAsset[]
          const unlistedShelfModels = models.filter((m) => m.shelfId === shelfId && !targetShelf.modelIds.includes(m.id))
          targetModels = [...shelfModels, ...unlistedShelfModels]
        } else {
          targetModels = models.filter((m) => m.shelfId === shelfId)
        }
      }

      if (targetModels.length === 0) {
        setMessage('Nenhum modelo encontrado nesta biblioteca para atualizar.')
        return
      }

      let count = 0
      for (let i = 0; i < targetModels.length; i++) {
        const m = targetModels[i]
        setMessage(`Atualizando miniatura (${i + 1}/${targetModels.length}): ${m.name}...`)
        const stored = await shelfDatabase.models.get(m.id)
        if (stored?.file) {
          const thumb = await generateModelThumbnail(stored.file, resolvedSettings)
          if (thumb) {
            if (!await shelfDatabase.models.update(stored.id, { thumbnail: thumb })) continue
            if (thumbnailUrlsRef.current[m.id]) {
              URL.revokeObjectURL(thumbnailUrlsRef.current[m.id])
            }
            const url = URL.createObjectURL(thumb)
            thumbnailUrlsRef.current[m.id] = url
            setThumbnailUrls((current) => ({ ...current, [m.id]: url }))
            count++
          }
        }
      }
      setMessage(`Miniaturas atualizadas com o novo ambiente (${count} modelos).`)
    } catch (err) {
      console.error('Erro ao atualizar miniaturas da prateleira:', err)
      setMessage('Erro ao atualizar miniaturas.')
    } finally {
      setIsProcessing(false)
    }
  }

  // Save model name
  async function saveModelName(model: ModelAsset) {
    const trimmed = editingModelName.trim()
    if (!trimmed || trimmed === model.name) {
      setEditingModelId(null)
      return
    }
    await updateModel(model, { name: trimmed })
    setEditingModelId(null)
  }

  // Shelf operations
  async function saveShelf() {
    const name = shelfName.trim()
    if (!name) return
    const shelf: Shelf = {
      id: crypto.randomUUID(),
      name,
      modelIds: [],
      createdAt: new Date().toISOString(),
    }
    await shelfDatabase.shelves.put(shelf)
    setShelves((current) => [...current, shelf])
    setActiveShelfId(shelf.id)
    setShelfDialog(null)
    setShelfName('')
  }

  async function saveShelfTitle(shelf: Shelf, value: string) {
    const name = value.trim()
    setEditingShelf(null)
    if (!name || name === shelf.name) return
    try {
      const updatedShelf = { ...shelf, name }
      await shelfDatabase.shelves.put(updatedShelf)
      setShelves(current => current.map(item => item.id === shelf.id ? { ...item, name } : item))
    } catch {
      setMessage('Não foi possível renomear a biblioteca. Tente novamente.')
    }
  }

  async function deleteShelf(shelf: Shelf) {
    if (!window.confirm(`Excluir a biblioteca “${shelf.name}”? Os modelos ficarão sem biblioteca.`)) return
    await shelfDatabase.transaction('rw', shelfDatabase.shelves, shelfDatabase.models, async () => {
      const shelfModels = await shelfDatabase.models.where('shelfId').equals(shelf.id).toArray()
      await Promise.all(shelfModels.map((model) => shelfDatabase.models.update(model.id, { shelfId: undefined })))
      await shelfDatabase.shelves.delete(shelf.id)
    })
    setShelves((current) => current.filter((item) => item.id !== shelf.id))
    setModels((current) => current.map((model) => (model.shelfId === shelf.id ? { ...model, shelfId: undefined } : model)))
    setActiveShelfId('all')
  }

  async function updateModel(model: ModelAsset, changes: Partial<ModelAsset>) {
    const updatedModel = { ...model, ...changes }
    await shelfDatabase.models.update(model.id, changes)
    setModels((current) => current.map((item) => (item.id === model.id ? updatedModel : item)))
  }

  async function moveModelInShelf(model: ModelAsset, direction: 'up' | 'down') {
    const shelf = shelves.find((item) => item.id === model.shelfId)
    if (!shelf) return
    const index = shelf.modelIds.indexOf(model.id)
    const delta = direction === 'up' ? -1 : 1
    const nextIndex = index + delta
    if (index < 0 || nextIndex < 0 || nextIndex >= shelf.modelIds.length) return
    const modelIds = [...shelf.modelIds]
    ;[modelIds[index], modelIds[nextIndex]] = [modelIds[nextIndex], modelIds[index]]
    const updatedShelf = { ...shelf, modelIds }
    await shelfDatabase.shelves.put(updatedShelf)
    setShelves((current) => current.map((item) => (item.id === shelf.id ? updatedShelf : item)))
  }

  async function deleteModel(model: ModelAsset) {
    if (isProcessing || deletingModelRef.current) return
    const hasDriveAccount = isGoogleConnected() || Boolean(getStoredUser())
    const driveNotice = hasDriveAccount ? ' A cópia no Google Drive, se existir, irá para a lixeira.' : ''
    if (!window.confirm(`Excluir o modelo “${model.name}”? A cópia na pasta local configurada também será excluída.${driveNotice}`)) return
    deletingModelRef.current = true
    setIsProcessing(true)
    let removedFromDrive = false
    let reconnectAttempted = false
    const remove = () => runDriveLibraryOperation(async () => {
      const trashed = hasDriveAccount && await trashModelBackup(model.id)
      const storedModel = await shelfDatabase.models.get(model.id)
      await deleteModelFromLocalFolder(storedModel ?? model, async () => {
        await shelfDatabase.transaction('rw', shelfDatabase.models, shelfDatabase.shelves, async () => {
          await shelfDatabase.models.delete(model.id)
          await shelfDatabase.shelves.toCollection().filter((shelf) => shelf.modelIds?.includes(model.id))
            .modify((shelf) => { shelf.modelIds = shelf.modelIds.filter((id) => id !== model.id) })
        })
      })
      return trashed
    })
    try {
      removedFromDrive = hasDriveAccount
        ? await runDriveDeletionWithReconnect(remove, () => {
            reconnectAttempted = true
            setMessage('Reconectando ao Google Drive para concluir a exclusão...')
          })
        : await remove()
    } catch (error) {
      if (reconnectAttempted && !isGoogleConnected()) {
        setSettingsInitialTab('gdrive')
        setShowGlobalSettingsModal(true)
      }
      setMessage(`O modelo continua na biblioteca. ${error instanceof Error ? error.message : 'Não foi possível concluir a exclusão.'}`)
      return
    } finally {
      deletingModelRef.current = false
      setIsProcessing(false)
    }
    setModels((current) => current.filter((item) => item.id !== model.id))
    setShelves((current) => current.map((shelf) => ({ ...shelf, modelIds: shelf.modelIds.filter((id) => id !== model.id) })))
    const thumbnailUrl = thumbnailUrlsRef.current[model.id]
    if (thumbnailUrl) {
      URL.revokeObjectURL(thumbnailUrl)
      delete thumbnailUrlsRef.current[model.id]
      setThumbnailUrls((current) => {
        const next = { ...current }
        delete next[model.id]
        return next
      })
    }
    setMessage(`${model.name} excluído.` + (removedFromDrive ? ' Backup removido da pasta do Google Drive.' : ''))
  }

  async function moveToShelf(model: ModelAsset, shelfId: string | undefined) {
    if (model.shelfId === shelfId) return
    const origin = shelves.find((shelf) => shelf.id === model.shelfId)
    const destination = shelfId ? shelves.find((shelf) => shelf.id === shelfId) : undefined
    if (shelfId && !destination) return
    await updateModel(model, { shelfId })
    const updatedShelves = shelves.map((shelf) => {
      if (shelf.id === origin?.id) return { ...shelf, modelIds: shelf.modelIds.filter((id) => id !== model.id) }
      if (shelf.id === destination?.id) return { ...shelf, modelIds: [...(shelf.modelIds || []), model.id] }
      return shelf
    })
    await shelfDatabase.shelves.bulkPut(updatedShelves)
    setShelves(updatedShelves)
  }

  // Showcase presentation mode trigger
  function handleStartShowcase(shelfId: string) {
    let targetShelf: Shelf | undefined
    let targetShelfName = 'Sem biblioteca'
    let targetModels: ModelAsset[] = []

    if (shelfId === 'all') {
      targetShelf = undefined
      targetShelfName = 'Todos os modelos'
      targetModels = models
    } else if (shelfId === 'unassigned') {
      targetShelfName = 'Sem biblioteca'
      targetModels = unassignedModels
    } else {
      targetShelf = shelves.find((s) => s.id === shelfId)
      targetShelfName = targetShelf?.name || 'Biblioteca'
      if (targetShelf && targetShelf.modelIds.length > 0) {
        const idMap = new Map(models.map((m) => [m.id, m]))
        targetModels = targetShelf.modelIds.map((id) => idMap.get(id)).filter(Boolean) as ModelAsset[]
      } else {
        targetModels = models.filter((m) => m.shelfId === shelfId)
      }
    }

    if (targetModels.length === 0) {
      setMessage(`A biblioteca "${targetShelfName}" não possui modelos 3D para exibir na apresentação.`)
      return
    }

    setShowcaseShelf({
      shelfId,
      shelfName: targetShelfName,
      models: targetModels,
      settings: resolveViewerSettings(targetShelf?.settings, globalSettings, theme),
    })
  }

  // Download model
  async function downloadModel(model: ModelAsset) {
    try {
      setIsProcessing(true)
      setMessage(`Baixando "${model.name}"...`)
      const fileBlob = await ensureModelFileDownloaded(model.id)
      if (!fileBlob) throw new Error('Arquivo não encontrado')
      const url = URL.createObjectURL(fileBlob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${model.name}.${model.format}`
      a.click()
      URL.revokeObjectURL(url)
      setModels((prev) => prev.map((m) => (m.id === model.id ? { ...m, inCloud: false } : m)))
      setMessage(`Download de "${model.name}" concluído!`)
    } catch (err) {
      console.error(err)
      setMessage('Erro ao baixar o modelo 3D.')
    } finally {
      setIsProcessing(false)
    }
  }

  // Open model modal
  function openModel(model: ModelAsset) {
    setSelectedModel(model)
  }

  // Shelf settings handlers
  async function handleUpdateShelfSettings(shelfId: string, updates: ShelfViewerSettings) {
    if (shelfId === 'all' || shelfId === 'unassigned') {
      const updatedGlobal: GlobalSettings = {
        ...globalSettings,
        viewer: { ...globalSettings.viewer, ...updates },
      }
      setGlobalSettings(updatedGlobal)
      saveStoredGlobalSettings(updatedGlobal)
      return
    }
    const targetShelf = shelves.find((s) => s.id === shelfId)
    if (!targetShelf) return

    const newSettings = await shelfDatabase.transaction('rw', shelfDatabase.shelves, async () => {
      const stored = await shelfDatabase.shelves.get(shelfId)
      if (!stored) return undefined
      const settings = { ...stored.settings, ...updates }
      await shelfDatabase.shelves.update(shelfId, { settings })
      return settings
    })
    if (newSettings) setShelves(current => current.map(shelf => shelf.id === shelfId ? { ...shelf, settings: newSettings } : shelf))
  }

  async function handleResetShelfSettings(shelfId: string) {
    if (shelfId === 'all') return
    const targetShelf = shelves.find((s) => s.id === shelfId)
    if (!targetShelf) return

    await shelfDatabase.shelves.update(shelfId, { settings: undefined })
    setShelves(current => current.map(shelf => shelf.id === shelfId ? { ...shelf, settings: undefined } : shelf))
  }

  // Global settings save
  function handleSaveGlobalSettings(newSettings: GlobalSettings) {
    setGlobalSettings(newSettings)
    saveStoredGlobalSettings(newSettings)
    setTheme(newSettings.theme)
    setMessage('Configurações salvas.')
  }

  // Catalog Export / Import
  async function handleExportCatalog() {
    try {
      setIsProcessing(true)
      const data = createCatalogBackup(await shelfDatabase.models.toArray(), await shelfDatabase.shelves.toArray(), globalSettings)
      const jsonStr = JSON.stringify(data, null, 2)
      const blob = new Blob([jsonStr], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `prateleira-3d-backup-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      setMessage('Backup do catálogo exportado com sucesso.')
    } catch (err) {
      console.error(err)
      setMessage('Falha ao exportar catálogo.')
    } finally {
      setIsProcessing(false)
    }
  }

  async function handleClearAllData() {
    if (!window.confirm('Tem certeza que deseja apagar TODOS os dados e modelos do aplicativo? Esta ação é irreversível.')) {
      return
    }
    try {
      setIsProcessing(true)
      await shelfDatabase.models.clear()
      await shelfDatabase.shelves.clear()
      await reloadAllData()
      setMessage('Todos os dados foram apagados com sucesso.')
    } catch (err) {
      console.error(err)
      setMessage('Erro ao apagar banco de dados.')
    } finally {
      setIsProcessing(false)
    }
  }

  async function saveLibraryPreferences(shelfId: string, preferences: LibraryPreferences) {
    try {
      if (shelfId === 'all' || shelfId === 'unassigned') {
        const updated: GlobalSettings = {
          ...globalSettings,
          libraryPreferences: {
            ...globalSettings.libraryPreferences,
            [shelfId]: { ...globalSettings.libraryPreferences?.[shelfId], ...preferences },
          },
        }
        saveStoredGlobalSettings(updated)
        setGlobalSettings(updated)
      } else {
        if (!await shelfDatabase.shelves.update(shelfId, { ...preferences })) throw new Error('Biblioteca não encontrada.')
        setShelves(current => current.map(shelf => shelf.id === shelfId ? { ...shelf, ...preferences } : shelf))
      }
    } catch (error) {
      console.error('Erro ao salvar preferências da biblioteca:', error)
      setMessage('Não foi possível salvar as preferências desta biblioteca.')
    }
  }

  function handleViewModeChange(mode: LibraryViewMode) {
    void saveLibraryPreferences(activeShelfId, { viewMode: mode })
  }

  async function handleModelGeneratedAndImport(file: File, shelfId: string, modelName: string) {
    const [model] = await executeImport([{ file, name: modelName, sizeBytes: file.size }], false, shelfId)
    if (!model) throw new Error('O modelo foi gerado, mas não pôde ser salvo na biblioteca.')
    setActiveShelfId(model.shelfId ?? 'all')
  }

  const activeShelfName = activeShelf?.name ?? (activeShelfId === 'all' ? 'Todos os modelos' : 'Sem biblioteca')

  const unassignedModels = useMemo(() => {
    return models.filter((m) => {
      const hasValidShelfId = Boolean(m.shelfId && shelves.some((s) => s.id === m.shelfId))
      const isInShelfList = shelves.some((s) => s.modelIds?.includes(m.id))
      return !hasValidShelfId && !isInShelfList
    })
  }, [models, shelves])

  const visibleModels = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    let list: ModelAsset[] = []

    if (activeShelfId === 'all') {
      list = [...models]
    } else if (activeShelfId === 'unassigned') {
      list = [...unassignedModels]
    } else if (activeShelf) {
      if (activeShelf.modelIds && activeShelf.modelIds.length > 0) {
        const idMap = new Map(models.map((m) => [m.id, m]))
        const shelfModels = activeShelf.modelIds.map((id) => idMap.get(id)).filter(Boolean) as ModelAsset[]
        const unlistedShelfModels = models.filter((m) => m.shelfId === activeShelfId && !activeShelf.modelIds.includes(m.id))
        list = [...shelfModels, ...unlistedShelfModels]
      } else {
        list = models.filter((m) => m.shelfId === activeShelfId)
      }
    } else {
      list = models.filter((m) => m.shelfId === activeShelfId)
    }

    if (normalizedQuery) {
      list = list.filter(
        (model) =>
          model.name.toLowerCase().includes(normalizedQuery) ||
          model.tags.some((tag) => tag.toLowerCase().includes(normalizedQuery))
      )
    }

    const sorted = [...list]
    switch (sortBy) {
      case 'name-asc':
        return sorted.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
      case 'name-desc':
        return sorted.sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true, sensitivity: 'base' }))
      case 'date-desc':
        return sorted.sort((a, b) => getModelImportTime(b) - getModelImportTime(a))
      case 'date-asc':
        return sorted.sort((a, b) => getModelImportTime(a) - getModelImportTime(b))
      case 'size-desc':
        return sorted.sort((a, b) => b.sizeBytes - a.sizeBytes)
      case 'size-asc':
        return sorted.sort((a, b) => a.sizeBytes - b.sizeBytes)
      case 'custom':
      default:
        return sorted
    }
  }, [models, activeShelfId, activeShelf, unassignedModels, query, sortBy])

  const openFilePicker = async () => {
    if (isTauriEnvironment()) {
      const paths = await select3DFilesNative()
      if (paths && paths.length > 0) {
        const items: SelectedImportItem[] = paths.map((path) => {
          const fileName = path.split(/[/\\]/).pop() || 'modelo.glb'
          return {
            filePath: path,
            name: fileName.replace(/\.(glb|gltf)$/i, ''),
            sizeBytes: 0,
          }
        })
        handleSelectedItems(items)
        return
      }
    }
    fileInputRef.current?.click()
  }
  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    void importFiles(event.dataTransfer.files)
  }

  const activeViewerConfig = useMemo(() => {
    const targetShelf = selectedModel?.shelfId
      ? shelves.find((s) => s.id === selectedModel.shelfId)
      : activeShelf
    return resolveViewerSettings(targetShelf?.settings, globalSettings, theme)
  }, [selectedModel, activeShelf, shelves, globalSettings, theme])

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-mark">
            <Grid3X3 size={18} strokeWidth={2.5} />
          </div>
          <span>
            prateleira<span className="brand-accent">.3d</span>
          </span>
        </div>

        <nav className="topbar-nav-tabs">
          <button
            type="button"
            className={`topbar-nav-tab ${activePage === 'library' ? 'active' : ''}`}
            onClick={() => setActivePage('library')}
            title="Biblioteca"
            aria-label="Biblioteca"
          >
            <Library size={16} />
            <span>Biblioteca</span>
          </button>
          <button
            type="button"
            className={`topbar-nav-tab ${activePage === 'editor' ? 'active' : ''}`}
            onClick={() => setActivePage('editor')}
            title="Editor 3D"
            aria-label="Editor 3D"
          >
            <Box size={16} />
            <span>Editor 3D</span>
          </button>
        </nav>

        <div className="topbar-status">
          <span className="status-dot" /> somente neste dispositivo
        </div>

        <div className="topbar-actions">
          {isInstallable && (
            <button
              type="button"
              className="pwa-install-topbar-btn"
              onClick={() => void promptInstall()}
              title="Instalar Prateleira 3D no Chrome"
            >
              <Download size={15} />
              <span className="topbar-btn-text">Instalar App</span>
            </button>
          )}

          <button
            type="button"
            className="gdrive-topbar-btn"
            onClick={() => {
              setSettingsInitialTab('gdrive')
              setShowGlobalSettingsModal(true)
            }}
            title="Backup e Sincronização no Google Drive"
          >
            <Cloud size={15} />
            <span className="topbar-btn-text">Google Drive</span>
          </button>

          <button
            className="theme-toggle-btn"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Alternar para modo claro' : 'Alternar para modo escuro'}
            aria-label={theme === 'dark' ? 'Alternar para modo claro' : 'Alternar para modo escuro'}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            <span className="theme-toggle-text">{theme === 'dark' ? 'Modo claro' : 'Modo escuro'}</span>
          </button>
        </div>
      </header>

      {activePage === 'editor' ? (
        <div className="editor-page-container">
          <EditorPage
            availableModels={models}
            thumbnailUrls={thumbnailUrls}
            getModelUrl={async (asset) => {
              const stored = await shelfDatabase.models.get(asset.id)
              if (!stored?.file) throw new Error('Arquivo não encontrado')
              return URL.createObjectURL(stored.file)
            }}
            onClose={() => setActivePage('library')}
            onSaveToLibrary={async (file) => {
              await importFiles([file])
            }}
          />
        </div>
      ) : (
        <div className="workspace">
          <aside className="sidebar">
            <div className="sidebar-heading">
              <span>Biblioteca</span>
              <button
                className="small-icon-button"
                aria-label="Criar prateleira"
                onClick={() => {
                  setShelfName('Nova prateleira')
                  setShelfDialog({ mode: 'create' })
                }}
              >
                <Plus size={16} />
              </button>
            </div>

            <nav className="shelf-nav">
              <button
                type="button"
                className={`shelf-link ${activeShelfId === 'all' ? 'active' : ''}`}
                onClick={() => setActiveShelfId('all')}
              >
                <Library size={17} />
                <span>Todos os modelos</span>
                <b>{models.length}</b>
              </button>
              <button
                type="button"
                className={`shelf-link ${activeShelfId === 'unassigned' ? 'active' : ''}`}
                onClick={() => setActiveShelfId('unassigned')}
              >
                <Library size={17} />
                <span>Sem biblioteca</span>
                <b>{unassignedModels.length}</b>
              </button>

              {shelves.map((shelf) => (
                <div key={shelf.id} className="shelf-row">
                  <button
                    type="button"
                    className={`shelf-link ${activeShelfId === shelf.id ? 'active' : ''}`}
                    onClick={() => setActiveShelfId(shelf.id)}
                  >
                    <FolderPlus size={17} />
                    <span title={shelf.name}>{shelf.name}</span>
                    <b>{models.filter((model) => model.shelfId === shelf.id || shelf.modelIds?.includes(model.id)).length}</b>
                  </button>

                </div>
              ))}
            </nav>

            <div className="sidebar-foot">
              <button
                type="button"
                className="sidebar-settings-btn"
                onClick={() => {
                  setSettingsInitialTab('viewer')
                  setShowGlobalSettingsModal(true)
                }}
                title="Abrir configurações globais do aplicativo"
              >
                <Settings size={15} />
                <span>Configurações globais</span>
              </button>

              <div className="sidebar-storage-block">
                <span className="storage-label">armazenamento local</span>
                <span className="storage-path" title={localStorageSummary.path}>{localStorageSummary.path}</span>
                {localStorageSummary.sizeBytes !== undefined && (
                  <span className="storage-value">
                    <strong>{formatBytes(localStorageSummary.sizeBytes)}</strong>
                    <span>{localStorageSummary.modelCount} {localStorageSummary.modelCount === 1 ? 'modelo' : 'modelos'}</span>
                  </span>
                )}
                {localStorageSummary.note && <span className="storage-note">{localStorageSummary.note}</span>}
              </div>
            </div>
          </aside>

          <section className="content">
            <div className="content-head">
              <div className="library-heading">
                <p className="eyebrow">biblioteca / {activeShelfName.toLowerCase()}</p>
                <div className="library-title-row">
                  <h1>
                    {activeShelf ? (
                      editingShelf?.id === activeShelf.id ? (
                        <input
                          className="library-title-input"
                          autoFocus
                          aria-label="Nome da biblioteca"
                          value={editingShelf.name}
                          onFocus={event => event.currentTarget.select()}
                          onChange={event => setEditingShelf({ id: activeShelf.id, name: event.target.value })}
                          onBlur={event => void saveShelfTitle(activeShelf, event.currentTarget.value)}
                          onKeyDown={event => {
                            if (event.key === 'Enter') {
                              event.preventDefault()
                              event.currentTarget.blur()
                            } else if (event.key === 'Escape') {
                              event.preventDefault()
                              event.stopPropagation()
                              setEditingShelf(null)
                            }
                          }}
                        />
                      ) : (
                        <button
                          type="button"
                          className="library-title-button"
                          title="Clique para editar o nome da biblioteca"
                          aria-label={`Renomear biblioteca ${activeShelf.name}`}
                          onClick={() => setEditingShelf({ id: activeShelf.id, name: activeShelf.name })}
                          disabled={isProcessing}
                        >
                          {activeShelf.name}
                        </button>
                      )
                    ) : activeShelfName}
                  </h1>
                  {activeShelf && (
                    <button
                      type="button"
                      className="library-delete-button"
                      title="Excluir biblioteca"
                      aria-label={`Excluir biblioteca ${activeShelf.name}`}
                      onClick={() => void deleteShelf(activeShelf)}
                      disabled={isProcessing}
                    >
                      <Trash2 size={18} />
                    </button>
                  )}
                </div>
              </div>
              <div className="content-actions">
                <button
                  type="button"
                  className="showcase-mode-header-btn"
                  onClick={() => handleStartShowcase(activeShelfId)}
                  disabled={isProcessing || visibleModels.length === 0}
                  title="Exibir modelos da biblioteca em tela cheia no modo detalhe (slideshow automático 3D)"
                >
                  <Play size={15} fill="currentColor" />
                  <span>Apresentação 3D</span>
                </button>
                <button
                  className="ai-generator-trigger-btn"
                  onClick={() => setShowAiGeneratorModal(true)}
                  disabled={isProcessing}
                  title="Gerar modelo 3D a partir de imagem com Hi3D, Meshy ou Tripo"
                >
                  <Sparkles size={16} />
                  <span>Gerar com IA</span>
                </button>
                <button className="upload-button" onClick={openFilePicker} disabled={isProcessing}>
                  <Upload size={16} /> Importar modelos
                </button>
              </div>
            </div>

            <ShelfSettingsBar
              shelf={activeShelf}
              isAllShelf={activeShelfId === 'all' || activeShelfId === 'unassigned'}
              isProcessing={isProcessing}
              globalViewerSettings={globalSettings.viewer}
              onUpdateSettings={(newViewerSettings) => handleUpdateShelfSettings(activeShelfId, newViewerSettings)}
              onResetToGlobal={() => handleResetShelfSettings(activeShelfId)}
              onRegenerateShelfThumbnails={(settings) => regenerateShelfThumbnails(activeShelfId, settings)}
            />

            <div className="toolbar">
              <label className="search-box">
                <Search size={16} />
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Buscar modelo por nome ou tag..."
                />
              </label>

              <div className="sort-box" title="Ordenar biblioteca">
                <ArrowUpDown size={15} />
                <select
                  aria-label="Ordenar biblioteca por"
                  value={sortBy}
                  onChange={(e) => void saveLibraryPreferences(activeShelfId, { sortBy: e.target.value as SortOption })}
                >
                  <option value="custom">Ordem manual / padrão</option>
                  <option value="name-asc">Nome (A - Z)</option>
                  <option value="name-desc">Nome (Z - A)</option>
                  <option value="date-desc">Importados mais recentemente</option>
                  <option value="date-asc">Importados há mais tempo</option>
                  <option value="size-desc">Tamanho (Maior primeiro)</option>
                  <option value="size-asc">Tamanho (Menor primeiro)</option>
                </select>
              </div>

              {models.length > 0 && (
                <button
                  className="toolbar-action-btn"
                  title={`Regenerar thumbnails em alta resolução: ${activeShelfName}`}
                  onClick={() => void (activeShelfId === 'all'
                    ? regenerateAllThumbnails()
                    : regenerateShelfThumbnails(activeShelfId))}
                  disabled={isProcessing}
                >
                  <RefreshCw size={14} className={isProcessing ? 'spin' : ''} />
                  <span>Atualizar thumbnails</span>
                </button>
              )}

              <div className="view-controls">
                <button
                  className={`view-toggle ${viewMode === 'showcase' ? 'active' : ''}`}
                  onClick={() => handleViewModeChange('showcase')}
                  title="Visualização Detalhada em Cards (Showcase)"
                >
                  <LayoutGrid size={15} />
                </button>
                <button
                  className={`view-toggle ${viewMode === 'compact' ? 'active' : ''}`}
                  onClick={() => handleViewModeChange('compact')}
                  title="Visualização Compacta em Grade (Compact Grid)"
                >
                  <Grid3X3 size={15} />
                </button>
              </div>
            </div>

            {message && (
              <div className="feedback">
                <span>{message}</span>
                <button
                  type="button"
                  className="feedback-close-btn"
                  onClick={() => setMessage('')}
                  title="Fechar mensagem"
                  aria-label="Fechar mensagem"
                >
                  <X size={14} />
                </button>
              </div>
            )}

            <input
              ref={fileInputRef}
              className="file-input-hidden"
              type="file"
              accept=".glb,.gltf"
              multiple
              onChange={(event) => {
                if (event.target.files && event.target.files.length > 0) {
                  void importFiles(event.target.files)
                }
                event.target.value = ''
              }}
            />

            {visibleModels.length === 0 ? (
              <div className="empty-state" onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
                <div className="empty-icon">
                  <Upload size={28} />
                </div>
                <h2>
                  {activeShelfId === 'unassigned' && models.length > 0
                    ? 'Nenhum modelo sem biblioteca'
                    : 'Sua biblioteca 3D começa aqui'}
                </h2>
                <p>
                  {activeShelfId === 'unassigned' && models.length > 0
                    ? 'Todos os seus modelos 3D estão organizados em prateleiras. Importe ou desvincule modelos para exibi-los aqui.'
                    : 'Adicione modelos GLB ou glTF para montar sua galeria com visualização vertical e detalhada.'}
                </p>
                <button className="empty-action" onClick={openFilePicker} disabled={isProcessing}>
                  <Plus size={16} /> Adicionar primeiro modelo
                </button>
                <span className="file-hint">arraste arquivos para cá ou use o botão acima</span>
              </div>
            ) : viewMode === 'compact' ? (
              <div className="compact-grid" onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
                {visibleModels.map((model) => {
                  return (
                    <div
                      key={model.id}
                      className="compact-card"
                      onClick={() => void openModel(model)}
                      title={`Abrir ${model.name}`}
                    >
                      <div className="compact-card-media">
                        {thumbnailUrls[model.id] ? (
                          <img src={thumbnailUrls[model.id]} alt={model.name} loading="lazy" />
                        ) : (
                          <div className="compact-placeholder">
                            <Box size={18} />
                          </div>
                        )}
                        {model.inCloud && (
                          <span
                            className="compact-cloud-badge"
                            title="Modelo salvo no Google Drive (o arquivo 3D será baixado ao abrir)"
                            style={{
                              position: 'absolute',
                              top: '4px',
                              right: '4px',
                              background: 'rgba(16, 185, 129, 0.85)',
                              color: '#fff',
                              borderRadius: '4px',
                              padding: '2px 4px',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '2px',
                              fontSize: '0.65rem',
                              fontWeight: 600,
                              zIndex: 2,
                            }}
                          >
                            <Cloud size={10} />
                          </span>
                        )}
                      </div>
                      <div className="compact-card-actions" onClick={(e) => e.stopPropagation()}>
                        {isTauriEnvironment() && (
                          <button
                            type="button"
                            className="compact-action-btn"
                            title="Destacar fora da janela como Desktop Pet"
                            onClick={() => void launchDesktopPet(model.id)}
                          >
                            <Sparkles size={13} color="#c46843" />
                          </button>
                        )}
                        <button
                          type="button"
                          className="compact-action-btn"
                          title="Baixar modelo 3D"
                          onClick={() => void downloadModel(model)}
                        >
                          <Download size={13} />
                        </button>
                        <button
                          type="button"
                          className="compact-action-btn danger"
                          title="Excluir modelo"
                          disabled={isProcessing}
                          onClick={() => void deleteModel(model)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className={`model-grid ${viewMode}`} onDragOver={(event) => event.preventDefault()} onDrop={handleDrop}>
                {visibleModels.map((model, index) => {
                  const isFirst = index === 0
                  const isLast = index === visibleModels.length - 1

                  return (
                    <article className="model-card" key={model.id}>
                      <div className="model-thumb-wrapper" onClick={() => openModel(model)}>
                        <button className="model-thumb-btn" aria-label={`Visualizar ${model.name}`}>
                          {thumbnailUrls[model.id] ? (
                            <img src={thumbnailUrls[model.id]} alt="" className="model-thumb-image" />
                          ) : (
                            <div className={`model-thumb-placeholder ${model.format}`}>
                              <Grid3X3 size={32} />
                            </div>
                          )}
                        </button>

                        <div className="thumb-overlay-top">
                          {model.inCloud && (
                            <span
                              className="model-cloud-badge"
                              title="Modelo salvo no Google Drive (o arquivo 3D será baixado ao abrir)"
                              style={{
                                background: 'rgba(16, 185, 129, 0.9)',
                                color: '#fff',
                                borderRadius: '12px',
                                padding: '3px 8px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                                fontSize: '0.72rem',
                                fontWeight: 600,
                                boxShadow: '0 2px 6px rgba(0,0,0,0.3)',
                              }}
                            >
                              <Cloud size={12} />
                              <span>Nuvem</span>
                            </span>
                          )}
                          <div className="thumb-hover-actions">
                            {model.shelfId && (
                              <>
                                <button
                                  className="thumb-icon-btn"
                                  title="Mover para cima"
                                  disabled={isFirst}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    void moveModelInShelf(model, 'up')
                                  }}
                                >
                                  <ArrowUp size={13} />
                                </button>
                                <button
                                  className="thumb-icon-btn"
                                  title="Mover para baixo"
                                  disabled={isLast}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    void moveModelInShelf(model, 'down')
                                  }}
                                >
                                  <ArrowDown size={13} />
                                </button>
                              </>
                            )}
                            {isTauriEnvironment() && (
                              <button
                                className="thumb-icon-btn"
                                title="Destacar fora da janela como Desktop Pet"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void launchDesktopPet(model.id)
                                }}
                              >
                                <Sparkles size={13} color="#c46843" />
                              </button>
                            )}
                            <button
                              className="thumb-icon-btn"
                              title="Rotacionar 90°"
                              onClick={(e) => {
                                e.stopPropagation()
                                void handleRotate90(model)
                              }}
                            >
                              <RotateCw size={13} />
                            </button>
                            <button
                              className="thumb-icon-btn delete"
                              title="Excluir"
                              disabled={isProcessing}
                              onClick={(e) => {
                                e.stopPropagation()
                                void deleteModel(model)
                              }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>

                        <div className="thumb-action-overlay">
                          <div className="thumb-preview-pill">
                            <Eye size={15} />
                            <span>Inspecionar 3D</span>
                          </div>
                        </div>

                        <div className="thumb-hover-bottom" onClick={(e) => e.stopPropagation()}>
                          <select
                            aria-label={`Mover ${model.name}`}
                            value={model.shelfId ?? ''}
                            onChange={(event) => void moveToShelf(model, event.target.value || undefined)}
                          >
                            <option value="">Sem biblioteca</option>
                            {shelves.map((shelf) => (
                              <option key={shelf.id} value={shelf.id}>
                                📁 {shelf.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="model-card-body">
                        <div className="model-title-row">
                          {editingModelId === model.id ? (
                            <input
                              autoFocus
                              className="model-name-input"
                              value={editingModelName}
                              onChange={(e) => setEditingModelName(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  void saveModelName(model)
                                } else if (e.key === 'Escape') {
                                  setEditingModelId(null)
                                }
                              }}
                              onBlur={() => void saveModelName(model)}
                              onClick={(e) => e.stopPropagation()}
                            />
                          ) : (
                            <>
                              <h2
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setEditingModelId(model.id)
                                  setEditingModelName(model.name)
                                }}
                                title="Clique para renomear"
                                className="cursor-pointer"
                              >
                                {model.name}
                              </h2>
                              <button
                                type="button"
                                className="model-name-edit-btn"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setEditingModelId(model.id)
                                  setEditingModelName(model.name)
                                }}
                                title="Renomear modelo"
                                aria-label="Renomear modelo"
                              >
                                <Pencil size={13} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}

      <footer className="app-legal-footer">
        <nav aria-label="Informações legais">
          <a href="/politica-de-privacidade.html" target="_blank" rel="noopener noreferrer">Política de Privacidade</a>
          <a href="/termos-de-servico.html" target="_blank" rel="noopener noreferrer">Termos de Serviço</a>
        </nav>
      </footer>

      {localFolderRequired && (
        <dialog ref={requiredFolderDialogRef} className="modal-backdrop" style={{ width: '100vw', height: '100vh', maxWidth: 'none', maxHeight: 'none', margin: 0, padding: 0, border: 0, color: 'inherit' }} onCancel={event => event.preventDefault()} aria-label="Selecionar pasta local obrigatória">
          <div className="settings-modal-dialog">
            <div className="settings-modal-header"><h2>Selecione a pasta da biblioteca</h2></div>
            <div className="settings-tab-panel">
              <p>Escolha onde os modelos devem ser salvos para começar a usar a Prateleira 3D.</p>
              <LocalModelFolderSettings disabled={isProcessing} onDataRestored={reloadAllData} onConfigured={() => setLocalFolderRequired(false)} />
            </div>
          </div>
        </dialog>
      )}

      {/* Global Settings Modal */}
      {/* Keep operation owners mounted when their dialogs are hidden. */}
        <GlobalSettingsModal
          visible={showGlobalSettingsModal}
          onDriveActivityChange={setDriveActivity}
          settings={globalSettings}
          storageUsed={storageUsed}
          isProcessing={isProcessing}
          initialTab={settingsInitialTab}
          onSave={handleSaveGlobalSettings}
          onClose={() => {
            setShowGlobalSettingsModal(false)
            setSettingsInitialTab('viewer')
          }}
          onRegenerateThumbnails={regenerateAllThumbnails}
          onExportCatalog={handleExportCatalog}
          onClearAllData={handleClearAllData}
          onDataRestored={reloadAllData}
        />

      {/* AI 3D Generator Modal */}
        <AiModelGeneratorModal
          visible={showAiGeneratorModal}
          onActivityChange={setGenerationActivity}
          onOpenSettings={() => {
            setShowAiGeneratorModal(false)
            setSettingsInitialTab('ai')
            setShowGlobalSettingsModal(true)
          }}
          onClose={() => setShowAiGeneratorModal(false)}
          shelves={shelves}
          activeShelfId={activeShelfId}
          onModelGeneratedAndImport={handleModelGeneratedAndImport}
        />

      <div className="background-activities" aria-label="Atividades em segundo plano" aria-live="polite">
        {driveActivity && !showGlobalSettingsModal && (
          <div className="background-activity">
            <button type="button" className="background-activity-open" onClick={() => {
              setSettingsInitialTab('gdrive')
              setShowGlobalSettingsModal(true)
            }}><Cloud size={18} /><span>Google Drive: {driveActivity.message}</span><span>{driveActivity.dismiss ? 'Ver detalhes' : 'Ver andamento'}</span></button>
            {driveActivity.dismiss && (
              <button type="button" className="feedback-close-btn" onClick={driveActivity.dismiss} title="Fechar mensagem do Google Drive" aria-label="Fechar mensagem do Google Drive">
                <X size={16} />
              </button>
            )}
          </div>
        )}
        {generationActivity && !showAiGeneratorModal && (
          <button type="button" className="background-activity" onClick={() => setShowAiGeneratorModal(true)}>
            <Sparkles size={18} /><span>Geração 3D: {generationActivity}</span><span>Ver andamento</span>
          </button>
        )}
      </div>

      {/* 3D Model Single Inspection Modal */}
      {selectedModel && selectedModelUrl && (
        <ModelViewerModal
          model={selectedModel}
          modelUrl={selectedModelUrl}
          initialSettings={activeViewerConfig}
          onClose={() => setSelectedModel(null)}
          onRotateModel={async (deg) => handleRotate90(selectedModel)}
        />
      )}

      {/* Shelf Showcase 3D Fullscreen Slideshow Modal */}
      {showcaseShelf && (
        <ShelfShowcaseModal
          shelfName={showcaseShelf.shelfName}
          models={showcaseShelf.models}
          viewerSettings={showcaseShelf.settings}
          initialDurationMs={resolveLibraryPreferences(showcaseShelf.shelfId, shelves.find(shelf => shelf.id === showcaseShelf.shelfId), globalSettings).showcaseDurationMs}
          onDurationChange={duration => void saveLibraryPreferences(showcaseShelf.shelfId, { showcaseDurationMs: duration })}
          onClose={() => setShowcaseShelf(null)}
        />
      )}

      {/* Shelf Create Dialog */}
      {shelfDialog && (
        <div className="dialog-backdrop" role="presentation">
          <form
            className="name-dialog"
            onSubmit={(event) => {
              event.preventDefault()
              void saveShelf()
            }}
          >
            <span className="eyebrow">biblioteca</span>
            <h2>Nova biblioteca</h2>
            <input
              autoFocus
              value={shelfName}
              onChange={(event) => setShelfName(event.target.value)}
              aria-label="Nome da prateleira"
            />
            <div className="dialog-actions">
              <button type="button" onClick={() => setShelfDialog(null)}>
                cancelar
              </button>
              <button className="dialog-submit" type="submit">
                salvar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Import Location Confirmation Modal */}
      <ImportLocationModal
        items={pendingImportItems}
        isOpen={showImportLocationModal}
        onConfirm={(choice) => {
          setShowImportLocationModal(false)
          void executeImport(pendingImportItems, choice === 'move')
          setPendingImportItems([])
        }}
        onCancel={() => {
          setShowImportLocationModal(false)
          setPendingImportItems([])
        }}
      />
    </main>
  )
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
