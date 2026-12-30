export type ModelFormat = 'glb' | 'gltf'

export type GroundType = 'image' | 'mirror' | 'frosted-mirror' | 'none' | 'grid' | 'shadow' | 'pedestal' | 'checker' | 'radial'
export type LightingPreset = 'studio' | 'dramatic' | 'warm' | 'soft' | 'display-case'

export interface ShelfViewerSettings {
  backgroundColor?: string
  backgroundImage?: string
  backgroundBlur?: boolean
  showGround?: boolean
  groundType?: GroundType
  groundTexture?: string
  autoRotate?: boolean
  rotateGround?: boolean
  autoRotateSpeed?: number
  lighting?: LightingPreset
}

export interface ModelAsset {
  id: string
  name: string
  format: ModelFormat
  sizeBytes: number
  shelfId?: string
  tags: string[]
  createdAt: string
  importedAt?: string
  thumbnailUrl?: string
  driveFileId?: string
  inCloud?: boolean
}

export interface SceneInstance {
  id: string
  modelId: string
  position: [number, number, number]
  scale: number
}

export type LibraryViewMode = 'showcase' | 'compact'

export interface LibraryPreferences {
  viewMode?: LibraryViewMode
  sortBy?: SortOption
  showcaseDurationMs?: number
}

export interface Shelf extends LibraryPreferences {
  id: string
  name: string
  modelIds: string[]
  createdAt: string
  itemsPerLevel?: number
  settings?: ShelfViewerSettings
}

export type SortOption =
  | 'custom'
  | 'name-asc'
  | 'name-desc'
  | 'date-desc'
  | 'date-asc'
  | 'size-desc'
  | 'size-asc'

export interface GlobalSettings {
  theme: 'light' | 'dark'
  defaultViewMode: LibraryViewMode
  defaultSortBy?: SortOption
  libraryPreferences?: Partial<Record<'all' | 'unassigned', LibraryPreferences>>
  viewer: ShelfViewerSettings
}
