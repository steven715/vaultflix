export interface Video {
  id: string
  title: string
  description: string
  thumbnail_key: string
  preview_key: string
  duration_seconds: number
  resolution: string
  file_size_bytes: number
  mime_type: string
  original_filename: string
  created_at: string
  updated_at: string
  video_codec?: string
}

export interface Tag {
  id: number
  name: string
  category: string
}

export interface TagWithCount extends Tag {
  video_count: number
}

export interface VideoWithTags extends Video {
  tags: Tag[]
  thumbnail_url?: string
  preview_url?: string
}

export interface VideoDetail extends VideoWithTags {
  stream_url: string
  thumbnail_url: string
  is_favorited: boolean
  progress_seconds: number
  play_mode: 'direct' | 'remux' | 'transcode'
  /** Absent for a Video that has no Storyboard (yet). */
  storyboard?: Storyboard
}

/**
 * A Video's Storyboard: frames taken every `interval_seconds`, packed left to
 * right, top to bottom into sprite images of `columns` x `rows` frames. Frame n
 * shows the Video somewhere in [n, n + 1) x `interval_seconds`.
 */
export interface Storyboard {
  interval_seconds: number
  frame_width: number
  frame_height: number
  columns: number
  rows: number
  frame_count: number
  /** One URL per sprite, in order. */
  sprite_urls: string[]
}

export interface PaginatedResponse<T> {
  data: T[]
  total: number
  page: number
  page_size: number
}

export interface SuccessResponse<T> {
  data: T
}

export interface VideoListParams {
  page?: number
  page_size?: number
  sort_by?: string
  sort_order?: string
  q?: string
  tag_ids?: string
}

export interface WatchHistoryItem {
  id: string
  video_id: string
  title: string
  thumbnail_url?: string
  duration_seconds: number
  progress_seconds: number
  completed: boolean
  watched_at: string
}

export interface VideoSummaryWithURL {
  id: string
  title: string
  thumbnail_url?: string
  duration_seconds: number
  resolution: string
  file_size_bytes: number
  created_at: string
}

export interface ImportError {
  file_name: string
  error: string
}

export interface ImportJob {
  id: string
  source_id: string
  source_label: string
  status: 'running' | 'completed' | 'failed' | 'cancelled'
  total: number
  processed: number
  imported: number
  skipped: number
  failed: number
  errors: ImportError[]
  started_at: string
  finished_at?: string
}

export interface ImportProgress {
  job_id: string
  file_name: string
  current: number
  total: number
  status: 'processing' | 'success' | 'skipped' | 'error'
  error?: string
  // The job's counts after this file (0 on 'processing'; read them only on results).
  imported: number
  skipped: number
  failed: number
}

export interface BackfillError {
  video_id: string
  original_filename: string
  error: string
}

export type BackfillKind = 'preview' | 'codec' | 'keyframe' | 'code' | 'storyboard'

export interface BackfillJob {
  id: string
  kind: BackfillKind
  status: 'running' | 'completed' | 'failed' | 'cancelled'
  total: number
  processed: number
  succeeded: number
  failed: number
  skipped: number
  current_video_id?: string
  errors: BackfillError[]
  started_at: string
  finished_at?: string
}

export interface BackfillProgress {
  job_id: string
  kind: BackfillKind
  video_id: string
  original_filename: string
  current: number
  total: number
  status: 'processing' | 'success' | 'skipped' | 'error'
  error?: string
  // The job's counts after this Video (0 on 'processing'; read them only on results).
  succeeded: number
  skipped: number
  failed: number
}

export interface MediaSource {
  id: string
  label: string
  mount_path: string
  enabled: boolean
  video_count: number
  created_at: string
  updated_at: string
}

export interface RecommendationItem {
  id: string
  video_id: string
  title: string
  thumbnail_url?: string
  preview_url?: string
  duration_seconds: number
  resolution: string
  file_size_bytes: number
  sort_order: number
  is_fallback: boolean
}

export interface DailyRecommendation {
  id: string
  video_id: string
  recommend_date: string
  sort_order: number
  created_at: string
}

export interface User {
  id: string
  username: string
  role: string
  disabled_at: string | null
  created_at: string
  updated_at: string
}
