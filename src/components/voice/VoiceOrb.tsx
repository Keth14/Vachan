import React from 'react';
import type { VoiceOrbState } from '../../engines/voice/voiceController';

interface Props {
  orbState: VoiceOrbState;
  language: 'hi' | 'en';
  onTap: () => void;
  disabled?: boolean;
}

export const VoiceOrb: React.FC<Props> = ({
  orbState,
  language,
  onTap,
  disabled = false,
}) => {
  const isHi = language === 'hi';

  const label = (() => {
    switch (orbState) {
      case 'listening':
        return isHi ? 'सुन रहा है — रोकने के लिए दबाएँ' : 'Listening — tap to stop';
      case 'speaking':
        return isHi ? 'बोल रहा है — रोकने के लिए दबाएँ' : 'Speaking — tap to interrupt';
      case 'thinking':
        return isHi ? 'प्रक्रिया जारी है...' : 'Processing...';
      case 'unavailable':
        return isHi ? 'माइक्रोफ़ोन उपलब्ध नहीं है' : 'Microphone unavailable — use typing';
      case 'error':
        return isHi ? 'पुनः बोलने के लिए दबाएँ' : 'Tap to speak again';
      case 'idle':
      default:
        return isHi ? 'बोलने के लिए दबाएँ' : 'Tap to speak';
    }
  })();

  return (
    <div className="vachan-orb-wrapper">
      <button
        type="button"
        className={`vachan-voice-orb state-${orbState}`}
        onClick={onTap}
        disabled={disabled || orbState === 'unavailable'}
        aria-label={label}
        aria-pressed={orbState === 'listening'}
      >
        <span className="vachan-orb-core" aria-hidden="true">
          {orbState === 'listening'
            ? '●'
            : orbState === 'speaking'
              ? '◉'
              : orbState === 'thinking'
                ? '⋯'
                : orbState === 'unavailable'
                  ? '⊘'
                  : '🎤'}
        </span>
      </button>
      <span className="vachan-orb-caption" aria-live="polite">
        {label}
      </span>
    </div>
  );
};
