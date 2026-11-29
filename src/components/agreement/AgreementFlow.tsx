import React, { useReducer, useEffect, useRef } from 'react';
import {
  createInitialState,
  conversationReducer,
} from '../../engines/conversation/reducer';
import { sealReviewedAgreement } from '../../engines/conversation/sealing';
import { generateAgreementId } from '../../engines/trust/id';
import type { ExportPackage } from '../../engines/trust/schema';
import { ConsentView } from './ConsentView';
import { PartiesView } from './PartiesView';
import { CollectView } from './CollectView';
import { ClarifyView } from './ClarifyView';
import { DisbursementView } from './DisbursementView';
import { ReviewView } from './ReviewView';
import { HandoffView } from './HandoffView';
import { ComprehensionView } from './ComprehensionView';
import { ConfirmationView } from './ConfirmationView';
import { SealedView } from './SealedView';

interface Props {
  language: 'hi' | 'en';
  onExitToHome: () => void;
  onVerifyPackage: (pkg: ExportPackage) => void;
}

export const AgreementFlow: React.FC<Props> = ({
  language,
  onExitToHome,
  onVerifyPackage,
}) => {
  const isHi = language === 'hi';
  const [state, dispatch] = useReducer(
    conversationReducer,
    (language === 'hi' ? 'hi-IN' : 'en-IN') as 'hi-IN' | 'en-IN',
    (lang) => conversationReducer(createInitialState(lang), { type: 'START_AGREEMENT' })
  );

  // Sync top-level language toggle into reducer
  useEffect(() => {
    const targetLang: 'hi-IN' | 'en-IN' = language === 'hi' ? 'hi-IN' : 'en-IN';
    if (state.language !== targetLang && state.step !== 'SEALING' && state.step !== 'SEALED') {
      dispatch({ type: 'SET_LANGUAGE', language: targetLang });
    }
  }, [language, state.language, state.step]);

  // Session-scoped agreementId for idempotent sealing
  const agreementIdRef = useRef<string | null>(null);
  const sealingInFlightRef = useRef(false);

  const handleSealNow = () => {
    if (sealingInFlightRef.current || state.step === 'SEALED') return;
    sealingInFlightRef.current = true;
    const rev = state.reviewRevision;

    dispatch({ type: 'BEGIN_SEALING', revision: rev });

    if (!agreementIdRef.current) {
      agreementIdRef.current = generateAgreementId();
    }

    const sealingState = conversationReducer(state, { type: 'BEGIN_SEALING', revision: rev });
    if (sealingState.step !== 'SEALING') {
      sealingInFlightRef.current = false;
      return;
    }

    const res = sealReviewedAgreement(
      sealingState,
      agreementIdRef.current,
      new Date().toISOString()
    );

    if (res.ok) {
      dispatch({ type: 'SEALING_SUCCEEDED', pkg: res.pkg, revision: rev });
    } else {
      dispatch({ type: 'SEALING_FAILED', error: res.error, revision: rev });
    }
    sealingInFlightRef.current = false;
  };

  const canCancel =
    state.step !== 'SEALING' &&
    state.step !== 'SEALED' &&
    state.step !== 'CANCELLED' &&
    state.step !== 'HOME';

  return (
    <main className="vachan-flow-container">
      {/* Live region for reducer errors and notices */}
      {state.lastError && (
        <div className="vachan-error-banner" role="alert" aria-live="assertive">
          {state.lastError}
        </div>
      )}
      {state.lastNotice && !state.lastError && (
        <div className="vachan-notice-banner" role="status" aria-live="polite">
          {state.lastNotice}
        </div>
      )}

      {state.step === 'CONSENT' && <ConsentView state={state} dispatch={dispatch} />}
      {state.step === 'PARTIES' && <PartiesView state={state} dispatch={dispatch} />}
      {state.step === 'COLLECT' && <CollectView state={state} dispatch={dispatch} />}
      {state.step === 'CLARIFY' && <ClarifyView state={state} dispatch={dispatch} />}
      {state.step === 'DISBURSEMENT' && <DisbursementView state={state} dispatch={dispatch} />}
      {state.step === 'REVIEW' && <ReviewView state={state} dispatch={dispatch} />}
      {state.step === 'HANDOFF_BORROWER' && (
        <HandoffView role="borrower" state={state} dispatch={dispatch} />
      )}
      {state.step === 'COMPREHENSION' && <ComprehensionView state={state} dispatch={dispatch} />}
      {state.step === 'CONFIRM_BORROWER' && (
        <ConfirmationView role="borrower" state={state} dispatch={dispatch} />
      )}
      {state.step === 'HANDOFF_LENDER' && (
        <HandoffView role="lender" state={state} dispatch={dispatch} />
      )}
      {state.step === 'CONFIRM_LENDER' && (
        <ConfirmationView
          role="lender"
          state={state}
          dispatch={dispatch}
          onSealNow={handleSealNow}
        />
      )}
      {state.step === 'SEALING' && (
        <section className="vachan-step-card" aria-live="polite">
          <h2 className="vachan-step-title">
            {isHi ? 'रिकॉर्ड हस्ताक्षरित हो रहा है...' : 'Sealing and signing record...'}
          </h2>
        </section>
      )}
      {state.step === 'SEALED' && state.sealedPackage && (
        <SealedView
          pkg={state.sealedPackage}
          language={language}
          onVerifyPackage={onVerifyPackage}
          onReturnHome={onExitToHome}
        />
      )}

      {state.step === 'REJECTED' && (
        <section className="vachan-step-card" aria-labelledby="rejected-heading">
          <div className="vachan-step-eyebrow">
            {isHi ? 'सहमति अस्वीकृत' : 'Agreement not confirmed'}
          </div>
          <h2 id="rejected-heading" className="vachan-step-title">
            {isHi
              ? `${state.rejectionSource === 'borrower' ? state.parties.borrowerName : state.parties.lenderName} ने इन शर्तों पर सहमति नहीं दी।`
              : `${state.rejectionSource === 'borrower' ? state.parties.borrowerName : state.parties.lenderName} did not agree to these terms.`}
          </h2>
          <p className="vachan-prose">
            {isHi
              ? 'यह वचन रिकॉर्ड सील नहीं किया गया है। आप शर्तें बदलने के लिए वापस जा सकते हैं या इसे रद्द कर सकते हैं।'
              : 'No record was sealed. You can return to Review to change a term, or cancel and discard this draft.'}
          </p>
          <div className="vachan-step-actions">
            <button
              type="button"
              className="vachan-primary-btn"
              onClick={() => dispatch({ type: 'RETURN_TO_REVIEW_FROM_REJECTED' })}
            >
              {isHi ? '← शर्तें बदलें (Review पर लौटें)' : '← Change a term (Return to Review)'}
            </button>
            <button
              type="button"
              className="vachan-danger-btn"
              onClick={() => dispatch({ type: 'CANCEL_AGREEMENT' })}
            >
              {isHi ? 'रद्द करें और हटाएँ' : 'Cancel and discard'}
            </button>
          </div>
        </section>
      )}

      {state.step === 'CANCELLED' && (
        <section className="vachan-step-card" aria-labelledby="cancelled-heading">
          <h2 id="cancelled-heading" className="vachan-step-title">
            {isHi ? 'वचन रद्द कर दिया गया' : 'Agreement cancelled and discarded'}
          </h2>
          <p className="vachan-prose">
            {isHi
              ? 'कोई भी रिकॉर्ड सील या सहेजा नहीं गया है।'
              : 'No record was sealed or saved.'}
          </p>
          <div className="vachan-step-actions">
            <button type="button" className="vachan-primary-btn" onClick={onExitToHome}>
              {isHi ? '← मुख्य पृष्ठ पर लौटें' : '← Return to Home'}
            </button>
          </div>
        </section>
      )}

      {canCancel && (
        <div className="vachan-cancel-bar">
          <button
            type="button"
            className="vachan-link-btn danger"
            onClick={() => dispatch({ type: 'CANCEL_AGREEMENT' })}
          >
            {isHi ? 'रद्द करें और हटाएँ (Cancel & discard)' : 'Cancel and discard'}
          </button>
        </div>
      )}
    </main>
  );
};
