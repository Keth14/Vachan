import React from 'react';
import { getAppendixAStrings } from '../../engines/conversation/strings';
import type { AgreementState, ConversationAction } from '../../engines/conversation/types';
import { detectVoiceCapabilities } from '../../engines/voice/capabilities';

interface Props {
  state: AgreementState;
  dispatch: React.Dispatch<ConversationAction>;
}

export const ConsentView: React.FC<Props> = ({ state, dispatch }) => {
  const lang = state.language === 'hi-IN' ? 'hi' : 'en';
  const isHi = lang === 'hi';
  const appA = getAppendixAStrings(lang);
  const bothConsented = state.consent.borrowerConsented && state.consent.lenderConsented;
  const capabilities = detectVoiceCapabilities();

  return (
    <section className="vachan-step-card" aria-labelledby="consent-heading">
      <div className="vachan-step-eyebrow">
        {isHi ? 'चरण 1 · सहमति' : 'Step 1 · Consent'}
      </div>
      <h2 id="consent-heading" className="vachan-step-title">
        {isHi ? 'शुरू करने से पहले दोनों की सहमति' : 'Before we begin'}
      </h2>

      <p className="vachan-prose">{appA.consent}</p>

      <div className="vachan-info-box">
        <p>{appA.identityDisclaimer}</p>
        <p>{appA.legal}</p>
      </div>

      <div className="vachan-consent-grid" role="group" aria-label={isHi ? 'दोनों पक्षों की सहमति' : 'Participant consent'}>
        <button
          type="button"
          className={`vachan-choice-btn ${state.consent.borrowerConsented ? 'selected' : ''}`}
          aria-pressed={state.consent.borrowerConsented}
          onClick={() => dispatch({ type: 'CONSENT_BORROWER' })}
        >
          <span className="vachan-choice-check" aria-hidden="true">
            {state.consent.borrowerConsented ? '✓' : '○'}
          </span>
          <span>
            {isHi
              ? 'उधार लेने वाला आगे बढ़ने के लिए सहमत है'
              : 'Borrower agrees to proceed'}
          </span>
        </button>

        <button
          type="button"
          className={`vachan-choice-btn ${state.consent.lenderConsented ? 'selected' : ''}`}
          aria-pressed={state.consent.lenderConsented}
          onClick={() => dispatch({ type: 'CONSENT_LENDER' })}
        >
          <span className="vachan-choice-check" aria-hidden="true">
            {state.consent.lenderConsented ? '✓' : '○'}
          </span>
          <span>
            {isHi
              ? 'उधार देने वाला आगे बढ़ने के लिए सहमत है'
              : 'Lender agrees to proceed'}
          </span>
        </button>
      </div>

      {!capabilities.canUseRecognition && (
        <div className="vachan-notice-banner" role="status">
          {capabilities.unavailableReason === 'insecure_origin'
            ? isHi
              ? 'यह पेज सुरक्षित HTTPS या localhost पर नहीं है, इसलिए आवाज़ (माइक्रोफ़ोन) बंद है। टाइप करके आगे बढ़ें।'
              : 'Voice input is unavailable on plain HTTP non-localhost origins. Typed mode is ready.'
            : isHi
              ? 'इस ब्राउज़र में स्पीच रिकग्निशन उपलब्ध नहीं है। टाइप करके पूरा समझौता बनाया जा सकता है।'
              : 'Speech recognition is not supported in this browser. Typed mode is ready.'}
        </div>
      )}

      <div className="vachan-step-actions">
        {capabilities.canUseRecognition && (
          <button
            type="button"
            className="vachan-primary-btn"
            disabled={!bothConsented}
            onClick={() => dispatch({ type: 'PROCEED_FROM_CONSENT', inputMode: 'voice' })}
          >
            {isHi ? 'आवाज़ से आगे बढ़ें (Use voice) →' : 'Use voice & continue →'}
          </button>
        )}
        <button
          type="button"
          className={capabilities.canUseRecognition ? 'vachan-secondary-btn' : 'vachan-primary-btn'}
          disabled={!bothConsented}
          onClick={() => dispatch({ type: 'PROCEED_FROM_CONSENT', inputMode: 'typed' })}
        >
          {isHi ? 'टाइप करके आगे बढ़ें →' : 'Type instead & continue →'}
        </button>
      </div>
    </section>
  );
};
