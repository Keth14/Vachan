import React, { useState, useReducer, useEffect, useRef } from 'react';
import {
  createInitialState,
  conversationReducer,
  normalizeAndValidateName,
} from '../../engines/conversation/reducer';
import {
  exactRupeesToPaise,
  exactPercentToBps,
  formatINR,
} from '../../engines/conversation/formatting';
import { sealReviewedAgreement } from '../../engines/conversation/sealing';
import {
  createEmptyUnderstanding,
  processConversationSegment,
  getNextClarificationQuestion,
  buildSpokenAgreementSummary,
} from '../../engines/conversation/understanding';
import { findMatchingVoice } from '../../engines/voice/capabilities';
import { generateAgreementId } from '../../engines/trust/id';
import type { ExportPackage } from '../../engines/trust/schema';
import {
  DEFAULT_DEMO_CONFIG,
  buildDemoUtterances,
  type DemoConfig,
} from '../../engines/demo/demoScript';
import { ConsentView } from '../agreement/ConsentView';
import { PartiesView } from '../agreement/PartiesView';
import { CollectView } from '../agreement/CollectView';
import { ClarifyView } from '../agreement/ClarifyView';
import { DisbursementView } from '../agreement/DisbursementView';
import { ReviewView } from '../agreement/ReviewView';
import { HandoffView } from '../agreement/HandoffView';
import { ComprehensionView } from '../agreement/ComprehensionView';
import { ConfirmationView } from '../agreement/ConfirmationView';
import { SealedView } from '../agreement/SealedView';

interface Props {
  language: 'hi' | 'en';
  onExitToHome: () => void;
  onVerifyPackage: (pkg: ExportPackage) => void;
}

