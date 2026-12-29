import { Ban, Hand, Pointer } from 'lucide-react'
import { DEFAULT_TOUCH_SETTINGS, type TouchMode, type TouchSettings } from '../../domain/touchSettings'

interface TouchSettingsInputProps {
  settings: TouchSettings
  onChange: (settings: TouchSettings) => void
}

const MODES: { id: TouchMode; label: string; title: string; Icon: typeof Hand }[] = [
  { id: 'off', label: 'Nenhum', title: 'Clicar não mexe no modelo', Icon: Ban },
  { id: 'finger', label: 'Dedo', title: 'Clicar cutuca com a ponta do dedo', Icon: Pointer },
  { id: 'hand', label: 'Mão', title: 'Clicar agarra e aperta com a mão direita', Icon: Hand },
]

type SliderKey = 'firmness' | 'bounce' | 'area' | 'grip' | 'handSize' | 'handTurn'

const SLIDERS: { key: SliderKey; label: string; min: number; max: number; step?: number; unit?: string; only?: TouchMode }[] = [
  { key: 'firmness', label: 'Firmeza', min: 0, max: 100 },
  { key: 'bounce', label: 'Balanço', min: 0, max: 100 },
  { key: 'area', label: 'Área', min: 1, max: 100, only: 'finger' },
  { key: 'grip', label: 'Força do aperto', min: 0, max: 100, only: 'hand' },
  { key: 'handSize', label: 'Tamanho da mão', min: 0, max: 100, only: 'hand' },
  { key: 'handTurn', label: 'Girar a mão', min: -180, max: 180, step: 5, unit: '°', only: 'hand' },
]

export function TouchSettingsInput({ settings, onChange }: TouchSettingsInputProps) {
  const { mode } = settings
  return (
    <div className="viewer-hud-group">
      <div className="viewer-hud-label-toggle">
        <span><Hand size={12} /> Toque</span>
        {mode !== 'off' && (
          <button
            type="button"
            className="viewer-hud-toggle-link"
            onClick={() => onChange({ ...DEFAULT_TOUCH_SETTINGS, mode })}
            title="Voltar aos ajustes iniciais do toque"
          >
            Restaurar
          </button>
        )}
      </div>
      <div className="viewer-hud-row">
        {MODES.map(({ id, label, title, Icon }) => (
          <button
            key={id}
            type="button"
            className={`viewer-hud-btn ${mode === id ? 'active' : ''}`}
            aria-pressed={mode === id}
            onClick={() => onChange({ ...settings, mode: id })}
            title={title}
          >
            <Icon size={14} />
            <span>{label}</span>
          </button>
        ))}
      </div>
      {mode !== 'off' && (
        <div className="viewer-touch-sliders">
          {SLIDERS.filter(({ only }) => !only || only === mode).map(({ key, label, min, max, step = 1, unit = '' }) => (
            <label key={key}>
              <span className="viewer-hud-speed-header">
                <span>{label}</span>
                <span className="viewer-hud-speed-badge">{settings[key]}{unit}</span>
              </span>
              <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={settings[key]}
                onChange={(event) => onChange({ ...settings, [key]: Number(event.target.value) })}
              />
            </label>
          ))}
        </div>
      )}
      {mode === 'hand' && (
        <label className="rotation-ground-checkbox">
          <input
            type="checkbox"
            checked={settings.showHand}
            onChange={(event) => onChange({ ...settings, showHand: event.target.checked })}
          />
          <span>Mostrar a mão</span>
        </label>
      )}
    </div>
  )
}
