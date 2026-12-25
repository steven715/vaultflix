// Viewer preferences that outlive a page: volume and playback speed.

const VOLUME_KEY = 'vaultflix-volume'
const RATE_KEY = 'vaultflix-playback-rate'

function readNumber(key: string, min: number, max: number): number | null {
  const raw = localStorage.getItem(key)
  if (raw === null) return null
  const value = Number.parseFloat(raw)
  return Number.isFinite(value) && value >= min && value <= max ? value : null
}

/** Applies the remembered volume and playback speed to a media element. */
export function applyPlayerPreferences(el: HTMLMediaElement) {
  const volume = readNumber(VOLUME_KEY, 0, 1)
  if (volume !== null) el.volume = volume
  const rate = readNumber(RATE_KEY, 0.25, 4)
  if (rate !== null) {
    // A reload (Stream Token refresh) resets playbackRate to the default one.
    el.defaultPlaybackRate = rate
    el.playbackRate = rate
  }
}

export function rememberVolume(el: HTMLMediaElement) {
  localStorage.setItem(VOLUME_KEY, String(el.volume))
}

/** Keeps the element's current speed: for later pages, and for this element's next reload. */
export function rememberPlaybackRate(el: HTMLMediaElement) {
  el.defaultPlaybackRate = el.playbackRate
  localStorage.setItem(RATE_KEY, String(el.playbackRate))
}