export const DemoFlow: React.FC<Props> = ({
  language,
  onExitToHome,
  onVerifyPackage,
}) => {
  const isHi = language === 'hi';
  const [phase, setPhase] = useState<'setup' | 'running'>('setup');
  const [config, setConfig] = useState<DemoConfig>(DEFAULT_DEMO_CONFIG);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [simulatedLog, setSimulatedLog] = useState<string>('');

  const [state, dispatch] = useReducer(
    conversationReducer,
    (language === 'hi' ? 'hi-IN' : 'en-IN') as 'hi-IN' | 'en-IN',
    (lang) => createInitialState(lang, 'demo')
  );

  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const agreementIdRef = useRef<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const targetLang: 'hi-IN' | 'en-IN' = language === 'hi' ? 'hi-IN' : 'en-IN';
    if (state.language !== targetLang && state.step !== 'SEALING' && state.step !== 'SEALED') {
      dispatch({ type: 'SET_LANGUAGE', language: targetLang });
    }
  }, [language, state.language, state.step]);

  const clearTimer = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const validateAndStart = (e: React.FormEvent) => {
    e.preventDefault();
    setSetupError(null);

    const lCheck = normalizeAndValidateName(config.lenderName);
    if (!lCheck.valid) {
      setSetupError(`Lender: ${lCheck.error}`);
      return;
    }
    const bCheck = normalizeAndValidateName(config.borrowerName);
    if (!bCheck.valid) {
      setSetupError(`Borrower: ${bCheck.error}`);
      return;
    }
    const paise = exactRupeesToPaise(config.principalRupees);
    if (paise === null || paise < 10000 || paise > 1000000000) {
      setSetupError('Principal must be between ₹100 and ₹1,00,00,000.');
      return;
    }
    const bps = exactPercentToBps(config.ratePercent);
    if (bps === null || bps < 0 || bps > 10000) {
      setSetupError('Rate must be between 0% and 100% (max 2 decimals).');
      return;
    }
    if (!/^\d+$/.test(config.durationMonths.trim())) {
      setSetupError('Duration must be a whole number of months.');
      return;
    }
    const dur = Number(config.durationMonths.trim());
    if (dur < 1 || dur > 120) {
      setSetupError('Duration must be between 1 and 120 months.');
      return;
    }

    clearTimer();
    agreementIdRef.current = generateAgreementId();
    dispatch({ type: 'RESET_TO_HOME' });
    dispatch({ type: 'START_AGREEMENT', mode: 'demo' });
    setIsPaused(false);
    setSimulatedLog(isHi ? 'सिम्युलेटेड सत्र शुरू हुआ' : 'Simulated session started');
    setPhase('running');
  };

  const advanceOneStep = () => {
    if (!mountedRef.current) return;
    const utterances = buildDemoUtterances(config);
    const now = new Date().toISOString();
    const rev = state.reviewRevision;

    switch (state.step) {
      case 'CONSENT': {
        if (!state.consent.borrowerConsented) {
          setSimulatedLog('[Simulated] Borrower taps consent');
          dispatch({ type: 'CONSENT_BORROWER' });
        } else if (!state.consent.lenderConsented) {
          setSimulatedLog('[Simulated] Lender taps consent');
          dispatch({ type: 'CONSENT_LENDER' });
        } else {
          setSimulatedLog('[Simulated] Proceeding with typed simulation');
          dispatch({ type: 'PROCEED_FROM_CONSENT', inputMode: 'typed' });
        }
        break;
      }
      case 'PARTIES': {
        setSimulatedLog(`[Simulated] Parties: ${config.lenderName} & ${config.borrowerName}`);
        dispatch({
          type: 'SUBMIT_PARTIES',
          lenderName: config.lenderName,
          borrowerName: config.borrowerName,
        });
        break;
      }
      case 'COLLECT': {
        const u = processConversationSegment(
          createEmptyUnderstanding(),
          utterances.collectUtterance
        );
        const q = getNextClarificationQuestion(u, language);
        setSimulatedLog(
          q
            ? `[Simulated discussion] "${utterances.collectUtterance}" → Vachan asks: "${q.text}"`
            : `[Simulated discussion] "${utterances.collectUtterance}"`
        );
        if (q && typeof window !== 'undefined' && window.speechSynthesis && typeof SpeechSynthesisUtterance !== 'undefined') {
          try {
            const voice = findMatchingVoice(
              window.speechSynthesis.getVoices?.() ?? [],
              language === 'hi' ? 'hi-IN' : 'en-IN'
            );
            if (voice) {
              const utter = new SpeechSynthesisUtterance(q.text);
              utter.voice = voice;
              utter.lang = voice.lang;
              window.speechSynthesis.speak(utter);
            }
          } catch {
            // Ignore in headless/non-TTS environments
          }
        }
        dispatch({
          type: 'SUBMIT_COLLECT_UTTERANCE',
          text: utterances.collectUtterance,
          via: 'typed',
        });
        break;
      }
      case 'CLARIFY': {
        if (state.clarifyField === 'ratePeriod' && utterances.periodClarifyUtterance) {
          setSimulatedLog(`[Simulated clarification] "${utterances.periodClarifyUtterance}"`);
          dispatch({
            type: 'SUBMIT_CLARIFY_TEXT',
            text: utterances.periodClarifyUtterance,
            via: 'typed',
          });
        }
        break;
      }
      case 'DISBURSEMENT': {
        setSimulatedLog(`[Simulated disbursement] ${config.disbursementStatus}`);
        dispatch({
          type: 'SUBMIT_DISBURSEMENT',
          status: config.disbursementStatus,
        });
        break;
      }
      case 'REVIEW': {
        if (state.overflowError) {
          setIsPaused(true);
          setSimulatedLog('[Simulated] Overflow detected — paused for user edit');
          return;
        }
        if (state.reviewSnapshot) {
          const snap = state.reviewSnapshot;
          const summary = buildSpokenAgreementSummary({
            lang: language,
            lenderName: snap.parties.lender.name,
            borrowerName: snap.parties.borrower.name,
            principalPaise: snap.terms.principalPaise,
            totalPaise: snap.computed.totalPaise,
            rateBps: snap.terms.rateBps,
            ratePeriod: snap.terms.ratePeriod,
            method: snap.terms.method,
            durationMonths: snap.terms.durationMonths,
            disbursementStatus: snap.disbursement.status,
          });
          setSimulatedLog(`[Simulated summary] "${summary}"`);
        } else {
          setSimulatedLog('[Simulated] Proceeding from Review to Borrower Handoff');
        }
        dispatch({ type: 'PROCEED_TO_BORROWER_HANDOFF', revision: rev });
        break;
      }
      case 'HANDOFF_BORROWER': {
        setSimulatedLog(`[Simulated] ${state.parties.borrowerName} taps handoff`);
        dispatch({ type: 'CONFIRM_BORROWER_HANDOFF', revision: rev });
        break;
      }
      case 'COMPREHENSION': {
        const totalPaise = state.reviewSnapshot?.computed.totalPaise ?? 0;
        setSimulatedLog(`[Simulated] Borrower answers ${formatINR(totalPaise)}`);
        dispatch({ type: 'SUBMIT_COMPREHENSION', answerPaise: totalPaise, revision: rev });
        break;
      }
      case 'CONFIRM_BORROWER': {
        setSimulatedLog(`[Simulated] ${state.parties.borrowerName} confirms agreement`);
        dispatch({
          type: 'SUBMIT_BORROWER_CONFIRMATION',
          decision: 'tap_agree',
          at: now,
          via: 'tap',
          revision: rev,
        });
        break;
      }
      case 'HANDOFF_LENDER': {
        setSimulatedLog(`[Simulated] ${state.parties.lenderName} taps handoff`);
        dispatch({ type: 'CONFIRM_LENDER_HANDOFF', revision: rev });
        break;
      }
      case 'CONFIRM_LENDER': {
        if (!state.confirmations.lender) {
          setSimulatedLog(`[Simulated] ${state.parties.lenderName} confirms agreement`);
          dispatch({
            type: 'SUBMIT_LENDER_CONFIRMATION',
            decision: 'tap_agree',
            at: now,
            via: 'tap',
            revision: rev,
          });
        } else {
          setSimulatedLog('[Simulated] Sealing and signing demo package...');
          if (!agreementIdRef.current) {
            agreementIdRef.current = generateAgreementId();
          }
          dispatch({
            type: 'BEGIN_SEALING',
            revision: rev,
            agreementId: agreementIdRef.current,
          });
        }
        break;
      }
      case 'SEALING': {
        if (!agreementIdRef.current) {
          agreementIdRef.current = generateAgreementId();
        }
        const res = sealReviewedAgreement(state, agreementIdRef.current, now);
        if (res.ok) {
          dispatch({ type: 'SEALING_SUCCEEDED', pkg: res.pkg, revision: rev });
          setSimulatedLog('[Simulated] Sealed demo package ready');
        } else {
          dispatch({ type: 'SEALING_FAILED', error: res.error, revision: rev });
          setIsPaused(true);
        }
        break;
      }
      default:
        break;
    }
  };

  useEffect(() => {
    clearTimer();
    if (phase !== 'running' || isPaused) return;
    if (
      state.step === 'SEALED' ||
      state.step === 'REJECTED' ||
      state.step === 'CANCELLED' ||
      state.step === 'HOME'
    ) {
      return;
    }

    timerRef.current = setTimeout(() => {
      advanceOneStep();
    }, 350);

    return clearTimer;
  }, [phase, isPaused, state.step, state.consent, state.confirmations, state.clarifyField]);

  const handleRestart = () => {
    clearTimer();
    dispatch({ type: 'RESET_TO_HOME' });
    setPhase('setup');
    setIsPaused(false);
    setSimulatedLog('');
  };

  const handleExit = () => {
    clearTimer();
    dispatch({ type: 'RESET_TO_HOME' });
    onExitToHome();
  };

  if (phase === 'setup') {
    return (
      <main className="vachan-flow-container">
        <div className="vachan-notice-banner" role="status">
          <strong>{isHi ? 'अनुकरणीय बातचीत (Simulated conversation)' : 'Simulated conversation'}</strong>{' '}
          — {isHi
            ? 'यह वास्तविक इंजन द्वारा संचालित डेमो है। माइक्रोफ़ोन या खाते की आवश्यकता नहीं है।'
            : 'Driven by the real parser, finance, and cryptographic signing engines. No microphone or account needed.'}
        </div>

        <section className="vachan-step-card" aria-labelledby="demo-setup-heading">
          <div className="vachan-step-eyebrow">
            {isHi ? 'डेमो सेटअप' : 'Demo setup'}
          </div>
          <h2 id="demo-setup-heading" className="vachan-step-title">
            {isHi ? 'वचन का अनुभव करें (मान बदलें या शुरू करें)' : 'Experience Vachan (customize sample terms)'}
          </h2>

          <form onSubmit={validateAndStart} className="vachan-form">
            <div className="vachan-field">
              <label htmlFor="demo-lender" className="vachan-label">
                {isHi ? 'उधार देने वाला (Lender)' : 'Lender name'}
              </label>
              <input
                id="demo-lender"
                type="text"
                className="vachan-input"
                value={config.lenderName}
                onChange={(e) => setConfig({ ...config, lenderName: e.target.value })}
              />
            </div>

            <div className="vachan-field">
              <label htmlFor="demo-borrower" className="vachan-label">
                {isHi ? 'उधार लेने वाला (Borrower)' : 'Borrower name'}
              </label>
              <input
                id="demo-borrower"
                type="text"
                className="vachan-input"
                value={config.borrowerName}
                onChange={(e) => setConfig({ ...config, borrowerName: e.target.value })}
              />
            </div>

            <div className="vachan-field">
              <label htmlFor="demo-principal" className="vachan-label">
                {isHi ? 'मूल रकम (₹)' : 'Principal (₹)'}
              </label>
              <input
                id="demo-principal"
                type="text"
                inputMode="decimal"
                className="vachan-input"
                value={config.principalRupees}
                onChange={(e) => setConfig({ ...config, principalRupees: e.target.value })}
              />
            </div>

            <div className="vachan-field">
              <label htmlFor="demo-rate" className="vachan-label">
                {isHi ? 'ब्याज दर (%)' : 'Interest rate (%)'}
              </label>
              <input
                id="demo-rate"
                type="text"
                inputMode="decimal"
                className="vachan-input"
                value={config.ratePercent}
                onChange={(e) => setConfig({ ...config, ratePercent: e.target.value })}
              />
            </div>

            <div className="vachan-field">
              <label htmlFor="demo-period" className="vachan-label">
                {isHi ? 'ब्याज अवधि' : 'Interest period'}
              </label>
              <select
                id="demo-period"
                className="vachan-input"
                value={config.ratePeriod}
                onChange={(e) => setConfig({ ...config, ratePeriod: e.target.value as 'month' | 'year' })}
              >
                <option value="month">{isHi ? 'प्रति माह (Monthly)' : 'Monthly'}</option>
                <option value="year">{isHi ? 'प्रति वर्ष (Yearly)' : 'Yearly'}</option>
              </select>
            </div>

            <div className="vachan-field">
              <label htmlFor="demo-method" className="vachan-label">
                {isHi ? 'ब्याज का तरीका' : 'Interest method'}
              </label>
              <select
                id="demo-method"
                className="vachan-input"
                value={config.method}
                onChange={(e) =>
                  setConfig({ ...config, method: e.target.value as 'simple' | 'compound_monthly' })
                }
              >
                <option value="simple">{isHi ? 'साधारण ब्याज (Simple)' : 'Simple interest'}</option>
                <option value="compound_monthly">{isHi ? 'चक्रवृद्धि मासिक (Compound)' : 'Compounded monthly'}</option>
              </select>
            </div>

            <div className="vachan-field">
              <label htmlFor="demo-duration" className="vachan-label">
                {isHi ? 'अवधि (महीनों में)' : 'Duration (months)'}
              </label>
              <input
                id="demo-duration"
                type="text"
                inputMode="numeric"
                className="vachan-input"
                value={config.durationMonths}
                onChange={(e) => setConfig({ ...config, durationMonths: e.target.value })}
              />
            </div>

            {setupError && (
              <p className="vachan-field-error" role="alert">{setupError}</p>
            )}

            <div className="vachan-step-actions">
              <button type="submit" className="vachan-primary-btn">
                {isHi ? 'सिम्युलेटेड डेमो शुरू करें →' : 'Start simulated demo →'}
              </button>
              <button type="button" className="vachan-link-btn" onClick={handleExit}>
                {isHi ? '← मुख्य पृष्ठ पर लौटें' : '← Back to Home'}
              </button>
            </div>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="vachan-flow-container">
      <div className="vachan-notice-banner" role="status" aria-live="polite">
        <div>
          <strong>{isHi ? 'अनुकरणीय बातचीत (Simulated conversation)' : 'Simulated conversation'}</strong>
          {simulatedLog && <div className="vachan-subtext">{simulatedLog}</div>}
        </div>
        <div className="vachan-secondary-row">
          {state.step !== 'SEALED' && (
            <>
              <button
                type="button"
                className="vachan-change-btn"
                onClick={() => setIsPaused((p) => !p)}
              >
                {isPaused ? (isHi ? 'जारी रखें' : 'Continue') : isHi ? 'रोकें' : 'Pause'}
              </button>
              {isPaused && (
                <button
                  type="button"
                  className="vachan-change-btn"
                  onClick={advanceOneStep}
                >
                  {isHi ? 'अगला कदम →' : 'Next step →'}
                </button>
              )}
            </>
          )}
          <button type="button" className="vachan-change-btn" onClick={handleRestart}>
            {isHi ? 'पुनः शुरू करें' : 'Restart'}
          </button>
          <button type="button" className="vachan-link-btn" onClick={handleExit}>
            {isHi ? 'मुख्य पृष्ठ' : 'Exit to Home'}
          </button>
        </div>
      </div>

      {state.lastError && (
        <div className="vachan-error-banner" role="alert">
          {state.lastError}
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
          onSealNow={advanceOneStep}
        />
      )}
      {state.step === 'SEALED' && state.sealedPackage && (
        <SealedView
          pkg={state.sealedPackage}
          language={language}
          onVerifyPackage={onVerifyPackage}
          onReturnHome={handleExit}
        />
      )}
    </main>
  );
};
