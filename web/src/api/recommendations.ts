import client from './client'
import type { RecommendationItem } from '../types'
import { localDate } from '../lib/localDate'
import { ApiError } from './errors'

export async function getTodayRecommendations(fallbackCount?: number): Promise<RecommendationItem[]> {
  // The server picks the Daily Recommendations for the browser's local date.
  const today = localDate(new Date())
  const params: Record<string, string | number> = { date: today }
  if (fallbackCount) params.fallback_count = fallbackCount
  const res = await client.get<RecommendationItem[]>('/recommendations/today', { params })
  return res.data
}

// getTodayHero returns the one Video the home page features for the browser's
// local day, or null when nothing is left to recommend.
export async function getTodayHero(): Promise<RecommendationItem | null> {
  try {
    const res = await client.get<RecommendationItem>('/recommendations/today/hero', { params: { date: localDate(new Date()) } })
    return res.data
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null
    throw err
  }
}
