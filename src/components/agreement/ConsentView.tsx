import React from 'react';
import { getAppendixAStrings } from '../../engines/conversation/strings';
import type { AgreementState, ConversationAction } from '../../engines/conversation/types';

interface Props {
  state: AgreementState;
  dispatch: React.Dispatch<ConversationAction>;
}

export const ConsentView: React.FC<Props> = ({ state, dispatch }) => {
  const lang = state.language === 'hi-IN' ? 'hi' : 'en';
  const isHi = lang === 'hi';
  const appA = getAppendixAStrings(lang);
  const bothConsented = state.consent.borrowerConsented && state.consent.lenderConsented;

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

      <p className="vachan-hint">
        {isHi
          ? 'आवाज़ (माइक्रोफ़ोन) समर्थन अगले चरण (Pass 4) में जुड़ेगा। अभी टाइप करके पूरा समझौता बनाया जा सकता है।'
          : 'Typed input is active now. Voice recognition arrives in Pass 4.'}
      </p>

      <div className="vachan-step-actions">
        <button
          type="button"
          className="vachan-primary-btn"
          disabled={!bothConsented}
          onClick={() => dispatch({ type: 'PROCEED_FROM_CONSENT', inputMode: 'typed' })}
        >
          {isHi ? 'टाइप करके आगे बढ़ें →' : 'Type instead & continue →'}
        </button>
      </div>
    </section>
  );
};
