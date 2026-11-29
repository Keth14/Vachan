export type VoiceUnavailableReason =
  | 'insecure_origin'
  | 'unsupported_browser'
  | 'permission_denied'
  | 'recognition_unavailable';

export interface VoiceCapabilities {
  isSecureOrigin: boolean;
  hasRecognitionAPI: boolean;
  hasSynthesisAPI: boolean;
  canUseRecognition: boolean;
  isFirefox?: boolean;
  unavailableReason?: VoiceUnavailableReason;
}

export function isSecureOriginForVoice(
  loc: { protocol?: string; hostname?: string } | undefined = typeof window !== 'undefined'
    ? window.location
    : undefined
): boolean {
  if (!loc) return false;
  if (loc.protocol === 'https:') return true;
  const host = (loc.hostname ?? '').toLowerCase();
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
}

export function getSpeechRecognitionConstructor(
  win: any = typeof window !== 'undefined' ? window : undefined
): any | null {
  if (!win) return null;
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function detectVoiceCapabilities(
  win: any = typeof window !== 'undefined' ? window : undefined
): VoiceCapabilities {
  const isSecure = isSecureOriginForVoice(win?.location);
  const hasRec = Boolean(getSpeechRecognitionConstructor(win));
  const hasSynth = Boolean(win && 'speechSynthesis' in win && win.speechSynthesis);

  if (!isSecure) {
    return {
      isSecureOrigin: false,
      hasRecognitionAPI: hasRec,
      hasSynthesisAPI: hasSynth,
      canUseRecognition: false,
      unavailableReason: 'insecure_origin',
    };
  }

  if (!hasRec) {
    const ua = String(win?.navigator?.userAgent ?? '');
    return {
      isSecureOrigin: true,
      hasRecognitionAPI: false,
      hasSynthesisAPI: hasSynth,
      canUseRecognition: false,
      isFirefox: /Firefox/i.test(ua),
      unavailableReason: 'unsupported_browser',
    };
  }

  return {
    isSecureOrigin: true,
    hasRecognitionAPI: true,
    hasSynthesisAPI: hasSynth,
    canUseRecognition: true,
  };
}

/**
 * Strictly select a matching device voice for hi-IN or en-IN.
 * Never silently substitutes an unrelated language voice (Pass 4 §6).
 */
export function findMatchingVoice(
  voices: SpeechSynthesisVoice[],
  lang: 'hi-IN' | 'en-IN'
): SpeechSynthesisVoice | null {
  if (!Array.isArray(voices) || voices.length === 0) return null;

  const targetLower = lang.toLowerCase();
  const exact = voices.find((v) => v.lang?.toLowerCase() === targetLower);
  if (exact) return exact;

  const primary = targetLower.split('-')[0]; // 'hi' or 'en'
  const sameLang = voices.find((v) => v.lang?.toLowerCase().startsWith(`${primary}-`) || v.lang?.toLowerCase() === primary);
  return sameLang ?? null;
}
