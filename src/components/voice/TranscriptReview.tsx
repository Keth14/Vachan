import React, { useState, useEffect, useRef } from 'react';

interface Props {
  language: 'hi' | 'en';
  interimText: string;
  finalTranscript: string | null;
  onAccept: (acceptedText: string, provenance: 'voice' | 'typed') => void;
  onDiscard: () => void;
}

export const TranscriptReview: React.FC<Props> = ({
  language,
  interimText,
  finalTranscript,
  onAccept,
  onDiscard,
}) => {
  const isHi = language === 'hi';
  const [editedText, setEditedText] = useState(finalTranscript ?? '');
  const [isFixing, setIsFixing] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setEditedText(finalTranscript ?? '');
    setIsFixing(false);
  }, [finalTranscript]);

  if (!finalTranscript && !interimText) return null;

  if (!finalTranscript && interimText) {
    return (
      <div className="vachan-transcript-interim" aria-live="polite">
        <span className="vachan-subtext">{isHi ? 'सुना जा रहा है:' : 'Hearing:'}</span>{' '}
        <span>{interimText}</span>
      </div>
    );
  }

  const handleUseThis = () => {
    const trimmed = editedText.trim();
    if (!trimmed) return;
    // Preserve actual provenance: if edited, label as 'typed'; otherwise 'voice'
    const wasEdited = trimmed !== (finalTranscript ?? '').trim();
    onAccept(trimmed, wasEdited ? 'typed' : 'voice');
  };

  const handleFix = () => {
    setIsFixing(true);
    setTimeout(() => inputRef.current?.focus(), 20);
  };

  return (
    <div className="vachan-transcript-review" role="region" aria-label={isHi ? 'सुना गया पाठ जाँचें' : 'Review heard text'}>
      <label htmlFor="heard-transcript-input" className="vachan-label">
        {isHi ? 'जो सुना गया (जाँचें या सुधारें):' : 'What was heard (review or edit):'}
      </label>
      <input
        ref={inputRef}
        id="heard-transcript-input"
        type="text"
        className="vachan-input"
        value={editedText}
        onChange={(e) => setEditedText(e.target.value)}
        readOnly={!isFixing && false}
      />
      <div className="vachan-secondary-row">
        <button
          type="button"
          className="vachan-primary-btn"
          onClick={handleUseThis}
          disabled={!editedText.trim()}
        >
          {isHi ? 'यह उपयोग करें (Use this)' : 'Use this'}
        </button>
        <button
          type="button"
          className="vachan-secondary-btn"
          onClick={handleFix}
        >
          {isHi ? 'सुधारें (Fix)' : 'Fix'}
        </button>
        <button
          type="button"
          className="vachan-link-btn"
          onClick={onDiscard}
        >
          {isHi ? 'हटाएँ' : 'Discard'}
        </button>
      </div>
    </div>
  );
};
