import { useRef, useState } from 'react'
import { groundTexturePresets, prepareGroundTexture } from '../domain/groundTexture'

interface GroundTextureInputProps {
  texture?: string
  onChange: (image: string) => void
}

export function GroundTextureInput({ texture, onChange }: GroundTextureInputProps) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const selected = texture ?? ''
  const isCustom = !groundTexturePresets.some((preset) => preset.id === selected)

  async function loadImage(file?: File) {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      onChange(await prepareGroundTexture(file))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível carregar a imagem.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="ground-texture-setting">
      <div className="ground-texture-controls">
        <div className="ground-texture-options" aria-label="Imagens da base" role="group">
          {groundTexturePresets.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="action-outline-btn ground-texture-option"
              aria-pressed={selected === preset.id}
              disabled={busy}
              onClick={() => {
                setError('')
                onChange(preset.id)
              }}
            >
              <img className="ground-texture-preview" src={preset.source} alt="" />
              <span>{preset.label}</span>
            </button>
          ))}
        </div>
        {isCustom && (
          <div className="ground-texture-custom">
            <img className="ground-texture-preview" src={selected} alt="Prévia da imagem da base" />
            <span>Imagem personalizada</span>
          </div>
        )}
        <div className="ground-texture-actions">
          <input
            ref={input}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            hidden
            onChange={(event) => {
              void loadImage(event.currentTarget.files?.[0])
              event.currentTarget.value = ''
            }}
          />
          <button type="button" className="action-outline-btn" disabled={busy} onClick={() => input.current?.click()}>
            {busy ? 'Carregando imagem…' : 'Carregar imagem da base'}
          </button>
        </div>
        {error && <span role="alert">{error}</span>}
      </div>
    </div>
  )
}
