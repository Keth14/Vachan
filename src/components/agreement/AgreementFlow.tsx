import React, { useReducer, useEffect, useRef, useState } from 'react';
import {
  createInitialState,
  conversationReducer,
} from '../../engines/conversation/reducer';
import { sealReviewedAgreement } from '../../engines/conversation/sealing';
import { generateAgreementId } from '../../engines/trust/id';
import type { ExportPackage } from '../../engines/trust/schema';
import {
  saveDraft,
  clearDraft,
  type PersistedDraft,
} from '../../engines/draft/draft';
import {
  VoiceController,
  type ReadingSpeed,
  type VoiceContextBinding,
  type VoiceOrbState,
} from '../../engines/voice/voiceController';
import type { VoiceUnavailableReason } from '../../engines/voice/capabilities';
import { getAppendixAStrings } from '../../engines/conversation/strings';
import {
  formatINR,
  amountToWords,
  digitsSpoken,
  exactRupeesToPaise,
} from '../../engines/conversation/formatting';
import { parseNumber } from '../../engines/language/numbers';
import { VoiceOrb } from '../voice/VoiceOrb';
import { TranscriptReview } from '../voice/TranscriptReview';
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
  initialDraft?: PersistedDraft | null;
  onDraftCleared?: () => void;
  onExitToHome: () => void;
  onVerifyPackage: (pkg: ExportPackage) => void;
}

function isVoiceContextMatching(
  a: VoiceContextBinding,
  b: VoiceContextBinding
): boolean {
  return (
    a.sessionId === b.sessionId &&
    a.role === b.role &&
    a.step === b.step &&
    a.clarifyField === b.clarifyField &&
    a.reviewRevision === b.reviewRevision &&
    a.language === b.language
  );
}

