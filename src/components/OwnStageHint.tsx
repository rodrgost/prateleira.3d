import { hasOwnStage } from '../domain/displayCaseStage'
import type { LightingPreset } from '../domain/types'

export function OwnStageHint({ lighting }: { lighting: LightingPreset }) {
  if (!hasOwnStage(lighting)) return null
  return (
    <p className="own-stage-hint">
      A Vitrine usa fundo e piso próprios. Suas escolhas de fundo e de base ficam guardadas para as outras iluminações.
    </p>
  )
}
