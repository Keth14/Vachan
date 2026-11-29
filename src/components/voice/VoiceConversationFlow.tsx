import React, { useEffect, useRef, useState } from 'react';
import {
  VoiceController,
  type ReadingSpeed,
  type VoiceContextBinding,
  type VoiceOrbState,
} from '../../engines/voice/voiceController';
import type { VoiceUnavailableReason } from '../../engines/voice/capabilities';
import {
  createEmptyUnderstanding,
  processConversationSegment,
  resolveUnderstandingConflict,
  getNextClarificationQuestion,
  buildSpokenAgreementSummary,
  type ConversationUnderstanding,
} from '../../engines/conversation/understanding';
import {
  conversationReducer,
  createInitialState,
} from '../../engines/conversation/reducer';
import { sealReviewedAgreement } from '../../engines/conversation/sealing';
import { calculateFinance } from '../../engines/finance/finance';
import { formatINR, exactRupeesToPaise } from '../../engines/conversation/formatting';
import { parseNumber, interpretConsent } from '../../engines/language';
import { generateAgreementId } from '../../engines/trust/id';
import type { ExportPackage } from '../../engines/trust/schema';
import { VoiceOrb } from './VoiceOrb';
import { SealedView } from '../agreement/SealedView';

export type VoiceStage =
  | 'START'
  | 'LISTEN'
  | 'CLARIFY'
  | 'REVIEW'
  | 'HANDOFF_BORROWER'
  | 'COMPREHENSION'
  | 'CONFIRM_BORROWER'
  | 'HANDOFF_LENDER'
  | 'CONFIRM_LENDER'
  | 'SEALED'
  | 'REJECTED';

interface Props {
  language: 'hi' | 'en';
  onExitToHome: () => void;
  onSwitchToTyped: () => void;
  onVerifyPackage: (pkg: ExportPackage) => void;
}

