export function decideBackAction({ canGoBack = false, companion = false, fallbackLabel = 'Zur Startseite' } = {}) {
  if (companion) return {mode: 'close', label: 'Fenster schließen'};
  if (canGoBack) return {mode: 'back', label: 'Zurück'};
  return {mode: 'fallback', label: fallbackLabel};
}
