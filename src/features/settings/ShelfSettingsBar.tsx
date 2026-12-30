import { BackgroundImageInput } from '../../components/BackgroundImageInput'
import {
  Compass,
  Grid,
  Layers,
  Lightbulb,
  Maximize2,
  Palette,
  RefreshCw,
  RotateCw,
  SlidersHorizontal,
  Sparkles,
  Sun,
  X,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { OwnStageHint } from '../../components/OwnStageHint'
import type { LightingPreset, Shelf, ShelfViewerSettings } from '../../domain/types'
import { GroundStyleInput } from '../../components/GroundStyleInput'

interface ShelfSettingsBarProps {
  toolbar?: ReactNode
  shelf: Shelf | undefined
  isAllShelf: boolean
  isProcessing?: boolean
  globalViewerSettings?: ShelfViewerSettings
  onUpdateSettings: (settings: ShelfViewerSettings) => Promise<void> | void
  onResetToGlobal: () => void
  onRegenerateShelfThumbnails?: (currentSettings?: ShelfViewerSettings) => Promise<void> | void
}

const BG_PRESETS = [
  { name: 'Escuro Estúdio', color: '#141519' },
  { name: 'Grafite', color: '#1c1f26' },
  { name: 'Azul Meia-Noite', color: '#0d1726' },
  { name: 'Verde Floresta', color: '#102019' },
  { name: 'Roxo Minimal', color: '#1e1428' },
  { name: 'Claro Areia', color: '#eae5dc' },
  { name: 'Cinza Puro', color: '#27272a' },
  { name: 'Branco Studio', color: '#f8fafc' },
]

const LIGHTING_PRESETS: { preset: LightingPreset; label: string }[] = [
  { preset: 'studio', label: 'Estúdio' },
  { preset: 'dramatic', label: 'Dramática' },
  { preset: 'warm', label: 'Quente' },
  { preset: 'soft', label: 'Suave' },
  { preset: 'display-case', label: 'Vitrine' },
]

export function ShelfSettingsBar({
  toolbar,
  shelf,
  isAllShelf,
  isProcessing = false,
  globalViewerSettings,
  onUpdateSettings,
  onResetToGlobal,
  onRegenerateShelfThumbnails,
}: ShelfSettingsBarProps) {
  const [isOpen, setIsOpen] = useState(false)

  const settings: ShelfViewerSettings = isAllShelf
    ? (globalViewerSettings || {})
    : (shelf?.settings || {})

  const hasCustomSettings = isAllShelf
    ? false
    : Boolean(
        settings.backgroundBlur !== undefined || settings.backgroundImage !== undefined || settings.backgroundColor ||
          settings.showGround !== undefined ||
          settings.groundType ||
          settings.groundTexture !== undefined ||
          settings.autoRotate !== undefined ||
          settings.rotateGround !== undefined ||
          settings.autoRotateSpeed !== undefined ||
          settings.lighting
      )

  const currentBg = settings.backgroundColor || globalViewerSettings?.backgroundColor || '#141519'
  const groundType = settings.groundType ?? globalViewerSettings?.groundType
  const isGroundActive = (settings.showGround ?? globalViewerSettings?.showGround ?? true) && groundType !== 'none'
  const isAutoRotate = settings.autoRotate ?? globalViewerSettings?.autoRotate ?? false
  const currentSpeed = settings.autoRotateSpeed ?? globalViewerSettings?.autoRotateSpeed ?? 2.0
  const currentLighting: LightingPreset = settings.lighting || globalViewerSettings?.lighting || 'studio'

  const update = (partial: Partial<ShelfViewerSettings>) => {
    void onUpdateSettings(partial)
  }

  return (
    <div className="shelf-settings-container">
      <div className="shelf-settings-trigger-row">
        <button
          type="button"
          className={`shelf-settings-toggle-btn ${isOpen ? 'open' : ''} ${hasCustomSettings ? 'customized' : ''}`}
          onClick={() => setIsOpen(!isOpen)}
          title="Configurações de visualização 3D desta biblioteca"
        >
          <SlidersHorizontal size={14} />
          <span>
            {isAllShelf ? 'Ambiente 3D Geral' : `Ambiente 3D · ${shelf?.name || 'Biblioteca'}`}
          </span>
          {hasCustomSettings && <span className="settings-active-badge">personalizado</span>}
          <div
            className="settings-bg-preview-dot"
            style={{ backgroundColor: currentBg }}
            title={`Fundo: ${currentBg}`}
          />
        </button>

        {hasCustomSettings && (
          <button
            type="button"
            className="shelf-settings-reset-link"
            onClick={onResetToGlobal}
            title="Restaurar para as configurações globais padrão"
          >
            Usar padrão global
          </button>
        )}
        {toolbar}
      </div>

      {isOpen && (
        <div className="shelf-settings-panel">
          <div className="shelf-settings-panel-head">
            <div className="panel-title-group">
              <Sparkles size={16} />
              <h3>Personalizar Visualização 3D ({isAllShelf ? 'Sem Biblioteca' : shelf?.name})</h3>
            </div>
            <button
              type="button"
              className="panel-close-btn"
              onClick={() => setIsOpen(false)}
              aria-label="Fechar painel"
            >
              <X size={15} />
            </button>
          </div>

          <div className="shelf-settings-grid">
            <div className="shelf-settings-column">
              {/* 1. Cor de Fundo */}
              <div className="settings-block">
                <label className="settings-label">
                  <Palette size={14} />
                  <span>Cor de Fundo 3D</span>
                </label>
                <div className="color-swatches-row">
                  {BG_PRESETS.map((preset) => (
                    <button
                      key={preset.color}
                      type="button"
                      className={`color-swatch-btn ${currentBg.toLowerCase() === preset.color.toLowerCase() ? 'active' : ''}`}
                      style={{ backgroundColor: preset.color }}
                      title={preset.name}
                      onClick={() => update({ backgroundColor: preset.color })}
                    />
                  ))}
                  <label className="custom-color-picker" title="Escolher cor personalizada">
                    <input
                      type="color"
                      value={currentBg}
                      onChange={(e) => update({ backgroundColor: e.target.value })}
                    />
                    <span>Personalizada</span>
                  </label>
                </div>
              </div>

              <div className="settings-block">
                <span className="settings-label">Imagem de fundo</span>
                <BackgroundImageInput blurred={settings.backgroundBlur ?? globalViewerSettings?.backgroundBlur} onBlurChange={(backgroundBlur) => onUpdateSettings({ backgroundBlur })} image={settings.backgroundImage ?? globalViewerSettings?.backgroundImage} onChange={(backgroundImage) => onUpdateSettings({ backgroundImage })} />
              </div>

            </div>
            <div className="shelf-settings-column">
              {/* 2. Chão e Modelo de Chão */}
              <div className="settings-block">
                <div className="settings-header-toggle">
                  <label className="settings-label">
                    <Layers size={14} />
                    <span>Base do modelo 3D</span>
                  </label>
                  <button
                    type="button"
                    className={`settings-switch ${isGroundActive ? 'on' : 'off'}`}
                    onClick={() => update({ showGround: !isGroundActive, groundType: groundType === 'none' ? 'image' : groundType })}
                  >
                    <span className="switch-knob" />
                    <span className="switch-text">{isGroundActive ? 'Habilitado' : 'Desabilitado'}</span>
                  </button>
                </div>

                {isGroundActive && (
                  <GroundStyleInput
                    groundType={groundType}
                    onTypeChange={(groundType) => update({ groundType })}
                    texture={settings.groundTexture ?? globalViewerSettings?.groundTexture}
                    onChange={(groundTexture) => onUpdateSettings({ groundTexture })}
                  />
                )}
              </div>

              {/* 4. Iluminação */}
              <div className="settings-block">
                <label className="settings-label">
                  <Sun size={14} />
                  <span>Iluminação 3D</span>
                </label>
                <div className="lighting-pills">
                  {LIGHTING_PRESETS.map((lp) => (
                    <button
                      key={lp.preset}
                      type="button"
                      className={`lighting-pill ${currentLighting === lp.preset ? 'active' : ''}`}
                      onClick={() => update({ lighting: lp.preset })}
                    >
                      {lp.label}
                    </button>
                  ))}
                </div>
                <OwnStageHint lighting={currentLighting} />
              </div>

              {/* Applies to both the mouse and the auto-rotation */}
              <div className="settings-block">
                <label className="rotation-ground-checkbox">
                  <input
                    type="checkbox"
                    checked={settings.rotateGround ?? globalViewerSettings?.rotateGround ?? true}
                    onChange={(e) => update({ rotateGround: e.target.checked })}
                  />
                  <span>Girar a base junto</span>
                </label>
              </div>

              {/* 5. Auto-rotação & Velocidade */}
              <div className="settings-block">
                <div className="settings-header-toggle">
                  <label className="settings-label">
                    <RotateCw size={14} />
                    <span>Auto-rotação</span>
                  </label>
                  <button
                    type="button"
                    className={`settings-switch ${isAutoRotate ? 'on' : 'off'}`}
                    onClick={() => update({ autoRotate: !isAutoRotate })}
                  >
                    <span className="switch-knob" />
                    <span className="switch-text">{isAutoRotate ? 'Ativada' : 'Pausada'}</span>
                  </button>
                </div>
                <div className="settings-rotation-controls">
                  <div className="rotation-speed-box">
                    <div className="speed-header">
                      <span className="speed-title">Velocidade de Giro</span>
                      <span className="speed-badge">{currentSpeed.toFixed(1)}x</span>
                    </div>
                    <div className="speed-slider-row">
                      <input
                        type="range"
                        min="0.5"
                        max="24"
                        step="0.5"
                        value={currentSpeed}
                        onChange={(e) => update({ autoRotateSpeed: parseFloat(e.target.value) })}
                        className="speed-slider"
                        aria-label="Velocidade de rotação"
                      />
                    </div>
                    <div className="speed-presets">
                      {[0.5, 1.0, 2.0, 4.0, 8.0, 12.0, 16.0, 24.0].map((spd) => (
                        <button
                          key={spd}
                          type="button"
                          className={`speed-preset-btn ${currentSpeed === spd ? 'active' : ''}`}
                          onClick={() => update({ autoRotateSpeed: spd })}
                        >
                          {spd}x
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Action to re-render thumbnails with this shelf's 3D settings */}
          {onRegenerateShelfThumbnails && (
            <div className="shelf-settings-footer-actions">
              <button
                type="button"
                className="shelf-regen-thumbnails-btn"
                onClick={() => onRegenerateShelfThumbnails(settings)}
                disabled={isProcessing}
                title="Regenerar as thumbnails dos modelos desta biblioteca aplicando o fundo e chão escolhidos"
              >
                <RefreshCw size={14} className={isProcessing ? 'spin' : ''} />
                <span>
                  {isAllShelf
                    ? 'Aplicar este ambiente nas thumbnails gerais'
                    : 'Aplicar este ambiente nas thumbnails da biblioteca'}
                </span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
