import type { GroundType } from '../domain/types'
import { normalizeGroundType } from '../domain/groundTexture'
import { GroundTextureInput } from './GroundTextureInput'

interface GroundStyleInputProps {
  groundType?: GroundType
  onTypeChange: (type: GroundType) => void
  texture?: string
  onChange: (texture: string) => Promise<void> | void
}

export function GroundStyleInput({ groundType, onTypeChange, texture, onChange }: GroundStyleInputProps) {
  const selected = normalizeGroundType(groundType)
  return (
    <div className="ground-style-setting">
      <div className="ground-style-options" role="group" aria-label="Tipo de base">
        {([
          ['image', 'Imagem'],
          ['mirror', 'Espelhado'],
          ['frosted-mirror', 'Espelhado fosco'],
        ] as const).map(([type, label]) => (
          <button key={type} type="button" className="action-outline-btn" aria-pressed={selected === type} onClick={() => onTypeChange(type)}>
            {label}
          </button>
        ))}
      </div>
      {selected === 'image' && <GroundTextureInput texture={texture} onChange={onChange} />}
    </div>
  )
}