export const VoiceConversationFlow: React.FC<Props> = ({
  language,
  onExitToHome,
  onSwitchToTyped,
  onVerifyPackage,
}) => {
  const isHi = language === 'hi';
  const langTag: 'hi-IN' | 'en-IN' = isHi ? 'hi-IN' : 'en-IN';

  const [stage, setStage] = useState<VoiceStage>('START');
  const [borrowerConsent, setBorrowerConsent] = useState(false);
  const [lenderConsent, setLenderConsent] = useState(false);
  const [understanding, setUnderstanding] = useState<ConversationUnderstanding>(() =>
    createEmptyUnderstanding()
  );
  const [isPaused, setIsPaused] = useState(false);
  const [orbState, setOrbState] = useState<VoiceOrbState>('idle');
  const [interimText, setInterimText] = useState('');
  const [spokenNotice, setSpokenNotice] = useState('');
  const [unavailableReason, setUnavailableReason] = useState<VoiceUnavailableReason | null>(null);
  const [readingSpeed, setReadingSpeed] = useState<ReadingSpeed>('normal');
  const [fallbackInput, setFallbackInput] = useState('');
  const [comprehensionAttempts, setComprehensionAttempts] = useState(0);
  const [comprehensionResult, setComprehensionResult] = useState<
    'correct' | 'incorrect_after_explanation' | 'skipped'
  >('skipped');
  const [borrowerConfAt, setBorrowerConfAt] = useState<string | null>(null);
  const [borrowerConfVia, setBorrowerConfVia] = useState<'voice' | 'tap'>('voice');
  const [sealedPkg, setSealedPkg] = useState<ExportPackage | null>(null);
  const [rejectionSource, setRejectionSource] = useState<'borrower' | 'lender'>('borrower');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const sessionIdRef = useRef(`voice-${Date.now()}`);
  const agreementIdRef = useRef<string | null>(null);
  const voiceCtrlRef = useRef<VoiceController | null>(null);

  const stageRef = useRef(stage);
  stageRef.current = stage;
  const understandingRef = useRef(understanding);
  understandingRef.current = understanding;
  const isPausedRef = useRef(isPaused);
  isPausedRef.current = isPaused;
  const langTagRef = useRef(langTag);
  langTagRef.current = langTag;
  const isHiRef = useRef(isHi);
  isHiRef.current = isHi;
  const speedRef = useRef(readingSpeed);
  speedRef.current = readingSpeed;
  const compResultRef = useRef(comprehensionResult);
  compResultRef.current = comprehensionResult;
  const compAttemptsRef = useRef(comprehensionAttempts);
  compAttemptsRef.current = comprehensionAttempts;
  const borrowerConfAtRef = useRef(borrowerConfAt);
  borrowerConfAtRef.current = borrowerConfAt;
  const borrowerConfViaRef = useRef(borrowerConfVia);
  borrowerConfViaRef.current = borrowerConfVia;

  const makeContext = (s: VoiceStage): VoiceContextBinding => ({
    sessionId: sessionIdRef.current,
    step: s === 'START' ? 'CONSENT' : s === 'LISTEN' ? 'COLLECT' : (s as any),
    reviewRevision: 0,
    role:
      s === 'COMPREHENSION' || s === 'CONFIRM_BORROWER'
        ? 'borrower'
        : s === 'CONFIRM_LENDER'
          ? 'lender'
          : undefined,
    language: langTagRef.current,
  });

  const speakPromptAndListen = (
    promptText: string,
    targetStage: VoiceStage,
    listenAfter: boolean,
    continuous = false
  ) => {
    stageRef.current = targetStage;
    setSpokenNotice(promptText);
    const ctrl = voiceCtrlRef.current;
    if (!ctrl) return;
    ctrl.speak(promptText, langTagRef.current, speedRef.current, () => {
      if (!listenAfter || isPausedRef.current || stageRef.current !== targetStage) return;
      if (!ctrl.getCapabilities().canUseRecognition) return;
      ctrl.startListening(makeContext(targetStage), {
        continuous,
        onEndedUnexpectedly: () => {
          if (stageRef.current === 'LISTEN' && !isPausedRef.current) {
            setSpokenNotice(
              isHiRef.current
                ? 'माइक्रोफ़ोन रुक गया है। जारी रखने के लिए "फिर सुनें" दबाएँ या "बात पूरी हुई" चुनें।'
                : 'Microphone paused. Tap Resume to keep listening, or Done talking to review.'
            );
          }
        },
      });
    });
  };

  // Initialize VoiceController once
  useEffect(() => {
    const ctrl = new VoiceController({
      callbacks: {
        onStateChange: (next, err) => {
          setOrbState(next);
          if (err) setErrorMsg(err);
        },
        onInterimTranscript: (t) => setInterimText(t),
        onFinalTranscript: (text, ctx) => {
          if (ctx.sessionId !== sessionIdRef.current || ctx.language !== langTagRef.current) {
            return;
          }
          handleSpokenSegment(text);
        },
        onFallbackToTyped: (reason) => {
          setUnavailableReason(reason);
        },
        onMissingVoiceOnce: () => {
          // Spoken content is always shown as text in spokenNotice
        },
      },
    });
    voiceCtrlRef.current = ctrl;
    setOrbState(ctrl.getState());
    if (!ctrl.getCapabilities().canUseRecognition) {
      setUnavailableReason(ctrl.getCapabilities().unavailableReason ?? 'unsupported_browser');
    }

    const disclosure = isHi
      ? 'वचन आपकी बातचीत सुनकर लिखित रिकॉर्ड बनाता है। ब्राउज़र की स्पीच सेवा इंटरनेट का उपयोग कर सकती है। शुरू करने के लिए दोनों पक्षों की सहमति ज़रूरी है।'
      : 'Vachan listens to your conversation to build a written record. Your browser speech service may process audio online. Both participants must agree to start.';
    setSpokenNotice(disclosure);
    ctrl.speak(disclosure, langTag, readingSpeed);

    return () => {
      ctrl.dispose();
      voiceCtrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const computedSummary = (() => {
    const u = understanding;
    if (
      u.terms.principalPaise === undefined ||
      u.terms.rateBps === undefined ||
      u.terms.ratePeriod === undefined ||
      u.terms.method === undefined ||
      u.terms.durationMonths === undefined ||
      !u.parties.lenderName ||
      !u.parties.borrowerName ||
      !u.disbursementStatus
    ) {
      return null;
    }
    try {
      const fin = calculateFinance({
        principalPaise: u.terms.principalPaise,
        rateBps: u.terms.rateBps,
        ratePeriod: u.terms.ratePeriod,
        method: u.terms.method,
        durationMonths: u.terms.durationMonths,
      });
      return {
        fin,
        lenderName: u.parties.lenderName,
        borrowerName: u.parties.borrowerName,
        principalPaise: u.terms.principalPaise,
        rateBps: u.terms.rateBps,
        ratePeriod: u.terms.ratePeriod,
        method: u.terms.method,
        durationMonths: u.terms.durationMonths,
        disbursementStatus: u.disbursementStatus,
      };
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to compute loan summary.');
      return null;
    }
  })();

  const advanceAfterUnderstanding = (nextU: ConversationUnderstanding) => {
    const q = getNextClarificationQuestion(nextU, isHiRef.current ? 'hi' : 'en');
    if (q) {
      setStage('CLARIFY');
      const spoken = nextU.lastError ? `${nextU.lastError} ${q.text}` : q.text;
      speakPromptAndListen(spoken, 'CLARIFY', true, false);
    } else {
      setStage('REVIEW');
      const fin = calculateFinance({
        principalPaise: nextU.terms.principalPaise!,
        rateBps: nextU.terms.rateBps!,
        ratePeriod: nextU.terms.ratePeriod!,
        method: nextU.terms.method!,
        durationMonths: nextU.terms.durationMonths!,
      });
      const summary = buildSpokenAgreementSummary({
        lang: isHiRef.current ? 'hi' : 'en',
        lenderName: nextU.parties.lenderName!,
        borrowerName: nextU.parties.borrowerName!,
        principalPaise: nextU.terms.principalPaise!,
        totalPaise: fin.totalPaise,
        rateBps: nextU.terms.rateBps!,
        ratePeriod: nextU.terms.ratePeriod!,
        method: nextU.terms.method!,
        durationMonths: nextU.terms.durationMonths!,
        disbursementStatus: nextU.disbursementStatus!,
      });
      speakPromptAndListen(summary, 'REVIEW', true, false);
    }
  };

  const handleSeal = (
    lenderVia: 'voice' | 'tap',
    borVia: 'voice' | 'tap',
    borAt: string,
    compRes: 'correct' | 'incorrect_after_explanation' | 'skipped',
    compAttempts: number
  ) => {
    const u = understandingRef.current;
    if (
      !u.parties.lenderName ||
      !u.parties.borrowerName ||
      u.terms.principalPaise === undefined ||
      u.terms.rateBps === undefined ||
      u.terms.ratePeriod === undefined ||
      u.terms.method === undefined ||
      u.terms.durationMonths === undefined ||
      !u.disbursementStatus
    ) {
      return;
    }
    const lenAt = new Date().toISOString();
    let st = createInitialState(langTagRef.current, 'live');
    st = conversationReducer(st, {
      type: 'START_RECOVERY_CONSENT',
      parties: { lenderName: u.parties.lenderName, borrowerName: u.parties.borrowerName },
      acceptedTerms: u.terms,
      disbursementStatus: u.disbursementStatus,
      language: langTagRef.current,
      inputMode: borVia === 'voice' || lenderVia === 'voice' ? 'voice' : 'typed',
    });
    st = conversationReducer(st, { type: 'CONSENT_BORROWER' });
    st = conversationReducer(st, { type: 'CONSENT_LENDER' });
    st = conversationReducer(st, {
      type: 'PROCEED_FROM_CONSENT',
      inputMode: 'voice',
    });
    const rev = st.reviewRevision;
    st = conversationReducer(st, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: rev });
    st = conversationReducer(st, { type: 'CONFIRM_BORROWER_HANDOFF', revision: rev });

    if (compRes === 'skipped') {
      st = conversationReducer(st, { type: 'SKIP_COMPREHENSION', revision: rev });
    } else if (compRes === 'correct') {
      st = conversationReducer(st, {
        type: 'SUBMIT_COMPREHENSION',
        answerPaise: st.reviewSnapshot!.computed.totalPaise,
        revision: rev,
      });
    } else {
      for (let i = 0; i < Math.max(3, compAttempts); i++) {
        st = conversationReducer(st, {
          type: 'SUBMIT_COMPREHENSION',
          answerPaise: 0,
          revision: rev,
        });
      }
    }

    st = conversationReducer(st, {
      type: 'SUBMIT_BORROWER_CONFIRMATION',
      decision: 'tap_agree',
      at: borAt,
      via: borVia,
      revision: rev,
    });
    st = conversationReducer(st, { type: 'CONFIRM_LENDER_HANDOFF', revision: rev });
    st = conversationReducer(st, {
      type: 'SUBMIT_LENDER_CONFIRMATION',
      decision: 'tap_agree',
      at: lenAt,
      via: lenderVia,
      revision: rev,
    });

    if (!agreementIdRef.current) {
      agreementIdRef.current = generateAgreementId();
    }
    st = conversationReducer(st, {
      type: 'BEGIN_SEALING',
      revision: rev,
      agreementId: agreementIdRef.current,
    });
    const sealed = sealReviewedAgreement(st, agreementIdRef.current, lenAt);
    if (sealed.ok) {
      voiceCtrlRef.current?.invalidateContext();
      setSealedPkg(sealed.pkg);
      setStage('SEALED');
      const doneMsg = isHiRef.current
        ? 'आपका वचन रिकॉर्ड सुरक्षित और हस्ताक्षरित हो गया है।'
        : 'Your agreement record is saved and sealed.';
      setSpokenNotice(doneMsg);
      voiceCtrlRef.current?.speak(doneMsg, langTagRef.current, speedRef.current);
    } else {
      setErrorMsg(sealed.error);
    }
  };

  const handleSpokenSegment = (text: string) => {
    setErrorMsg(null);
    const curStage = stageRef.current;

    if (curStage === 'LISTEN') {
      const nextU = processConversationSegment(understandingRef.current, text);
      setUnderstanding(nextU);
      if (nextU.lastError) {
        setErrorMsg(nextU.lastError);
      }
      return;
    }

    if (curStage === 'CLARIFY') {
      const q = getNextClarificationQuestion(
        understandingRef.current,
        isHiRef.current ? 'hi' : 'en'
      );
      const nextU = processConversationSegment(understandingRef.current, text, q?.target);
      setUnderstanding(nextU);
      advanceAfterUnderstanding(nextU);
      return;
    }

    if (curStage === 'REVIEW') {
      const consent = interpretConsent(text);
      if (consent.intent === 'yes') {
        setStage('HANDOFF_BORROWER');
        const msg = isHiRef.current
          ? `अब फ़ोन ${understandingRef.current.parties.borrowerName} को दें।`
          : `Please pass the phone to ${understandingRef.current.parties.borrowerName}.`;
        speakPromptAndListen(msg, 'HANDOFF_BORROWER', false);
        return;
      }
      // Treat as spoken correction
      const nextU = processConversationSegment(understandingRef.current, text);
      setUnderstanding(nextU);
      advanceAfterUnderstanding(nextU);
      return;
    }

    if (curStage === 'COMPREHENSION') {
      const lower = text.trim().toLowerCase();
      if (lower === 'skip' || lower === 'chhodo' || lower === 'छोड़ो') {
        setComprehensionResult('skipped');
        setStage('CONFIRM_BORROWER');
        const msg = isHiRef.current
          ? `${understandingRef.current.parties.borrowerName}, क्या आप इन शर्तों से सहमत हैं? हाँ या नहीं बोलें।`
          : `${understandingRef.current.parties.borrowerName}, do you agree to these terms? Please say yes or no.`;
        speakPromptAndListen(msg, 'CONFIRM_BORROWER', true, false);
        return;
      }
      let paise = exactRupeesToPaise(text);
      if (paise === null) {
        const parsed = parseNumber(text);
        if (parsed.status === 'valid' && parsed.paise !== undefined) {
          paise = parsed.paise;
        }
      }
      if (paise === null) {
        const retryMsg = isHiRef.current
          ? 'रकम समझ नहीं आई। कृपया कुल रुपये बोलें या जाँच छोड़ें।'
          : 'I could not hear that amount clearly. Please say the total amount in rupees.';
        speakPromptAndListen(retryMsg, 'COMPREHENSION', true, false);
        return;
      }
      const uNow = understandingRef.current;
      const finNow = calculateFinance({
        principalPaise: uNow.terms.principalPaise!,
        rateBps: uNow.terms.rateBps!,
        ratePeriod: uNow.terms.ratePeriod!,
        method: uNow.terms.method!,
        durationMonths: uNow.terms.durationMonths!,
      });
      const total = finNow.totalPaise;
      if (Math.abs(paise - total) <= 100) {
        setComprehensionResult('correct');
        setStage('CONFIRM_BORROWER');
        const msg = isHiRef.current
          ? `सही उत्तर। ${understandingRef.current.parties.borrowerName}, क्या आप इन शर्तों से सहमत हैं? हाँ या नहीं बोलें।`
          : `That is right. ${understandingRef.current.parties.borrowerName}, do you agree to these terms? Please say yes or no.`;
        speakPromptAndListen(msg, 'CONFIRM_BORROWER', true, false);
      } else {
        const nextAttempts = comprehensionAttempts + 1;
        setComprehensionAttempts(nextAttempts);
        if (nextAttempts >= 2) {
          setComprehensionResult('incorrect_after_explanation');
          setStage('CONFIRM_BORROWER');
          const msg = isHiRef.current
            ? `कुल वापसी ${formatINR(total)} है। ${understandingRef.current.parties.borrowerName}, क्या आप इन शर्तों से सहमत हैं?`
            : `The total to return is ${formatINR(total)}. ${understandingRef.current.parties.borrowerName}, do you agree to these terms?`;
          speakPromptAndListen(msg, 'CONFIRM_BORROWER', true, false);
        } else {
          const explainMsg = isHiRef.current
            ? `कुल लौटाई जाने वाली रकम ${formatINR(total)} है। कृपया फिर से बताएं, कुल कितना लौटाना होगा?`
            : `The total amount to return is ${formatINR(total)}. Please say how much will be returned in total.`;
          speakPromptAndListen(explainMsg, 'COMPREHENSION', true, false);
        }
      }
      return;
    }

    if (curStage === 'CONFIRM_BORROWER') {
      const consent = interpretConsent(text);
      if (consent.intent === 'yes') {
        const at = new Date().toISOString();
        setBorrowerConfAt(at);
        setBorrowerConfVia('voice');
        setStage('HANDOFF_LENDER');
        const msg = isHiRef.current
          ? `अब फ़ोन ${understandingRef.current.parties.lenderName} को दें।`
          : `Please pass the phone to ${understandingRef.current.parties.lenderName}.`;
        speakPromptAndListen(msg, 'HANDOFF_LENDER', false);
      } else if (consent.intent === 'no') {
        setRejectionSource('borrower');
        setStage('REJECTED');
        voiceCtrlRef.current?.invalidateContext();
      } else {
        const clarify = isHiRef.current
          ? 'स्पष्ट नहीं हुआ। कृपया केवल "हाँ" या "नहीं" बोलें।'
          : 'That was unclear. Please say clearly "yes" to agree or "no" to decline.';
        speakPromptAndListen(clarify, 'CONFIRM_BORROWER', true, false);
      }
      return;
    }

    if (curStage === 'CONFIRM_LENDER') {
      const consent = interpretConsent(text);
      if (consent.intent === 'yes') {
        handleSeal(
          'voice',
          borrowerConfViaRef.current,
          borrowerConfAtRef.current ?? new Date().toISOString(),
          compResultRef.current,
          compAttemptsRef.current
        );
      } else if (consent.intent === 'no') {
        setRejectionSource('lender');
        setStage('REJECTED');
        voiceCtrlRef.current?.invalidateContext();
      } else {
        const clarify = isHiRef.current
          ? 'स्पष्ट नहीं हुआ। कृपया केवल "हाँ" या "नहीं" बोलें।'
          : 'That was unclear. Please say clearly "yes" to agree or "no" to decline.';
        speakPromptAndListen(clarify, 'CONFIRM_LENDER', true, false);
      }
    }
  };

  const handleStartListeningSession = () => {
    setIsPaused(false);
    setStage('LISTEN');
    const prompt = isHi
      ? 'अब स्वाभाविक रूप से बात करें। बताएं कि कौन किसको कितने पैसे, किस ब्याज और कितने महीनों के लिए दे रहा है।'
      : 'Go ahead and talk naturally about who is lending, how much, the interest, and when it will be returned.';
    speakPromptAndListen(prompt, 'LISTEN', true, true);
  };

  const handlePauseResume = () => {
    if (isPaused) {
      setIsPaused(false);
      voiceCtrlRef.current?.startListening(makeContext(stage), {
        continuous: stage === 'LISTEN',
      });
    } else {
      setIsPaused(true);
      voiceCtrlRef.current?.invalidateContext();
    }
  };

  const handleFinishDiscussion = () => {
    voiceCtrlRef.current?.invalidateContext();
    advanceAfterUnderstanding(understanding);
  };

  const handleBorrowerHandoffTap = () => {
    setStage('COMPREHENSION');
    const months = understanding.terms.durationMonths ?? 1;
    const msg = isHi
      ? `${understanding.parties.borrowerName}, अगर आप ${months} महीने बाद लौटाते हैं, तो कुल कितना पैसा लौटाना होगा?`
      : `${understanding.parties.borrowerName}, if you repay after ${months} months, how much in total will you return?`;
    speakPromptAndListen(msg, 'COMPREHENSION', true, false);
  };

  const handleLenderHandoffTap = () => {
    setStage('CONFIRM_LENDER');
    const msg = isHi
      ? `${understanding.parties.lenderName}, क्या आप इन सभी शर्तों से सहमत हैं? हाँ या नहीं बोलें।`
      : `${understanding.parties.lenderName}, do you agree to all these finalized terms? Please say yes or no.`;
    speakPromptAndListen(msg, 'CONFIRM_LENDER', true, false);
  };

  const handleFallbackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fallbackInput.trim()) return;
    const txt = fallbackInput.trim();
    setFallbackInput('');
    handleSpokenSegment(txt);
  };

  const reasonText = (reason: VoiceUnavailableReason): string => {
    if (reason === 'insecure_origin') {
      return isHi
        ? 'माइक्रोफ़ोन के लिए HTTPS या localhost आवश्यक है। आप माइक्रोफ़ोन के बिना लिखकर आगे बढ़ सकते हैं।'
        : 'Browser microphone access requires HTTPS or localhost. You can switch to the typed agreement flow.';
    }
    if (reason === 'permission_denied') {
      return isHi
        ? 'माइक्रोफ़ोन की अनुमति अस्वीकार की गई थी। ब्राउज़र सेटिंग से अनुमति दें या लिखकर आगे बढ़ें।'
        : 'Microphone permission was denied. Please allow microphone access and retry, or switch to typing.';
    }
    return isHi
      ? 'इस ब्राउज़र में स्पीच पहचान उपलब्ध नहीं है। कृपया Chrome का उपयोग करें या लिखकर आगे बढ़ें।'
      : 'Speech recognition is not available in this browser. Please use Chrome or switch to typing.';
  };

  return (
    <main className="vachan-flow-container">
      {stage !== 'SEALED' && (
        <div className="vachan-voice-bar" aria-label="Voice controls">
          <VoiceOrb
            orbState={orbState}
            language={language}
            onTap={() => {
              if (stage === 'LISTEN') {
                handlePauseResume();
              } else {
                voiceCtrlRef.current?.handleOrbTap(makeContext(stage));
              }
            }}
          />
          <div className="vachan-speech-tools">
            <button
              type="button"
              className="vachan-change-btn"
              onClick={() => voiceCtrlRef.current?.speak(spokenNotice, langTag, readingSpeed)}
            >
              🔊 {isHi ? 'फिर सुनें' : 'Repeat'}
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
          {spokenNotice && (
            <p className="vachan-spoken-text" aria-live="polite">
              {spokenNotice}
            </p>
          )}
          {interimText && (
            <p className="vachan-transcript-interim" aria-live="polite">
              {interimText}
            </p>
          )}
        </div>
      )}

      {unavailableReason && stage === 'START' && (
        <div className="vachan-notice-banner" role="alert">
          <p>{reasonText(unavailableReason)}</p>
          <div className="vachan-secondary-row">
            <button
              type="button"
              className="vachan-secondary-btn"
              onClick={() => {
                setUnavailableReason(null);
                voiceCtrlRef.current?.handleOrbTap(makeContext('START'));
              }}
            >
              {isHi ? 'माइक्रोफ़ोन पुनः आज़माएँ' : 'Retry microphone'}
            </button>
            <button type="button" className="vachan-primary-btn" onClick={onSwitchToTyped}>
              {isHi ? 'लिखकर बनाएँ →' : 'Switch to typed agreement →'}
            </button>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="vachan-error-banner" role="alert">
          {errorMsg}
        </div>
      )}

      {stage === 'START' && (
        <section className="vachan-step-card">
          <div className="vachan-step-eyebrow">{isHi ? 'चरण 1 · सहमति' : 'START · CONSENT'}</div>
          <h2 className="vachan-step-title">
            {isHi ? 'बातचीत शुरू करने की सहमति' : 'Agree to start listening'}
          </h2>
          <div className="vachan-consent-checks">
            <button
              type="button"
              className={`vachan-check-btn ${borrowerConsent ? 'checked' : ''}`}
              aria-pressed={borrowerConsent}
              onClick={() => setBorrowerConsent((v) => !v)}
            >
              <span>{borrowerConsent ? '✓' : '○'}</span>
              <span>{isHi ? 'उधार लेने वाला सहमत है' : 'Borrower agrees'}</span>
            </button>
            <button
              type="button"
              className={`vachan-check-btn ${lenderConsent ? 'checked' : ''}`}
              aria-pressed={lenderConsent}
              onClick={() => setLenderConsent((v) => !v)}
            >
              <span>{lenderConsent ? '✓' : '○'}</span>
              <span>{isHi ? 'उधार देने वाला सहमत है' : 'Lender agrees'}</span>
            </button>
          </div>
          <div className="vachan-step-actions">
            <button
              type="button"
              className="vachan-primary-btn"
              disabled={!borrowerConsent || !lenderConsent || Boolean(unavailableReason)}
              onClick={handleStartListeningSession}
            >
              {isHi ? 'सुनना शुरू करें →' : 'Start listening →'}
            </button>
            <button type="button" className="vachan-link-btn" onClick={onExitToHome}>
              {isHi ? '← वापस जाएँ' : '← Back to Home'}
            </button>
          </div>
        </section>
      )}

      {stage === 'LISTEN' && (
        <section className="vachan-step-card">
          <div className="vachan-step-eyebrow">{isHi ? 'सुन रहा है' : 'LISTEN'}</div>
          <h2 className="vachan-step-title">
            {isHi ? 'अपनी शर्तों पर बात करें' : 'Discuss your loan terms'}
          </h2>
          {understanding.segments.length > 0 && (
            <div className="vachan-info-box">
              {understanding.segments.map((seg, i) => (
                <p key={i}>“{seg}”</p>
              ))}
            </div>
          )}
          <div className="vachan-step-actions">
            <button type="button" className="vachan-primary-btn" onClick={handleFinishDiscussion}>
              {isHi ? 'बात पूरी हुई →' : 'Done talking →'}
            </button>
            <button type="button" className="vachan-secondary-btn" onClick={handlePauseResume}>
              {isPaused ? (isHi ? 'फिर सुनें' : 'Resume') : isHi ? 'रोकें (Pause)' : 'Pause'}
            </button>
          </div>
        </section>
      )}

      {stage === 'CLARIFY' && (
        <section className="vachan-step-card">
          <div className="vachan-step-eyebrow">{isHi ? 'स्पष्टीकरण' : 'CLARIFY'}</div>
          <h2 className="vachan-step-title">
            {getNextClarificationQuestion(understanding, language)?.text}
          </h2>
          {understanding.pendingConflict && (
            <div className="vachan-secondary-row">
              <button
                type="button"
                className="vachan-secondary-btn"
                onClick={() => {
                  const nextU = resolveUnderstandingConflict(understanding, 'keep_existing');
                  setUnderstanding(nextU);
                  advanceAfterUnderstanding(nextU);
                }}
              >
                Keep {String(understanding.pendingConflict.existingValue)}
              </button>
              <button
                type="button"
                className="vachan-secondary-btn"
                onClick={() => {
                  const nextU = resolveUnderstandingConflict(understanding, 'use_proposed');
                  setUnderstanding(nextU);
                  advanceAfterUnderstanding(nextU);
                }}
              >
                Use {String(understanding.pendingConflict.proposedValue)}
              </button>
            </div>
          )}
          <form onSubmit={handleFallbackSubmit} className="vachan-form">
            <input
              type="text"
              className="vachan-input"
              aria-label={isHi ? 'वैकल्पिक उत्तर लिखें' : 'Optional typed answer'}
              value={fallbackInput}
              onChange={(e) => setFallbackInput(e.target.value)}
              placeholder={isHi ? 'बोलें या यहाँ लिखें...' : 'Speak or type here...'}
            />
            <button type="submit" className="vachan-secondary-btn">
              {isHi ? 'भेजें' : 'Submit'}
            </button>
          </form>
        </section>
      )}

      {stage === 'REVIEW' && computedSummary && (
        <section className="vachan-step-card">
          <div className="vachan-step-eyebrow">{isHi ? 'समीक्षा' : 'REVIEW'}</div>
          <h2 className="vachan-step-title">
            {computedSummary.lenderName} → {computedSummary.borrowerName}:{' '}
            {formatINR(computedSummary.fin.totalPaise)}
          </h2>
          <p className="vachan-prose">
            {isHi ? 'मूल रकम' : 'Principal'}: {formatINR(computedSummary.principalPaise)} ·{' '}
            {computedSummary.durationMonths} {isHi ? 'महीने' : 'months'}
          </p>
          <div className="vachan-step-actions">
            <button
              type="button"
              className="vachan-primary-btn"
              onClick={() => {
                setStage('HANDOFF_BORROWER');
                const msg = isHi
                  ? `अब फ़ोन ${computedSummary.borrowerName} को दें।`
                  : `Please pass the phone to ${computedSummary.borrowerName}.`;
                speakPromptAndListen(msg, 'HANDOFF_BORROWER', false);
              }}
            >
              {isHi ? 'हाँ, जानकारी सही है →' : 'Yes, this is correct →'}
            </button>
          </div>
        </section>
      )}

      {stage === 'HANDOFF_BORROWER' && (
        <section className="vachan-step-card">
          <div className="vachan-step-eyebrow">{isHi ? 'हैंडऑफ़' : 'HANDOFF · BORROWER'}</div>
          <h2 className="vachan-step-title">
            {isHi
              ? `फ़ोन ${understanding.parties.borrowerName} को दें।`
              : `Pass the phone to ${understanding.parties.borrowerName}.`}
          </h2>
          <button type="button" className="vachan-primary-btn" onClick={handleBorrowerHandoffTap}>
            {isHi ? `मैं ${understanding.parties.borrowerName} हूँ` : `I am ${understanding.parties.borrowerName}`}
          </button>
        </section>
      )}

      {stage === 'COMPREHENSION' && (
        <section className="vachan-step-card">
          <div className="vachan-step-eyebrow">{isHi ? 'समझ की जाँच' : 'COMPREHENSION'}</div>
          <h2 className="vachan-step-title">{spokenNotice}</h2>
          <form onSubmit={handleFallbackSubmit} className="vachan-form">
            <input
              type="text"
              className="vachan-input"
              aria-label={isHi ? 'कुल रकम लिखें' : 'Total amount in rupees'}
              value={fallbackInput}
              onChange={(e) => setFallbackInput(e.target.value)}
              placeholder={isHi ? 'बोलें या लिखें...' : 'Speak or type amount...'}
            />
            <div className="vachan-secondary-row">
              <button type="submit" className="vachan-secondary-btn">
                {isHi ? 'जाँचें' : 'Check'}
              </button>
              <button
                type="button"
                className="vachan-link-btn"
                onClick={() => {
                  setComprehensionResult('skipped');
                  setStage('CONFIRM_BORROWER');
                  const msg = isHi
                    ? `${understanding.parties.borrowerName}, क्या आप इन शर्तों से सहमत हैं?`
                    : `${understanding.parties.borrowerName}, do you agree to these terms?`;
                  speakPromptAndListen(msg, 'CONFIRM_BORROWER', true, false);
                }}
              >
                {isHi ? 'छोड़ें (Skip)' : 'Skip'}
              </button>
            </div>
          </form>
        </section>
      )}

      {stage === 'CONFIRM_BORROWER' && (
        <section className="vachan-step-card">
          <div className="vachan-step-eyebrow">{isHi ? 'उधार लेने वाले की पुष्टि' : 'CONFIRM · BORROWER'}</div>
          <h2 className="vachan-step-title">
            {isHi
              ? `${understanding.parties.borrowerName}, क्या आप सहमत हैं?`
              : `${understanding.parties.borrowerName}, do you agree?`}
          </h2>
          <div className="vachan-secondary-row">
            <button
              type="button"
              className="vachan-primary-btn"
              onClick={() => {
                setBorrowerConfAt(new Date().toISOString());
                setBorrowerConfVia('tap');
                setStage('HANDOFF_LENDER');
                const msg = isHi
                  ? `अब फ़ोन ${understanding.parties.lenderName} को दें।`
                  : `Please pass the phone to ${understanding.parties.lenderName}.`;
                speakPromptAndListen(msg, 'HANDOFF_LENDER', false);
              }}
            >
              {isHi ? 'सहमत हूँ (Agree)' : 'Agree'}
            </button>
            <button
              type="button"
              className="vachan-danger-btn"
              onClick={() => {
                setRejectionSource('borrower');
                setStage('REJECTED');
                voiceCtrlRef.current?.invalidateContext();
              }}
            >
              {isHi ? 'असहमत (Do not agree)' : 'Do not agree'}
            </button>
          </div>
        </section>
      )}

      {stage === 'HANDOFF_LENDER' && (
        <section className="vachan-step-card">
          <div className="vachan-step-eyebrow">{isHi ? 'हैंडऑफ़' : 'HANDOFF · LENDER'}</div>
          <h2 className="vachan-step-title">
            {isHi
              ? `फ़ोन ${understanding.parties.lenderName} को दें।`
              : `Pass the phone to ${understanding.parties.lenderName}.`}
          </h2>
          <button type="button" className="vachan-primary-btn" onClick={handleLenderHandoffTap}>
            {isHi ? `मैं ${understanding.parties.lenderName} हूँ` : `I am ${understanding.parties.lenderName}`}
          </button>
        </section>
      )}

      {stage === 'CONFIRM_LENDER' && (
        <section className="vachan-step-card">
          <div className="vachan-step-eyebrow">{isHi ? 'उधार देने वाले की पुष्टि' : 'CONFIRM · LENDER'}</div>
          <h2 className="vachan-step-title">
            {isHi
              ? `${understanding.parties.lenderName}, क्या आप सहमत हैं?`
              : `${understanding.parties.lenderName}, do you agree?`}
          </h2>
          <div className="vachan-secondary-row">
            <button
              type="button"
              className="vachan-primary-btn"
              onClick={() => {
                handleSeal(
                  'tap',
                  borrowerConfVia,
                  borrowerConfAt ?? new Date().toISOString(),
                  comprehensionResult,
                  comprehensionAttempts
                );
              }}
            >
              {isHi ? 'सहमत हूँ और सील करें' : 'Agree & seal'}
            </button>
            <button
              type="button"
              className="vachan-danger-btn"
              onClick={() => {
                setRejectionSource('lender');
                setStage('REJECTED');
                voiceCtrlRef.current?.invalidateContext();
              }}
            >
              {isHi ? 'असहमत (Do not agree)' : 'Do not agree'}
            </button>
          </div>
        </section>
      )}

      {stage === 'SEALED' && sealedPkg && (
        <SealedView
          pkg={sealedPkg}
          language={language}
          onVerifyPackage={onVerifyPackage}
          onReturnHome={onExitToHome}
        />
      )}

      {stage === 'REJECTED' && (
        <section className="vachan-step-card">
          <h2 className="vachan-step-title">
            {isHi
              ? `${rejectionSource === 'borrower' ? understanding.parties.borrowerName : understanding.parties.lenderName} ने सहमति नहीं दी।`
              : `${rejectionSource === 'borrower' ? understanding.parties.borrowerName : understanding.parties.lenderName} did not agree.`}
          </h2>
          <p className="vachan-prose">
            {isHi ? 'कोई रिकॉर्ड सील नहीं किया गया।' : 'No record was sealed.'}
          </p>
          <button type="button" className="vachan-primary-btn" onClick={onExitToHome}>
            {isHi ? 'होम पर लौटें' : 'Return to Home'}
          </button>
        </section>
      )}

      {stage !== 'SEALED' && stage !== 'REJECTED' && stage !== 'START' && (
        <div className="vachan-cancel-bar">
          <button
            type="button"
            className="vachan-link-btn danger"
            onClick={() => {
              voiceCtrlRef.current?.invalidateContext();
              onExitToHome();
            }}
          >
            {isHi ? 'रद्द करें और बाहर निकलें' : 'Cancel & exit'}
          </button>
        </div>
      )}
    </main>
  );
};
