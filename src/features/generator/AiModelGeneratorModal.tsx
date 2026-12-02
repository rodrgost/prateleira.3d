import { AlertCircle, CheckCircle2, Loader2, RefreshCw, Sparkles, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Shelf } from '../../domain/types'
import { rotateGlbModel } from '../../domain/modelTransform'
import { AI_PROVIDERS, getAiCredentials, type AiProvider } from './aiCredentials'
import { authenticateProvider, createAiTask, downloadAiModel, getAiImageError, AiTaskFailedError, pollAiTask } from './aiGenerationService'
import type { Hi3DTaskResult } from './hi3dService'

interface AiModelGeneratorModalProps {
  visible: boolean
  onActivityChange: (message: string) => void
  onClose: () => void
  onOpenSettings: () => void
  shelves: Shelf[]
  activeShelfId: string
  onModelGeneratedAndImport: (file: File, shelfId: string, modelName: string) => Promise<void>
}

export function AiModelGeneratorModal({ visible, onActivityChange, onClose, onOpenSettings, shelves, activeShelfId, onModelGeneratedAndImport }: AiModelGeneratorModalProps) {
  const [provider, setProvider] = useState<AiProvider>(() => (Object.keys(AI_PROVIDERS) as AiProvider[]).find(p => getAiCredentials(p)) ?? 'hi3d')
  const credentials = getAiCredentials(provider)
  const providerName = AI_PROVIDERS[provider]
  const [selectedImage, setSelectedImage] = useState<File | null>(null)
  const [imagePreviewUrl, setImagePreviewUrl] = useState('')
  const [modelName, setModelName] = useState('')
  const [selectedShelfId, setSelectedShelfId] = useState(activeShelfId === 'all' ? shelves[0]?.id ?? '' : activeShelfId)
  const [rotationDegrees, setRotationDegrees] = useState(-90)
  const [isGenerating, setIsGenerating] = useState(false)
  const [statusMessage, setStatusMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [taskId, setTaskId] = useState<string | null>(null)
  const [taskResult, setTaskResult] = useState<Hi3DTaskResult | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const abortControllerRef = useRef<AbortController | null>(null)
  const imageLocked = isGenerating || Boolean(taskId)

  useEffect(() => {
    if (!selectedImage) {
      setImagePreviewUrl('')
      return
    }
    const url = URL.createObjectURL(selectedImage)
    setImagePreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [selectedImage])

  useEffect(() => () => abortControllerRef.current?.abort(), [])

  useEffect(() => {
    onActivityChange(errorMessage || (taskResult ? 'Modelo GLB salvo na biblioteca.' : statusMessage))
  }, [errorMessage, taskResult, statusMessage, onActivityChange])

  useEffect(() => {
    if (visible && !selectedImage && !taskId) {
      setSelectedShelfId(activeShelfId === 'all' ? shelves[0]?.id ?? '' : activeShelfId)
    }
  }, [visible, selectedImage, taskId, activeShelfId, shelves])

  function selectImage(file?: File) {
    if (!file || imageLocked) return
    const imageError = getAiImageError(file, provider)
    if (imageError) {
      setErrorMessage(imageError)
      return
    }
    setErrorMessage('')
    setSelectedImage(file)
    if (!modelName) setModelName(file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' '))
  }

  async function handleStartGeneration() {
    if (abortControllerRef.current || !credentials || !selectedImage) return
    const controller = new AbortController()
    abortControllerRef.current = controller
    const { signal } = controller
    setIsGenerating(true)
    setStatusMessage(`Conectando à ${providerName}...`)
    setErrorMessage('')
    try {
      const token = await authenticateProvider(provider, credentials, signal)
      let currentTask = taskId
      if (!currentTask) {
        setStatusMessage(`Enviando imagem para a ${providerName}...`)
        currentTask = await createAiTask(provider, selectedImage, token, signal)
        setTaskId(currentTask)
      }

      setStatusMessage(`Consultando a tarefa na ${providerName}...`)
      const result = await pollAiTask(provider, currentTask, token, setStatusMessage, signal)
      const name = modelName.trim() || `Modelo ${providerName}`
      setStatusMessage('Baixando o modelo GLB...')
      let file = await downloadAiModel(provider, result.modelUrl, name, signal)
      if (rotationDegrees !== 0) {
        setStatusMessage('Girando o modelo...')
        file = await rotateGlbModel(file, rotationDegrees * Math.PI / 180, name)
      }
      signal.throwIfAborted()
      setStatusMessage('Salvando o modelo na biblioteca...')
      await onModelGeneratedAndImport(file, selectedShelfId, name)
      setTaskId(null)
      setTaskResult(result)
    } catch (error) {
      if (signal.aborted) {
        setStatusMessage(`Espera interrompida. Se o envio foi concluído, a ${providerName} pode continuar gerando.`)
      } else {
        if (error instanceof AiTaskFailedError) setTaskId(null)
        setErrorMessage(error instanceof Error ? error.message : 'Falha ao gerar o modelo.')
        setStatusMessage('')
      }
    } finally {
      abortControllerRef.current = null
      setIsGenerating(false)
    }
  }

  function resetModel() {
    setSelectedImage(null)
    setModelName('')
    setRotationDegrees(-90)
    setTaskResult(null)
    setStatusMessage('')
    setErrorMessage('')
  }

  if (!visible) return null

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-dialog ai-generator-dialog" role="dialog" aria-modal="true" aria-labelledby="ai-title" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header ai-modal-header">
          <div className="ai-badge-title">
            <div className="ai-icon-bubble"><Sparkles size={20} /></div>
            <div>
              <h3 id="ai-title">Gerador 3D com IA</h3>
              <p className="ai-subtitle">Use uma foto para gerar um modelo GLB com textura.</p>
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body ai-generator-body">
          <div className="ai-config-box">
            <label htmlFor="ai-provider" className="ai-field-label">Serviço de geração</label>
            <select id="ai-provider" className="ai-select" value={provider} disabled={imageLocked} onChange={event => {
              setProvider(event.target.value as AiProvider)
              setSelectedImage(null)
              setTaskResult(null)
              setStatusMessage('')
              setErrorMessage('')
            }}>
              {(Object.keys(AI_PROVIDERS) as AiProvider[]).map(p => <option key={p} value={p}>{AI_PROVIDERS[p]}{getAiCredentials(p) ? '' : ' — configurar credenciais'}</option>)}
            </select>
            <p className="ai-helper-text">{credentials ? `Credenciais da ${providerName} configuradas.` : `Cadastre as credenciais da ${providerName} nas configurações para gerar.`}</p>
            <button type="button" className="action-outline-btn" onClick={onOpenSettings} disabled={imageLocked}>Configurar credenciais</button>
            <p className="ai-helper-text">Cada nova geração usa créditos da sua conta {providerName}.</p>
          </div>

          <div className="ai-upload-section">
            <span className="ai-field-label">Imagem do objeto ou personagem</span>
            <input
              ref={fileInputRef}
              type="file"
              hidden
              accept={provider === 'tripo' ? 'image/png,image/jpeg,.png,.jpg,.jpeg' : 'image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp'}
              onChange={(event) => {
                selectImage(event.target.files?.[0])
                event.target.value = ''
              }}
              disabled={imageLocked}
            />
            <button
              type="button"
              className={`ai-dropzone ${selectedImage ? 'has-file' : ''}`}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault()
                selectImage(event.dataTransfer.files[0])
              }}
              onClick={() => fileInputRef.current?.click()}
              disabled={imageLocked}
            >
              {imagePreviewUrl ? (
                <span className="ai-preview-container">
                  <img src={imagePreviewUrl} alt="Imagem selecionada" className="ai-image-preview" />
                  <span className="ai-preview-overlay"><span className="ai-preview-name">{selectedImage?.name}</span></span>
                </span>
              ) : (
                <span className="ai-dropzone-prompt">
                  <span className="ai-upload-icon-circle"><Upload size={24} /></span>
                  <span className="ai-drop-title">Arraste uma imagem ou clique para selecionar</span>
                  <span className="ai-drop-hint">{provider === 'tripo' ? 'PNG ou JPG de até 20 MB' : 'PNG, JPG ou WebP de até 20 MB'}</span>
                </span>
              )}
            </button>
          </div>

          <div className="ai-options-grid">
            <div className="ai-option-field">
              <label htmlFor="ai-name" className="ai-field-label">Nome do modelo</label>
              <input id="ai-name" className="ai-input" value={modelName} onChange={(event) => setModelName(event.target.value)} disabled={isGenerating} />
            </div>
            <div className="ai-option-field">
              <label htmlFor="ai-shelf" className="ai-field-label">Prateleira de destino</label>
              <select id="ai-shelf" className="ai-select" value={selectedShelfId} onChange={(event) => setSelectedShelfId(event.target.value)} disabled={isGenerating}>
                <option value="">Sem prateleira específica</option>
                {shelves.map((shelf) => <option key={shelf.id} value={shelf.id}>{shelf.name}</option>)}
              </select>
            </div>
            <div className="ai-option-field">
              <label htmlFor="ai-rotation" className="ai-field-label">Rotação do modelo</label>
              <select id="ai-rotation" className="ai-select" value={rotationDegrees} onChange={(event) => setRotationDegrees(Number(event.target.value))} disabled={isGenerating}>
                <option value={-90}>−90° (padrão)</option>
                <option value={0}>0° (original)</option>
                <option value={90}>+90°</option>
                <option value={180}>180°</option>
              </select>
            </div>
          </div>

          {statusMessage && !taskResult && (
            <div className="ai-progress-card" role="status">
              <div className="ai-status-pulse">
                {isGenerating && <Loader2 size={18} className="spin-icon text-accent" />}
                <span className="ai-status-label">{statusMessage}</span>
              </div>
              {isGenerating && <p className="ai-helper-text">Você pode fechar esta janela e acompanhar a geração pelo indicador na tela.</p>}
            </div>
          )}
          {taskResult && (
            <div className="ai-success-card" role="status">
              <div className="ai-success-content">
                <CheckCircle2 size={24} className="text-success" />
                <div className="ai-success-info"><h4>Modelo GLB salvo na biblioteca.</h4></div>
              </div>
              {taskResult.thumbnailUrl?.startsWith('https://') && (
                <div className="ai-result-thumbnail"><img src={taskResult.thumbnailUrl} alt="Prévia do modelo gerado" /></div>
              )}
            </div>
          )}
          {errorMessage && (
            <div className="ai-error-banner" role="alert"><AlertCircle size={18} /><span>{errorMessage}</span></div>
          )}
        </div>

        <div className="modal-footer ai-modal-footer">
          {isGenerating ? (
            <button type="button" className="btn btn-danger" onClick={() => abortControllerRef.current?.abort()}>Parar de aguardar</button>
          ) : taskResult ? (
            <div className="ai-footer-completed-actions">
              <button type="button" className="btn btn-secondary" onClick={resetModel}><RefreshCw size={15} /> Gerar outro modelo</button>
              <button type="button" className="btn btn-primary" onClick={onClose}>Ver na biblioteca</button>
            </div>
          ) : (
            <div className="ai-footer-default-actions">
              <button type="button" className="btn btn-secondary" onClick={onClose}>Fechar</button>
              <button
                type="button"
                className="btn btn-primary ai-submit-btn"
                onClick={() => void handleStartGeneration()}
                disabled={!credentials || !selectedImage}
              >
                <Sparkles size={16} /> {taskId ? 'Retomar consulta' : 'Gerar modelo 3D'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
