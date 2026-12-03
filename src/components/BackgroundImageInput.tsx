import { useRef, useState } from 'react'
import { prepareGroundTexture } from '../domain/groundTexture'

export function BackgroundImageInput({ image, onChange, blurred = false, onBlurChange }: {
  image?: string
  blurred?: boolean
  onBlurChange: (blurred: boolean) => Promise<void> | void
  onChange: (image: string) => Promise<void> | void
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function load(file?: File) {
    if (!file) return
    setBusy(true)
    setError('')
    try {
      await onChange(await prepareGroundTexture(file, 2048))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Não foi possível carregar a imagem.')
    } finally { setBusy(false) }
  }

  return (
    <div className="background-image-setting">
      {image && <img className="background-image-preview" style={{ filter: blurred ? 'blur(6px)' : undefined }} src={image} alt="Prévia da imagem de fundo" />}
      <p>Preenche todo o fundo e fica fixa ao girar, mover ou aproximar o modelo. As bordas são recortadas para manter a proporção.</p>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden onChange={event => {
        void load(event.currentTarget.files?.[0])
        event.currentTarget.value = ''
      }} />
      <div className="ground-texture-actions">
        <button type="button" className="action-outline-btn" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'Carregando imagem…' : 'Carregar imagem de fundo'}
        </button>
        {image && <button type="button" className="action-outline-btn" disabled={busy} onClick={async () => {
          setError('')
          try { await onChange('') } catch { setError('Não foi possível remover a imagem.') }
        }}>Remover imagem</button>}
      </div>
      <label className="background-blur-toggle">
        <input type="checkbox" checked={blurred} disabled={busy} onChange={async event => {
          setError('')
          try { await onBlurChange(event.currentTarget.checked) } catch { setError('Não foi possível alterar o desfoque.') }
        }} />
        <span>Borrar imagem de fundo</span>
      </label>
      {error && <span role="alert">{error}</span>}
    </div>
  )
}