export const AgreementFlow: React.FC<Props> = ({
  language,
  initialDraft,
  onDraftCleared,
  onExitToHome,
  onVerifyPackage,
}) => {
  const isHi = language === 'hi';
  const appA = getAppendixAStrings(language);

  const [state, dispatch] = useReducer(
    conversationReducer,
    { language, initialDraft },
    (init) => {
      const langCode: 'hi-IN' | 'en-IN' = init.language === 'hi' ? 'hi-IN' : 'en-IN';
      if (init.initialDraft) {
        return conversationReducer(createInitialState(langCode, 'live'), {
          type: 'START_RECOVERY_CONSENT',
          parties: init.initialDraft.parties,
          acceptedTerms: init.initialDraft.acceptedTerms,
          disbursementStatus: init.initialDraft.disbursementStatus,
          language: init.initialDraft.language,
          inputMode: init.initialDraft.inputMode,
        });
      }
      return conversationReducer(createInitialState(langCode, 'live'), {
        type: 'START_AGREEMENT',
        mode: 'live',
      });
    }
  );

  // Sync top-level language toggle into reducer
  useEffect(() => {
    const targetLang: 'hi-IN' | 'en-IN' = language === 'hi' ? 'hi-IN' : 'en-IN';
    if (state.language !== targetLang && state.step !== 'SEALING' && state.step !== 'SEALED') {
      dispatch({ type: 'SET_LANGUAGE', language: targetLang });
    }
  }, [language, state.language, state.step]);

  // Draft persistence (live mode only)
  useEffect(() => {
    if (state.mode !== 'live') return;
    if (state.step === 'SEALED' || state.step === 'CANCELLED') {
      clearDraft();
      onDraftCleared?.();
    } else {
      saveDraft(state);
    }
  }, [state, onDraftCleared]);

  // Session-scoped agreementId for idempotent sealing and voice context binding
  const agreementIdRef = useRef<string | null>(null);
  const sessionIdRef = useRef<string>(`session-${Date.now()}`);
  const sealingInFlightRef = useRef(false);

  // Voice controller state
  const [orbState, setOrbState] = useState<VoiceOrbState>('idle');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [comprehensionVoiceError, setComprehensionVoiceError] = useState<string | null>(null);
  const [interimTranscript, setInterimTranscript] = useState('');
  const [finalTranscript, setFinalTranscript] = useState<string | null>(null);
  const [finalTranscriptContext, setFinalTranscriptContext] = useState<VoiceContextBinding | null>(null);
  const [readingSpeed, setReadingSpeed] = useState<ReadingSpeed>('normal');
  const [fallbackBanner, setFallbackBanner] = useState<VoiceUnavailableReason | null>(null);
  const [missingVoiceBanner, setMissingVoiceBanner] = useState<boolean>(false);

  const voiceCtrlRef = useRef<VoiceController | null>(null);
  const currentVoiceContext: VoiceContextBinding = {
    sessionId: sessionIdRef.current,
    step: state.step,
    clarifyField: state.clarifyField,
    reviewRevision: state.reviewRevision,
    role:
      state.step === 'CONFIRM_BORROWER' || state.step === 'COMPREHENSION'
        ? 'borrower'
        : state.step === 'CONFIRM_LENDER'
          ? 'lender'
          : undefined,
    language: state.language,
  };
  const currentVoiceContextRef = useRef<VoiceContextBinding>(currentVoiceContext);
  currentVoiceContextRef.current = currentVoiceContext;

  useEffect(() => {
    const ctrl = new VoiceController({
      callbacks: {
        onStateChange: (next, err) => {
          setOrbState(next);
          setVoiceError(err ?? null);
        },
        onInterimTranscript: (t) => setInterimTranscript(t),
        onFinalTranscript: (text, context) => {
          if (!isVoiceContextMatching(context, currentVoiceContextRef.current)) {
            return;
          }
          setInterimTranscript('');
          setComprehensionVoiceError(null);
          setFinalTranscript(text);
          setFinalTranscriptContext(context);
        },
        onFallbackToTyped: (reason) => {
          setFallbackBanner(reason);
        },
        onMissingVoiceOnce: () => {
          setMissingVoiceBanner(true);
        },
      },
    });
    voiceCtrlRef.current = ctrl;
    setOrbState(ctrl.getState());
    if (!ctrl.getCapabilities().canUseRecognition) {
      setFallbackBanner(ctrl.getCapabilities().unavailableReason ?? 'unsupported_browser');
    }

    return () => {
      ctrl.dispose();
      voiceCtrlRef.current = null;
    };
  }, []);

  // Invalidate active recognition/speech & clear pending transcript whenever step, field, revision, or language changes
  useEffect(() => {
    voiceCtrlRef.current?.invalidateContext();
    setInterimTranscript('');
    setFinalTranscript(null);
    setFinalTranscriptContext(null);
    setComprehensionVoiceError(null);
  }, [state.step, state.clarifyField, state.reviewRevision, state.language]);

  const buildCurrentPromptForSpeech = (): string => {
    const snap = state.reviewSnapshot;
    switch (state.step) {
      case 'COLLECT':
        return isHi
          ? 'रकम, ब्याज दर और कितने महीनों के लिए है, बताइए।'
          : 'Please describe the loan amount, interest rate, and duration in months.';
      case 'CLARIFY':
        if (state.clarifyField === 'principal') {
          return isHi ? 'मूल रकम कितनी है?' : 'What is the loan amount in rupees?';
        }
        if (state.clarifyField === 'rate') {
          return isHi ? 'ब्याज दर कितने प्रतिशत है?' : 'What is the interest rate in percent?';
        }
        if (state.clarifyField === 'ratePeriod') return appA.askPeriod;
        if (state.clarifyField === 'method') return appA.askMethod;
        return appA.askDuration;
      case 'DISBURSEMENT':
        return appA.askDisbursement(state.parties.borrowerName);
      case 'REVIEW':
        if (!snap) return '';
        return isHi
          ? `समीक्षा: मूल रकम ${amountToWords(snap.terms.principalPaise, 'hi')}, अंक ${digitsSpoken(snap.terms.principalPaise)}। कुल वापसी ${amountToWords(snap.computed.totalPaise, 'hi')}, अंक ${digitsSpoken(snap.computed.totalPaise)}। ${appA.durationStart(snap.terms.durationMonths, snap.parties.borrower.name, snap.terms.durationDays)} ${appA.disbursementStatus(snap.disbursement.status)}`
          : `Review: Principal ${amountToWords(snap.terms.principalPaise, 'en')}, digits ${digitsSpoken(snap.terms.principalPaise)}. Total repayment ${amountToWords(snap.computed.totalPaise, 'en')}, digits ${digitsSpoken(snap.computed.totalPaise)}. ${appA.durationStart(snap.terms.durationMonths, snap.parties.borrower.name, snap.terms.durationDays)} ${appA.disbursementStatus(snap.disbursement.status)}`;
      case 'COMPREHENSION':
        return snap ? appA.comprehension(snap.terms.durationMonths, snap.terms.durationDays) : '';
      case 'CONFIRM_BORROWER':
      case 'CONFIRM_LENDER': {
        if (!snap) return '';
        const isBor = state.step === 'CONFIRM_BORROWER';
        const name = isBor ? snap.parties.borrower.name : snap.parties.lender.name;
        const rateText =
          snap.terms.fixedRepaymentPaise !== undefined
            ? (isHi ? 'तय वापसी रकम' : 'Fixed repayment; no separate percentage agreed')
            : snap.terms.rateBps === 0
            ? isHi ? '0 प्रतिशत' : '0 percent'
            : `${snap.terms.rateBps / 100}% ${snap.terms.ratePeriod === 'month' ? (isHi ? 'प्रति माह' : 'per month') : (isHi ? 'प्रति वर्ष' : 'per year')}`;
        const methodText =
          snap.terms.method === 'none'
            ? ''
            : snap.terms.method === 'simple'
              ? isHi ? 'साधारण ब्याज' : 'simple interest'
              : isHi ? 'चक्रवृद्धि मासिक' : 'compound monthly';
        const params = {
          name,
          principal: `${formatINR(snap.terms.principalPaise)} (${digitsSpoken(snap.terms.principalPaise)})`,
          rate: rateText,
          method: methodText,
          total: `${formatINR(snap.computed.totalPaise)} (${digitsSpoken(snap.computed.totalPaise)})`,
          n: snap.terms.durationMonths,
          days: snap.terms.durationDays,
          borrower: snap.parties.borrower.name,
          disbursementStatus: snap.disbursement.status,
        };
        return isBor ? appA.confirmBorrower(params) : appA.confirmLender(params);
      }
      case 'SEALED':
        return isHi ? 'आपका वचन रिकॉर्ड सील और हस्ताक्षरित हो गया है।' : 'Your agreement record is sealed and signed.';
      default:
        return '';
    }
  };

  const handleAcceptTranscript = (acceptedText: string, provenance: 'voice' | 'typed') => {
    if (
      !finalTranscriptContext ||
      !isVoiceContextMatching(finalTranscriptContext, currentVoiceContextRef.current)
    ) {
      setFinalTranscript(null);
      setFinalTranscriptContext(null);
      setInterimTranscript('');
      return;
    }

    if (state.step === 'COMPREHENSION') {
      const lower = acceptedText.trim().toLowerCase();
      if (lower === 'skip' || lower === 'chhodo' || lower === 'छोड़ो') {
        setFinalTranscript(null);
        setFinalTranscriptContext(null);
        setInterimTranscript('');
        setComprehensionVoiceError(null);
        dispatch({ type: 'SKIP_COMPREHENSION', revision: state.reviewRevision });
        return;
      }
      let paise = exactRupeesToPaise(acceptedText);
      if (paise === null) {
        const parsed = parseNumber(acceptedText);
        if (parsed.status === 'valid' && parsed.paise !== undefined) {
          paise = parsed.paise;
        }
      }
      if (paise !== null) {
        setFinalTranscript(null);
        setFinalTranscriptContext(null);
        setInterimTranscript('');
        setComprehensionVoiceError(null);
        dispatch({
          type: 'SUBMIT_COMPREHENSION',
          answerPaise: paise,
          revision: state.reviewRevision,
        });
      } else {
        // A4: Do NOT silently clear unrecognized comprehension transcripts
        setComprehensionVoiceError(
          isHi
            ? 'सुनी गई रकम समझ नहीं आई। कृपया ऊपर सुधारें (Fix) या नीचे टाइप करें।'
            : 'Could not interpret that amount as rupees. Please edit it above or type your answer below.'
        );
      }
      return;
    }

    setFinalTranscript(null);
    setFinalTranscriptContext(null);
    setInterimTranscript('');
    setComprehensionVoiceError(null);

    if (state.step === 'COLLECT') {
      dispatch({ type: 'SUBMIT_COLLECT_UTTERANCE', text: acceptedText, via: provenance });
      return;
    }

    if (state.step === 'CLARIFY') {
      dispatch({ type: 'SUBMIT_CLARIFY_TEXT', text: acceptedText, via: provenance });
      return;
    }

    if (state.step === 'CONFIRM_BORROWER' || state.step === 'CONFIRM_LENDER') {
      dispatch({
        type:
          state.step === 'CONFIRM_BORROWER'
            ? 'SUBMIT_BORROWER_CONFIRMATION'
            : 'SUBMIT_LENDER_CONFIRMATION',
        decision: 'utterance',
        text: acceptedText,
        at: new Date().toISOString(),
        via: provenance,
        revision: state.reviewRevision,
      });
    }
  };

  const handleSealNow = () => {
    if (sealingInFlightRef.current || state.step === 'SEALED') return;
    sealingInFlightRef.current = true;
    const rev = state.reviewRevision;

    voiceCtrlRef.current?.invalidateContext();
    if (!agreementIdRef.current) {
      agreementIdRef.current = generateAgreementId();
    }

    const beginAction = {
      type: 'BEGIN_SEALING' as const,
      revision: rev,
      agreementId: agreementIdRef.current,
    };
    dispatch(beginAction);

    const sealingState = conversationReducer(state, beginAction);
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
      clearDraft();
      onDraftCleared?.();
      dispatch({ type: 'SEALING_SUCCEEDED', pkg: res.pkg, revision: rev });
    } else {
      dispatch({ type: 'SEALING_FAILED', error: res.error, revision: rev });
    }
    sealingInFlightRef.current = false;
  };

  const showVoiceControls =
    state.step === 'COLLECT' ||
    state.step === 'CLARIFY' ||
    state.step === 'COMPREHENSION' ||
    state.step === 'CONFIRM_BORROWER' ||
    state.step === 'CONFIRM_LENDER';

  const showReadAloudControls =
    showVoiceControls || state.step === 'DISBURSEMENT' || state.step === 'REVIEW' || state.step === 'SEALED';

  const canCancel =
    state.step !== 'SEALING' &&
    state.step !== 'SEALED' &&
    state.step !== 'CANCELLED' &&
    state.step !== 'HOME';

  return (
    <main className="vachan-flow-container">
      {/* Voice capability / fallback banners */}
      {fallbackBanner && state.step !== 'CONSENT' && (
        <div className="vachan-notice-banner" role="status">
          {fallbackBanner === 'permission_denied'
            ? isHi
              ? 'माइक्रोफ़ोन की अनुमति नहीं मिली — टाइपिंग मोड सक्रिय है। आपका वचन सुरक्षित है।'
              : 'Microphone permission was denied — switched to typed mode automatically. Your progress is preserved.'
            : fallbackBanner === 'insecure_origin'
              ? isHi
                ? 'असुरक्षित HTTP कनेक्शन पर माइक्रोफ़ोन बंद है — टाइपिंग मोड सक्रिय है।'
                : 'Voice recognition is blocked on non-localhost HTTP — typed mode is active.'
              : isHi
                ? 'इस ब्राउज़र में आवाज़ पहचान उपलब्ध नहीं है — टाइपिंग मोड सक्रिय है।'
                : 'Speech recognition is unavailable here — typed mode is active.'}
        </div>
      )}

      {missingVoiceBanner && (
        <div className="vachan-notice-banner" role="status">
          {isHi
            ? 'इस डिवाइस पर चुनी गई भाषा की आवाज़ उपलब्ध नहीं है। सभी निर्देश स्क्रीन पर दिख रहे हैं।'
            : 'Voice output is unavailable for the selected language on this device. All prompts remain visible as text.'}
        </div>
      )}

      {/* Live region for reducer errors and notices */}
      {(state.lastError || voiceError) && (
        <div className="vachan-error-banner" role="alert" aria-live="assertive">
          {state.lastError || voiceError}
        </div>
      )}
      {state.lastNotice && !state.lastError && (
        <div className="vachan-notice-banner" role="status" aria-live="polite">
          {state.lastNotice}
        </div>
      )}

      {/* Voice Orb, Read Aloud & Transcript Review */}
      {showReadAloudControls && (
        <div className="vachan-voice-bar" aria-label={isHi ? 'आवाज़ नियंत्रण' : 'Voice controls'}>
          {showVoiceControls && (
            <VoiceOrb
              orbState={orbState}
              language={language}
              onTap={() => voiceCtrlRef.current?.handleOrbTap(currentVoiceContext)}
            />
          )}

          <div className="vachan-speech-tools">
            <button
              type="button"
              className="vachan-change-btn"
              onClick={() =>
                voiceCtrlRef.current?.speak(
                  buildCurrentPromptForSpeech(),
                  state.language,
                  readingSpeed
                )
              }
            >
              {isHi ? '🔊 पढ़कर सुनाएँ' : '🔊 Read prompt aloud'}
            </button>

            <button
              type="button"
              className="vachan-change-btn"
              onClick={() => setReadingSpeed((s) => (s === 'normal' ? 'slow' : 'normal'))}
            >
              {isHi
                ? `गति: ${readingSpeed === 'slow' ? 'धीमी' : 'सामान्य'}`
                : `Speed: ${readingSpeed === 'slow' ? 'Slow' : 'Normal'}`}
            </button>
          </div>

          {showVoiceControls && (
            <TranscriptReview
              language={language}
              interimText={interimTranscript}
              finalTranscript={finalTranscript}
              onAccept={handleAcceptTranscript}
              onDiscard={() => {
                setFinalTranscript(null);
                setFinalTranscriptContext(null);
                setInterimTranscript('');
                setComprehensionVoiceError(null);
              }}
            />
          )}
          {comprehensionVoiceError && (
            <p className="vachan-field-error" role="alert">
              {comprehensionVoiceError}
            </p>
          )}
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
            onClick={() => {
              clearDraft();
              onDraftCleared?.();
              dispatch({ type: 'CANCEL_AGREEMENT' });
            }}
          >
            {isHi ? 'रद्द करें और हटाएँ (Cancel & discard)' : 'Cancel and discard'}
          </button>
        </div>
      )}
    </main>
  );
};
