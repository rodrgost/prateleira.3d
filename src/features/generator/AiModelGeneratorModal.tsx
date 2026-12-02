import { AlertCircle, CheckCircle2, ExternalLink, Key, Loader2, RefreshCw, Sparkles, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Shelf } from '../../domain/types'
import { rotateGlbModel } from '../../domain/modelTransform'
import {
  createHi3DTask,
  downloadHi3DModel,
  forgetHi3DCredentials,
  getHi3DAccessToken,
  getHi3DImageError,
  getStoredHi3DCredentials,
  Hi3DTaskFailedError,
  pollHi3DTask,
  saveHi3DCredentials,
  type Hi3DTaskResult,
} from './hi3dService'

interface AiModelGeneratorModalProps {
  onClose: () => void
  shelves: Shelf[]
  activeShelfId: string
  onModelGeneratedAndImport: (file: File, shelfId: string, modelName: string) => Promise<void>
}

export function AiModelGeneratorModal({ onClose, shelves, activeShelfId, onModelGeneratedAndImport }: AiModelGeneratorModalProps) {
  const [storedCredentials, setStoredCredentials] = useState(getStoredHi3DCredentials)
  const [accessKey, setAccessKey] = useState(storedCredentials?.accessKey ?? '')
  const [secretKey, setSecretKey] = useState(storedCredentials?.secretKey ?? '')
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
  const keysAreSaved = storedCredentials?.accessKey === accessKey.trim() && storedCredentials?.secretKey === secretKey.trim()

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

  function saveCredentials() {
    try {
      setStoredCredentials(saveHi3DCredentials(accessKey, secretKey))
      setErrorMessage('')
    } catch {
      setErrorMessage('Não foi possível salvar as credenciais neste navegador.')
    }
  }

  function forgetCredentials() {
    try {
      forgetHi3DCredentials()
      setStoredCredentials(null)
      setAccessKey('')
      setSecretKey('')
      setErrorMessage('')
    } catch {
      setErrorMessage('Não foi possível remover as credenciais deste navegador.')
    }
  }

  function selectImage(file?: File) {
    if (!file || imageLocked) return
    const imageError = getHi3DImageError(file)
    if (imageError) {
      setErrorMessage(imageError)
      return
    }
    setErrorMessage('')
    setSelectedImage(file)
    if (!modelName) setModelName(file.name.replace(/\.[^.]+$/, '').replace(/[-_]/g, ' '))
  }

  async function handleStartGeneration() {
    if (abortControllerRef.current || !accessKey.trim() || !secretKey.trim() || !selectedImage) return
    const controller = new AbortController()
    abortControllerRef.current = controller
    const { signal } = controller
    setIsGenerating(true)
    setStatusMessage('Autenticando com a Hi3D...')
    setErrorMessage('')
    try {
      const token = await getHi3DAccessToken(accessKey, secretKey, signal)
      let currentTask = taskId
      if (!currentTask) {
        setStatusMessage('Enviando imagem para a Hi3D...')
        currentTask = await createHi3DTask(selectedImage, token, signal)
        setTaskId(currentTask)
      }

      setStatusMessage('Consultando a tarefa na Hi3D...')
      const result = await pollHi3DTask(currentTask, token, setStatusMessage, signal)
      const name = modelName.trim() || 'Modelo Hi3D'
      setStatusMessage('Baixando o modelo GLB...')
      let file = await downloadHi3DModel(result.modelUrl, name, signal)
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
        setStatusMessage('Espera interrompida. Se o envio foi concluído, a Hi3D pode continuar gerando.')
      } else {
        if (error instanceof Hi3DTaskFailedError) setTaskId(null)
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

  return (
    <div className="modal-backdrop" onClick={!isGenerating ? onClose : undefined}>
      <div className="modal-dialog ai-generator-dialog" role="dialog" aria-modal="true" aria-labelledby="hi3d-title" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header ai-modal-header">
          <div className="ai-badge-title">
            <div className="ai-icon-bubble"><Sparkles size={20} /></div>
            <div>
              <h3 id="hi3d-title">Gerador 3D com a Hi3D</h3>
              <p className="ai-subtitle">Use uma foto para gerar um modelo GLB com textura.</p>
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} disabled={isGenerating} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        <div className="modal-body ai-generator-body">
          <div className="ai-config-box">
            <div className="ai-config-header">
              <span className="ai-field-label"><Key size={14} /> Credenciais da Hi3D</span>
              <a href="https://platform.hi3d.ai/console/resource/index" target="_blank" rel="noreferrer" className="ai-api-link">
                Abrir console <ExternalLink size={12} />
              </a>
            </div>
            <div className="ai-options-grid">
              <div className="ai-option-field">
                <label htmlFor="hi3d-access" className="ai-field-label">Access Key</label>
                <input id="hi3d-access" className="ai-input" value={accessKey} onChange={(event) => setAccessKey(event.target.value)} autoComplete="off" disabled={isGenerating} />
              </div>
              <div className="ai-option-field">
                <label htmlFor="hi3d-secret" className="ai-field-label">Secret Key</label>
                <input id="hi3d-secret" type="password" className="ai-input" value={secretKey} onChange={(event) => setSecretKey(event.target.value)} autoComplete="off" disabled={isGenerating} />
              </div>
            </div>
            <div className="ai-credential-actions">
              <button type="button" className="action-outline-btn" onClick={saveCredentials} disabled={isGenerating || keysAreSaved || !accessKey.trim() || !secretKey.trim()}>
                Salvar neste navegador
              </button>
              {storedCredentials && (
                <button type="button" className="action-outline-btn" onClick={forgetCredentials} disabled={isGenerating}>
                  Esquecer credenciais
                </button>
              )}
            </div>
            <p className="ai-helper-text" role="status">
              {keysAreSaved ? 'Credenciais salvas neste navegador.' : 'Você pode salvar as chaves para preencher o formulário da próxima vez.'}
            </p>
            <p className="ai-helper-text">Cada nova geração usa créditos da sua conta Hi3D.</p>
          </div>

          <div className="ai-upload-section">
            <span className="ai-field-label">Imagem do objeto ou personagem</span>
            <input
              ref={fileInputRef}
              type="file"
              hidden
              accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp"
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
                  <span className="ai-drop-hint">PNG, JPG ou WebP de até 20 MB</span>
                </span>
              )}
            </button>
          </div>

          <div className="ai-options-grid">
            <div className="ai-option-field">
              <label htmlFor="hi3d-name" className="ai-field-label">Nome do modelo</label>
              <input id="hi3d-name" className="ai-input" value={modelName} onChange={(event) => setModelName(event.target.value)} disabled={isGenerating} />
            </div>
            <div className="ai-option-field">
              <label htmlFor="hi3d-shelf" className="ai-field-label">Prateleira de destino</label>
              <select id="hi3d-shelf" className="ai-select" value={selectedShelfId} onChange={(event) => setSelectedShelfId(event.target.value)} disabled={isGenerating}>
                <option value="">Sem prateleira específica</option>
                {shelves.map((shelf) => <option key={shelf.id} value={shelf.id}>{shelf.name}</option>)}
              </select>
            </div>
            <div className="ai-option-field">
              <label htmlFor="hi3d-rotation" className="ai-field-label">Rotação do modelo</label>
              <select id="hi3d-rotation" className="ai-select" value={rotationDegrees} onChange={(event) => setRotationDegrees(Number(event.target.value))} disabled={isGenerating}>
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
                disabled={!accessKey.trim() || !secretKey.trim() || !selectedImage}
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
