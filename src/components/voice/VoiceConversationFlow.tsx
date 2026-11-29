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
import { SealedView } from '../agreement/SealedView';
import { extractSemantic, getSemanticStatus, type SemanticStatus, type SemanticTurn } from '../../engines/conversation/semantic';
import { transcribeRecordedAudio } from '../../engines/voice/recordedInput';
import { synthesizeAudio } from '../../engines/voice/spokenAudio';
import { MicSymbol } from './MicSymbol';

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
  const [isMuted, setIsMuted] = useState(false);
  const [orbState, setOrbState] = useState<VoiceOrbState>('idle');
  const [interimText, setInterimText] = useState('');
  const [lastHeardText, setLastHeardText] = useState('');
  const [spokenNotice, setSpokenNotice] = useState('');
  const [unavailableReason, setUnavailableReason] = useState<VoiceUnavailableReason | null>(null);
  const [isFirefoxBrowser, setIsFirefoxBrowser] = useState(false);
  const [readingSpeed, setReadingSpeed] = useState<ReadingSpeed>('normal');
  const [showTypedFallback, setShowTypedFallback] = useState(false);
  const [fallbackInput, setFallbackInput] = useState('');
  const [comprehensionAttempts, setComprehensionAttempts] = useState(0);
  const [comprehensionResult, setComprehensionResult] = useState<
    'correct' | 'incorrect_after_explanation' | 'skipped'
  >('skipped');
  const [borrowerConfAt, setBorrowerConfAt] = useState<string | null>(null);
  const [borrowerConfVia, setBorrowerConfVia] = useState<'voice' | 'tap' | 'typed'>('voice');
  const [sealedPkg, setSealedPkg] = useState<ExportPackage | null>(null);
  const [rejectionSource, setRejectionSource] = useState<'borrower' | 'lender'>('borrower');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [semanticStatus, setSemanticStatus] = useState<SemanticStatus>({mode:import.meta.env.DEV?'disabled':'unavailable',ready:false});
  const [statusLoaded,setStatusLoaded]=useState(import.meta.env.DEV);
  const [semanticBusy, setSemanticBusy] = useState(false);
  const [recordedMode,setRecordedMode]=useState(false);
  const [audioLevel,setAudioLevel]=useState(0);
  const [finishingAudio,setFinishingAudio]=useState(false);
  const finishingAudioRef=useRef(false);
  const [semanticFailed, setSemanticFailed] = useState(false);
  const [explicitBasic, setExplicitBasic] = useState(false);
  const semanticStatusRef = useRef<SemanticStatus>({mode:import.meta.env.DEV?'disabled':'unavailable',ready:false});
  const semanticTurnsRef = useRef<SemanticTurn[]>([]);
  const semanticRequestRef = useRef<AbortController | null>(null);
  const semanticQuestionRef = useRef<string | undefined>(undefined);
  const basicRef = useRef(false);
  const semanticEnabled = () => semanticStatusRef.current.mode !== 'disabled' && !basicRef.current;
  const useSemantic = () => semanticEnabled();
  const speakConsentRef = useRef<(s:SemanticStatus)=>void>(()=>{});


  const sessionIdRef = useRef(`voice-${Date.now()}`);
  const agreementIdRef = useRef<string | null>(null);
  const voiceCtrlRef = useRef<VoiceController | null>(null);
  const answersRef = useRef<number[]>([]);
  const sealedOnceRef = useRef(false);
  const borrowerConfirmationTextRef = useRef<string | undefined>();
  const inputsRef = useRef({ voice: false, typed: false });
  const handleSegmentRef = useRef<(text: string, via?: 'voice' | 'typed') => void>(() => {});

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

  useEffect(() => {
    const abort = new AbortController();
    getSemanticStatus(abort.signal).then(s => {
      if(abort.signal.aborted)return;
      semanticStatusRef.current = s;
      setSemanticStatus(s);
      setStatusLoaded(true);
      if(s.tts)voiceCtrlRef.current?.enableSynthesisFallback(synthesizeAudio);
      if(stageRef.current==='START' && (s.speech==='local'||s.speech==='remote') && voiceCtrlRef.current?.enableRecordedInput(transcribeRecordedAudio)){
        setRecordedMode(true);setUnavailableReason(null);setIsFirefoxBrowser(false);setErrorMsg(null);
      }
      if(stageRef.current==='START' && (!import.meta.env.DEV||s.mode!=='disabled'))speakConsentRef.current(s);
    });
    return () => {abort.abort();semanticRequestRef.current?.abort();};
  }, []);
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
    semanticQuestionRef.current = targetStage === 'CLARIFY' || targetStage === 'REVIEW' ? promptText : undefined;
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
                ? 'माइक्रोफ़ोन रुक गया है। फिर सुनने के लिए बीच का बटन दबाएँ।'
                : 'Microphone paused. Tap the microphone to keep listening.'
            );
          }
        },
      });
    });
  };

  useEffect(() => {
    const ctrl = new VoiceController({
      callbacks: {
        onStateChange: (next, err) => {
          setOrbState(next);
          if (err) setErrorMsg(err);
        },
        onInterimTranscript: (t) => setInterimText(t),
        onAudioLevel: setAudioLevel,
        onFinalTranscript: (text, ctx) => {
          if (ctx.sessionId !== sessionIdRef.current || ctx.language !== langTagRef.current || ctx.step !== makeContext(stageRef.current).step || ctx.role !== makeContext(stageRef.current).role) {
            return;
          }
          handleSegmentRef.current(text, 'voice');
        },
        onFallbackToTyped: (reason) => {
          setUnavailableReason(reason);
        },
        onMissingVoiceOnce: () => setErrorMsg(isHiRef.current ? 'इस डिवाइस पर बोलने की आवाज़ उपलब्ध नहीं है।' : 'Spoken prompts are unavailable on this device.'),
      },
    });
    voiceCtrlRef.current = ctrl;
    setOrbState(ctrl.getState());
    const caps = ctrl.getCapabilities();
    setIsFirefoxBrowser(Boolean(caps.isFirefox));

    if (!import.meta.env.DEV) {
      if(!caps.canUseRecognition)setUnavailableReason(caps.unavailableReason??'unsupported_browser');
      setSpokenNotice(isHi?'वचन तैयार हो रहा है…':'Getting Vachan ready…');
    } else if (!caps.canUseRecognition) {
      const reason = caps.unavailableReason ?? 'unsupported_browser';
      setUnavailableReason(reason);
      const msg = caps.isFirefox
        ? isHi
          ? 'Firefox में आवाज़ पहचान बंद रहती है। कृपया Google Chrome खोलें या नीचे लिखकर बनाएँ।'
          : 'Firefox disables speech recognition by default. Please open Vachan in Google Chrome for voice, or switch to typing below.'
        : isHi
          ? 'वचन आपकी बातचीत सुनकर लिखित रिकॉर्ड बनाता है। अभी इस ब्राउज़र में माइक्रोफ़ोन उपलब्ध नहीं है।'
          : 'Voice recognition is not available in this browser or connection. Please use Chrome over HTTPS/localhost, or switch to typing below.';
      setSpokenNotice(msg);
      ctrl.speak(msg, langTag, readingSpeed);
    } else {
      const disclosure = isHi
        ? 'वचन आपकी बातचीत सुनकर लिखित रिकॉर्ड बनाता है। ब्राउज़र आवाज़ ऑनलाइन संसाधित कर सकता है। वचन ऑडियो नहीं रखता। शुरू करने के लिए दोनों लोग नीचे सहमति दबाएँ।'
        : 'Vachan listens to your conversation to build a written record. Your browser may process speech online. Vachan does not save audio. Both people, tap agree below to start talking.';
      setSpokenNotice(disclosure);
      ctrl.speak(disclosure, langTag, readingSpeed);
    }

    return () => {
      ctrl.dispose();
      voiceCtrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const previousLanguageRef = useRef(langTag);
  useEffect(() => {
    if (previousLanguageRef.current === langTag) return;
    previousLanguageRef.current = langTag;
    if (stageRef.current === 'SEALED') return;
    const interrupted=Boolean(semanticRequestRef.current)||semanticFailed;
    semanticRequestRef.current?.abort();
    semanticRequestRef.current=null;
    setSemanticBusy(false);
    setSemanticFailed(false);
    voiceCtrlRef.current?.invalidateContext();
    setLastHeardText('');
    setInterimText('');
    if(stageRef.current==='START'){speakConsentRef.current(semanticStatusRef.current);return;}
    if(interrupted&&useSemantic()){
      setStage('LISTEN');stageRef.current='LISTEN';setIsPaused(true);
      setSpokenNotice(isHiRef.current?'बात फिर समझने के लिए तैयार हैं।':'Your discussion is ready to interpret again.');return;
    }
    if (['REVIEW', 'HANDOFF_BORROWER', 'COMPREHENSION', 'CONFIRM_BORROWER', 'HANDOFF_LENDER', 'CONFIRM_LENDER'].includes(stageRef.current)) {
      answersRef.current = [];
      borrowerConfAtRef.current = null;
      setBorrowerConfAt(null);
      borrowerConfirmationTextRef.current = undefined;
      setComprehensionAttempts(0);
      setComprehensionResult('skipped');
      advanceAfterUnderstanding(understandingRef.current);
    } else if (stageRef.current === 'LISTEN' || stageRef.current === 'CLARIFY') {
      setIsPaused(true);
      setSpokenNotice(isHiRef.current ? 'भाषा बदली गई। माइक्रोफ़ोन दबाकर जारी रखें।' : 'Language changed. Tap the microphone to continue.');
    }
  }, [langTag]);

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
        fixedRepaymentPaise: u.terms.fixedRepaymentPaise,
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
        durationMonths: u.terms.durationMonths,
      };
    } catch {
      return null;
    }
  })();

  const advanceAfterUnderstanding = (nextU: ConversationUnderstanding) => {
    const q = getNextClarificationQuestion(nextU, isHiRef.current ? 'hi' : 'en');
    if (!q && nextU.lastError) {
      setStage('CLARIFY');
      setErrorMsg(isHiRef.current ? 'कृपया बदलाव फिर से बताइए।' : 'Please repeat the correction.');
      speakPromptAndListen(isHiRef.current ? 'कृपया बदलाव फिर से बताइए।' : 'Please repeat the correction, or say the agreed terms again.', 'CLARIFY', true);
      return;
    }
    if (q) {
      setStage('CLARIFY');
      const spoken = nextU.lastError ? `${isHiRef.current ? 'मैं ठीक से समझ नहीं पाया।' : 'I did not catch that.'} ${q.text}` : q.text;
      if (nextU.lastError) {
        setErrorMsg(isHiRef.current ? 'मैं ठीक से समझ नहीं पाया।' : 'I did not catch that. Please repeat the relevant detail.');
      }
      speakPromptAndListen(spoken, 'CLARIFY', true, false);
    } else {
      try {
      const fin = calculateFinance({
        principalPaise: nextU.terms.principalPaise!,
        fixedRepaymentPaise: nextU.terms.fixedRepaymentPaise,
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
        fixedRepaymentPaise: nextU.terms.fixedRepaymentPaise,
        rateBps: nextU.terms.rateBps!,
        ratePeriod: nextU.terms.ratePeriod!,
        method: nextU.terms.method!,
        durationMonths: nextU.terms.durationMonths!,
        disbursementStatus: nextU.disbursementStatus!,
      });
      setStage('REVIEW');
      const nextPrompt=useSemantic()?summary+' '+(isHiRef.current?`${nextU.parties.borrowerName}, यदि यह सही है तो फ़ोन लें और नीचे दबाएँ। गलत है तो सुधार बताएँ।`:`${nextU.parties.borrowerName}, if that is right, take the phone and tap continue. Otherwise tell me what to change.`):summary;
      speakPromptAndListen(nextPrompt, 'REVIEW', true, false);
      } catch {
        const next = { ...nextU, repaymentUnresolved: true };
        understandingRef.current = next;
        setUnderstanding(next);
        setStage('CLARIFY');
        speakPromptAndListen(isHiRef.current ? 'कुल वापसी की रकम फिर से बताइए।' : 'Please tell me the total amount to return again.', 'CLARIFY', true);
      }
    }
  };

  // Only model proposals reach the existing deterministic review/finance pipeline.
  // No model output can approve, confirm, or sign an agreement.
  const runSemantic = async () => {
    if(semanticRequestRef.current)return;
    const abort=new AbortController();
    semanticRequestRef.current=abort;
    voiceCtrlRef.current?.invalidateContext();
    setSemanticBusy(true);
    setSemanticFailed(false);
    setErrorMsg(null);
    const currentLang=langTagRef.current;
    const turns=semanticTurnsRef.current.slice();
    const timer=setTimeout(()=>abort.abort(),115000);
    try {
      const next=await extractSemantic(turns,currentLang==='hi-IN'?'hi':'en',abort.signal);
      if(abort.signal.aborted||semanticRequestRef.current!==abort||langTagRef.current!==currentLang)return;
      understandingRef.current=next;
      setUnderstanding(next);
      advanceAfterUnderstanding(next);
    }catch {
      if(semanticRequestRef.current!==abort)return;
      setSemanticFailed(true);
      const msg=isHiRef.current?'बातचीत सुरक्षित है। समझने वाला मॉडल अभी उपलब्ध नहीं है। फिर कोशिश करें।':'Your discussion is still here. The interpreter is not ready or could not understand it. Try again.';
      setSpokenNotice(msg);
      setErrorMsg(msg);
      voiceCtrlRef.current?.speak(msg,langTagRef.current,speedRef.current);
    }finally {
      clearTimeout(timer);
      if(semanticRequestRef.current===abort){semanticRequestRef.current=null;setSemanticBusy(false);}
    }
  };
  const appendSemanticTurn=(text:string,question?:string)=>{
    const turns=semanticTurnsRef.current;
    if(turns.length>=150||turns.reduce((n,t)=>n+t.text.length+(t.question?.length||0),0)+text.length+(question?.length||0)>24000){
      setErrorMsg(isHiRef.current?'बातचीत बहुत लंबी है। नया वचन शुरू करें।':'This discussion is too long. Start a new agreement without saving this one.');
      setSemanticFailed(true);
      return false;
    }
    turns.push({text,...(question?{question}:{})});return true;
  };

  const handleSeal = (
    lenderVia: 'voice' | 'tap' | 'typed',
    borVia: 'voice' | 'tap' | 'typed',
    borAt: string,
    compRes: 'correct' | 'incorrect_after_explanation' | 'skipped',
    _compAttempts: number,
    lenderText?: string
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
    if (sealedOnceRef.current) return;
    if (!borrowerConsent || !lenderConsent || !borrowerConfAtRef.current || stageRef.current !== 'CONFIRM_LENDER') { setErrorMsg('Both participants must confirm first.'); return; }
    let st = createInitialState(langTagRef.current, 'live');
    st = conversationReducer(st, {
      type: 'START_RECOVERY_CONSENT',
      parties: { lenderName: u.parties.lenderName, borrowerName: u.parties.borrowerName },
      acceptedTerms: u.terms,
      disbursementStatus: u.disbursementStatus,
      language: langTagRef.current,
      inputMode: (inputsRef.current.voice || borVia === 'voice' || lenderVia === 'voice') ? (inputsRef.current.typed || borVia !== 'voice' || lenderVia !== 'voice' ? 'mixed' : 'voice') : 'typed',
    });
    st = conversationReducer(st, { type: 'CONSENT_BORROWER' });
    st = conversationReducer(st, { type: 'CONSENT_LENDER' });
    st = conversationReducer(st, { type: 'PROCEED_FROM_CONSENT', inputMode: st.inputMode === 'typed' ? 'typed' : 'voice' });
    if (st.step !== 'REVIEW' || !st.reviewSnapshot) { setErrorMsg('Please review the agreement terms again.'); return; }
    const rev = st.reviewRevision;
    st = conversationReducer(st, { type: 'PROCEED_TO_BORROWER_HANDOFF', revision: rev });
    st = conversationReducer(st, { type: 'CONFIRM_BORROWER_HANDOFF', revision: rev });

    for (const answerPaise of answersRef.current) {
      st = conversationReducer(st, { type: 'SUBMIT_COMPREHENSION', answerPaise, revision: rev });
    }
    if (compRes === 'skipped' && st.step === 'COMPREHENSION') {
      st = conversationReducer(st, { type: 'SKIP_COMPREHENSION', revision: rev });
    }
    if (st.step !== 'CONFIRM_BORROWER' || st.comprehension.result !== compRes) {
      setErrorMsg('Please repeat the repayment check.'); return;
    }

    st = conversationReducer(st, {
      type: 'SUBMIT_BORROWER_CONFIRMATION',
      decision: borVia === 'tap' ? 'tap_agree' : 'utterance',
      text: borrowerConfirmationTextRef.current,
      at: borAt,
      via: borVia,
      revision: rev,
    });
    st = conversationReducer(st, { type: 'CONFIRM_LENDER_HANDOFF', revision: rev });
    st = conversationReducer(st, {
      type: 'SUBMIT_LENDER_CONFIRMATION',
      decision: lenderVia === 'tap' ? 'tap_agree' : 'utterance',
      text: lenderText,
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
      sealedOnceRef.current = true;
      stageRef.current = 'SEALED';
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

  const handleSpokenSegment = (text: string, via: 'voice' | 'typed' = 'voice') => {
    setErrorMsg(null);
    setLastHeardText(text);
    const curStage = stageRef.current;
    if (curStage === 'LISTEN' || curStage === 'CLARIFY' || curStage === 'REVIEW') inputsRef.current[via] = true;

    if (curStage === 'LISTEN') {
      if(!appendSemanticTurn(text))return;
      if(useSemantic())return;
      const nextU = processConversationSegment(understandingRef.current, text);
      understandingRef.current = nextU;
      setUnderstanding(nextU);
      if (nextU.lastError) {
        setErrorMsg(isHiRef.current ? 'मैं ठीक से समझ नहीं पाया।' : 'I did not catch that. Please repeat the relevant detail.');
      }
      return;
    }

    if (curStage === 'CLARIFY') {
      if(useSemantic()){
        if(semanticRequestRef.current)return;
        if(appendSemanticTurn(text,semanticQuestionRef.current))void runSemantic();
        return;
      }
      const q = getNextClarificationQuestion(
        understandingRef.current,
        isHiRef.current ? 'hi' : 'en'
      );
      const nextU = processConversationSegment(understandingRef.current, text, q?.target);
      understandingRef.current = nextU;
      setUnderstanding(nextU);
      advanceAfterUnderstanding(nextU);
      return;
    }

    if (curStage === 'REVIEW') {
      if(semanticRequestRef.current||semanticFailed)return;
      const consent = interpretConsent(text);
      if (consent.intent === 'yes') {
        setStage('HANDOFF_BORROWER');
        const msg = isHiRef.current
          ? `अब फ़ोन ${understandingRef.current.parties.borrowerName} को दें।`
          : `Please pass the phone to ${understandingRef.current.parties.borrowerName}.`;
        speakPromptAndListen(msg, 'HANDOFF_BORROWER', false);
        return;
      }
      if(useSemantic()){
        if(appendSemanticTurn(text,semanticQuestionRef.current))void runSemantic();
        return;
      }
      const nextU = processConversationSegment(understandingRef.current, text);
      understandingRef.current = nextU;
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
        fixedRepaymentPaise: uNow.terms.fixedRepaymentPaise,
        rateBps: uNow.terms.rateBps!,
        ratePeriod: uNow.terms.ratePeriod!,
        method: uNow.terms.method!,
        durationMonths: uNow.terms.durationMonths!,
      });
      const total = finNow.totalPaise;
      answersRef.current.push(paise);
      const nextAttempts = answersRef.current.length;
      setComprehensionAttempts(nextAttempts);
      if (Math.abs(paise - total) <= 100) {
        setComprehensionResult('correct');
        setStage('CONFIRM_BORROWER');
        const msg = isHiRef.current
          ? `सही उत्तर। ${uNow.parties.borrowerName}, क्या आप इन शर्तों से सहमत हैं? हाँ या नहीं बोलें।`
          : `That is right. ${uNow.parties.borrowerName}, do you agree to these terms? Please say yes or no.`;
        speakPromptAndListen(msg, 'CONFIRM_BORROWER', true, false);
      } else {
        if (nextAttempts >= 3) {
          setComprehensionResult('incorrect_after_explanation');
          setStage('CONFIRM_BORROWER');
          const msg = isHiRef.current
            ? `कुल वापसी ${formatINR(total)} है। ${uNow.parties.borrowerName}, क्या आप इन शर्तों से सहमत हैं?`
            : `The total to return is ${formatINR(total)}. ${uNow.parties.borrowerName}, do you agree to these terms?`;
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
        setBorrowerConfVia(via);
        borrowerConfirmationTextRef.current = text;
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
          via,
          borrowerConfViaRef.current,
          borrowerConfAtRef.current ?? new Date().toISOString(),
          compResultRef.current,
          compAttemptsRef.current,
          text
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

  handleSegmentRef.current = handleSpokenSegment;

  speakConsentRef.current = (s) => {
    const remote=s.mode==='remote'||s.speech==='remote';
    const msg=isHiRef.current
      ? (remote?'बातचीत की आवाज़ या लिखित रूप कॉन्फ़िगर की गई ऑनलाइन AI सेवा को भेजा जा सकता है। सेवा अपने नियमों के अनुसार इसे संसाधित करती है। वचन ऑडियो या पूरी बातचीत सहेजता नहीं है। दोनों सहमत हों तो नीचे दबाएँ।':'वचन आपकी बातचीत सुनकर रिकॉर्ड बनाता है। आवाज़ की पहचान ब्राउज़र या इस सर्वर पर होती है। वचन ऑडियो या पूरी बातचीत सहेजता नहीं है। दोनों सहमत हों तो नीचे दबाएँ।')
      : (remote?'Vachan may send your speech or transcript to the configured online AI service, which processes it under its own terms. Vachan does not save your audio or full conversation. Both people, tap agree to begin.':'Vachan listens to your discussion to make a record. Speech is processed by your browser or this server. Vachan does not save audio or the full conversation. Both people, tap agree to begin.');
    setSpokenNotice(msg);
    voiceCtrlRef.current?.speak(msg,langTagRef.current,speedRef.current);
  };
  const startListeningNow = () => {
    setIsPaused(false);
    setStage('LISTEN');
    const prompt = isHi
      ? 'फ़ोन बीच में रखें और जैसे हमेशा बात करते हैं वैसे बात करें। बात पूरी होने पर नीचे दबाएँ।'
      : 'Put the phone between you. Talk as you normally do. Tap Done talking when you finish.';
    speakPromptAndListen(prompt, 'LISTEN', true, true);
  };

  // Auto-start as soon as BOTH participants tap agree (2 taps total, zero extra Start button!)
  const handleConsentTap = (who: 'borrower' | 'lender') => {
    if(!statusLoaded)return;
    const nextB = who === 'borrower' ? !borrowerConsent : borrowerConsent;
    const nextL = who === 'lender' ? !lenderConsent : lenderConsent;
    setBorrowerConsent(nextB);
    setLenderConsent(nextL);
    if (nextB && nextL && !unavailableReason) {
      startListeningNow();
    }
  };

  const handleCentralOrbTap = () => {
    if (semanticBusy || finishingAudio) return;
    if (stage === 'START') {
      if (unavailableReason) {
        setUnavailableReason(null);
        if (borrowerConsent && lenderConsent) startListeningNow();
        return;
      }
      if (borrowerConsent && lenderConsent) {
        startListeningNow();
      } else {
        voiceCtrlRef.current?.speak(spokenNotice, langTag, readingSpeed);
      }
      return;
    }
    if (stage === 'LISTEN') {
      if(orbState==='thinking')return;
      if (isPaused || orbState !== 'listening') {
        setIsPaused(false);
        voiceCtrlRef.current?.startListening(makeContext('LISTEN'), { continuous: true });
      } else {
        setIsPaused(true);
        if(recordedMode)voiceCtrlRef.current?.stopListening();else voiceCtrlRef.current?.invalidateContext();
      }
      return;
    }
    if(recordedMode&&orbState==='thinking')return;
    voiceCtrlRef.current?.handleOrbTap(makeContext(stage));
  };

  const finishDiscussion = async () => {
    if(finishingAudioRef.current||semanticRequestRef.current)return;
    if(!recordedMode&&!useSemantic()){
      voiceCtrlRef.current?.invalidateContext();advanceAfterUnderstanding(understandingRef.current);return;
    }
    finishingAudioRef.current=true;setFinishingAudio(true);
    const lang=langTagRef.current;
    try {
      const ok=await voiceCtrlRef.current?.finishListening();
      if(ok===false||stageRef.current!=='LISTEN'||langTagRef.current!==lang)return;
      if(semanticTurnsRef.current.length===0){
        const msg=isHiRef.current?'कुछ सुनाई नहीं दिया। माइक्रोफ़ोन दबाकर फिर बात करें।':'I did not hear any words. Tap the microphone and talk again.';
        setSpokenNotice(msg);setErrorMsg(msg);return;
      }
      if(useSemantic())void runSemantic();else advanceAfterUnderstanding(understandingRef.current);
    }finally{finishingAudioRef.current=false;setFinishingAudio(false);}
  };
  const interruptSpeech = () => {
    const ctrl = voiceCtrlRef.current;
    if (!ctrl || ctrl.getState() !== 'speaking') return;
    ctrl.stopSpeaking();
    if (!isPausedRef.current && ['LISTEN', 'CLARIFY', 'REVIEW', 'COMPREHENSION', 'CONFIRM_BORROWER', 'CONFIRM_LENDER'].includes(stageRef.current)) {
      ctrl.startListening(makeContext(stageRef.current), { continuous: stageRef.current === 'LISTEN' });
    }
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
    if (!fallbackInput.trim() || semanticBusy) return;
    voiceCtrlRef.current?.invalidateContext();
    const txt = fallbackInput.trim();
    setFallbackInput('');
    handleSpokenSegment(txt, 'typed');
  };

  if (stage === 'SEALED' && sealedPkg) {
    return (
      <main className="vachan-flow-container">
        <SealedView
          pkg={sealedPkg}
          language={language}
          onVerifyPackage={onVerifyPackage}
          onReturnHome={onExitToHome}
        />
      </main>
    );
  }

  if (stage === 'REJECTED') {
    return (
      <main className="vachan-flow-container">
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
      </main>
    );
  }

  const orbStatusLabel = (() => {
    if (semanticBusy) return isHi ? 'बात समझ रहा है...' : 'Understanding your discussion…';
    if (orbState === 'listening') return isHi ? 'सुन रहा है...' : 'Listening...';
    if (orbState === 'speaking') return isHi ? 'बोल रहा है...' : 'Speaking...';
    if (orbState === 'thinking' || finishingAudio) return isHi ? 'आवाज़ समझ रहा है…' : 'Transcribing speech…';
    if (orbState === 'unavailable') return isHi ? 'माइक्रोफ़ोन उपलब्ध नहीं' : 'Microphone unavailable';
    return isHi ? 'बोलने के लिए दबाएँ' : 'Tap to speak';
  })();

  const understoodChips: string[] = [];
  if (understanding.parties.lenderName && understanding.parties.borrowerName) {
    understoodChips.push(`${understanding.parties.lenderName} → ${understanding.parties.borrowerName}`);
  } else if (understanding.parties.lenderName) {
    understoodChips.push(`${isHi ? 'देने वाला' : 'Lender'}: ${understanding.parties.lenderName}`);
  } else if (understanding.parties.borrowerName) {
    understoodChips.push(`${isHi ? 'लेने वाला' : 'Borrower'}: ${understanding.parties.borrowerName}`);
  } else if (understanding.parties.pendingNames?.length) {
    understoodChips.push(understanding.parties.pendingNames.join(' & '));
  }
  if (understanding.terms.principalPaise !== undefined) {
    understoodChips.push(formatINR(understanding.terms.principalPaise));
  }
  if (understanding.terms.durationMonths !== undefined) {
    understoodChips.push(`${understanding.terms.durationMonths} ${isHi ? 'महीने' : 'months'}`);
  }
  if (understanding.terms.fixedRepaymentPaise !== undefined) {
    understoodChips.push(`${isHi ? 'कुल वापसी' : 'Total to return'}: ${formatINR(understanding.terms.fixedRepaymentPaise)}`);
  } else if (understanding.terms.rateBps !== undefined) {
    understoodChips.push(
      understanding.terms.rateBps === 0
        ? isHi ? '0% ब्याज' : 'No interest'
        : `${understanding.terms.rateBps / 100}%`
    );
  }

  return (
    <main className="vachan-flow-container vachan-single-stage">
      {/* Central Conversation Stage */}
      <section className="vachan-step-card vachan-central-stage" aria-live="polite">
        <div className="vachan-central-orb-wrap">
          <button
            type="button"
            className={`vachan-central-orb state-${orbState}`}
            onClick={handleCentralOrbTap}
            aria-label={orbStatusLabel}
          >
            <span aria-hidden="true">
              <MicSymbol mode={orbState==='speaking'?'sound':orbState==='listening'?'pause':orbState==='thinking'||semanticBusy?'wait':'mic'}/>
            </span>
          </button>
          <span className="vachan-orb-status">{orbStatusLabel}</span>
          {recordedMode && orbState==='listening' && <div className={`vachan-level level-${audioLevel}`} aria-hidden="true"><i/><i/><i/><i/></div>}
        </div>

        <h2 className="vachan-central-prompt">{semanticBusy ? (isHi?'आपकी पूरी बातचीत समझ रहा है…':'Understanding your discussion…') : spokenNotice}</h2>
        {stage === 'START' && !statusLoaded && <p className="vachan-subtext" role="status">{isHi?'वचन तैयार हो रहा है…':'Getting Vachan ready…'}</p>}
        {stage === 'START' && statusLoaded && semanticStatus.mode !== 'disabled' && !explicitBasic && (
          <p className="vachan-subtext" role="status">{semanticStatus.mode === 'remote'
            ? (isHi?'आपकी लिखित बातचीत कॉन्फ़िगर की गई AI सेवा को भेजी जाएगी।':'Your transcribed discussion will be sent to the configured AI service.')
            : semanticStatus.mode==='unavailable' ? (isHi?'समझने वाला मॉडल अभी उपलब्ध नहीं है।':'The interpreter is currently unreachable.') : (isHi?'बातचीत को इस सर्वर पर स्थानीय AI समझता है।':'A local AI on this server interprets your discussion.')}
            {!semanticStatus.ready && (isHi?' पहली बार मॉडल तैयार हो रहा हो सकता है।':' The model may still be preparing on first use.')}
          </p>
        )}
        {stage==='START' && statusLoaded && recordedMode && !semanticStatus.speechReady && (
          <p className="vachan-subtext">{isHi?'पहली बार आवाज़ पहचान मॉडल तैयार हो रहा है।':'The speech model may still be preparing on first use.'}</p>
        )}
        {stage==='START' && recordedMode && <button type="button" className="vachan-link-btn" onClick={()=>{
          voiceCtrlRef.current?.disableRecordedInput();setRecordedMode(false);
          const caps=voiceCtrlRef.current?.getCapabilities();setUnavailableReason(caps?.unavailableReason??null);
        }}>{isHi?'ब्राउज़र की आवाज़ पहचान इस्तेमाल करें':'Use browser speech instead'}</button>}
        {semanticFailed && !semanticBusy && (
          <div className="vachan-step-actions">
            <button type="button" className="vachan-primary-btn" onClick={()=>void runSemantic()}>{isHi?'फिर कोशिश करें':'Try again'}</button>
            <button type="button" className="vachan-secondary-btn" onClick={()=>{
              setSemanticFailed(false);setErrorMsg(null);setStage('LISTEN');
              speakPromptAndListen(isHi?'बात जारी रखें।':'Keep talking.','LISTEN',true,true);
            }}>{isHi?'बात जारी रखें':'Keep talking'}</button>
            <button type="button" className="vachan-link-btn" onClick={()=>{
              basicRef.current=true;setExplicitBasic(true);setSemanticFailed(false);setErrorMsg(null);
              let next=createEmptyUnderstanding();
              for(const turn of semanticTurnsRef.current.filter(t=>!t.question))next=processConversationSegment(next,turn.text);
              understandingRef.current=next;setUnderstanding(next);advanceAfterUnderstanding(next);
            }}>{isHi?'सीमित ऑफ़लाइन तरीका अपनाएँ':'Use basic offline mode'}</button>
          </div>
        )}
        {semanticBusy && <button type="button" className="vachan-secondary-btn" onClick={()=>{
          semanticRequestRef.current?.abort();semanticRequestRef.current=null;
          setSemanticBusy(false);setSemanticFailed(false);setStage('LISTEN');
          speakPromptAndListen(isHi?'बात जारी रखें।':'Keep talking.','LISTEN',true,true);
        }}>{isHi?'बात जारी रखें':'Keep talking'}</button>}

        {lastHeardText && stage !== 'START' && (
          <details className="vachan-heard"><summary>{isHi?'क्या सुना':'What I heard'}</summary><p className="vachan-subtext">{lastHeardText}</p></details>
        )}

        {interimText && (
          <p className="vachan-transcript-interim" aria-live="polite">
            {interimText}
          </p>
        )}

        {understoodChips.length > 0 && stage !== 'START' && (
          <div className="vachan-understood-chips" aria-label="Understood so far">
            {understoodChips.map((chip, idx) => (
              <span key={idx} className="vachan-chip">
                {chip}
              </span>
            ))}
          </div>
        )}

        {errorMsg && (
          <p className="vachan-field-error" role="alert">
            {errorMsg}
          </p>
        )}

        {/* Stage-specific minimal physical/voice actions */}
        {unavailableReason && stage === 'START' && (
          <div className="vachan-step-actions">
            {isFirefoxBrowser && (
              <p className="vachan-subtext">
                {isHi
                  ? 'सुझाव: आवाज़ से बातचीत के लिए Google Chrome का उपयोग करें।'
                  : 'Tip: Open this link in Google Chrome for voice conversation.'}
              </p>
            )}
            <button
              type="button"
              className="vachan-secondary-btn"
              onClick={() => {
                setUnavailableReason(null);
                if (borrowerConsent && lenderConsent) startListeningNow();
              }}
            >
              {isHi ? 'माइक्रोफ़ोन पुनः आज़माएँ' : 'Retry microphone'}
            </button>
            <button type="button" className="vachan-primary-btn" onClick={onSwitchToTyped}>
              {isHi ? 'लिखकर बनाएँ →' : 'Switch to typing →'}
            </button>
          </div>
        )}

        {stage === 'START' && !unavailableReason && (
          <div className="vachan-consent-checks">
            <button
              type="button"
              className={`vachan-check-btn ${borrowerConsent ? 'checked' : ''}`}
              disabled={!statusLoaded}
              aria-pressed={borrowerConsent}
              onClick={() => handleConsentTap('borrower')}
            >
              <span>{borrowerConsent ? '✓' : '○'}</span>
              <span>{isHi ? 'उधार लेने वाला सहमत है' : 'Borrower agrees'}</span>
            </button>
            <button
              type="button"
              className={`vachan-check-btn ${lenderConsent ? 'checked' : ''}`}
              disabled={!statusLoaded}
              aria-pressed={lenderConsent}
              onClick={() => handleConsentTap('lender')}
            >
              <span>{lenderConsent ? '✓' : '○'}</span>
              <span>{isHi ? 'उधार देने वाला सहमत है' : 'Lender agrees'}</span>
            </button>
          </div>
        )}

        {stage === 'LISTEN' && !semanticBusy && !semanticFailed && (
          <div className="vachan-secondary-row">
            <button
              type="button"
              className="vachan-primary-btn"
              disabled={finishingAudio || orbState==='thinking'}
              onClick={() => void finishDiscussion()}
            >
              {finishingAudio ? (isHi?'आवाज़ समझ रहा है…':'Transcribing…') : isHi ? 'बात पूरी हुई →' : 'Done talking →'}
            </button>
            <button type="button" className="vachan-secondary-btn" disabled={finishingAudio||orbState==='thinking'} onClick={handleCentralOrbTap}>
              {isPaused ? (isHi ? 'फिर सुनें' : 'Resume') : isHi ? 'रोकें' : 'Pause'}
            </button>
          </div>
        )}

        {recordedMode && ['CLARIFY','REVIEW','COMPREHENSION','CONFIRM_BORROWER','CONFIRM_LENDER'].includes(stage) && orbState==='listening' && !semanticBusy && (
          <button type="button" className="vachan-secondary-btn" onClick={()=>void voiceCtrlRef.current?.finishListening()}>{isHi?'जवाब पूरा हुआ':'Done answering'}</button>
        )}
        {stage === 'CLARIFY' && understanding.pendingConflict && (
          <div className="vachan-secondary-row">
            <button
              type="button"
              className="vachan-secondary-btn"
              onClick={() => {
                const nextU = resolveUnderstandingConflict(understanding, 'keep_existing');
                understandingRef.current = nextU;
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
                understandingRef.current = nextU;
                setUnderstanding(nextU);
                advanceAfterUnderstanding(nextU);
              }}
            >
              Use {String(understanding.pendingConflict.proposedValue)}
            </button>
          </div>
        )}

        {stage === 'REVIEW' && computedSummary && !semanticBusy && !semanticFailed && orbState!=='thinking' && (
          <div className="vachan-step-actions">
            <p className="vachan-total-highlight">
              {formatINR(computedSummary.fin.totalPaise)}
            </p>
            <button
              type="button"
              className="vachan-primary-btn"
              onClick={() => {
                if(useSemantic()){handleBorrowerHandoffTap();return;}
                setStage('HANDOFF_BORROWER');
                const msg = isHi
                  ? `अब फ़ोन ${computedSummary.borrowerName} को दें।`
                  : `Please pass the phone to ${computedSummary.borrowerName}.`;
                speakPromptAndListen(msg, 'HANDOFF_BORROWER', false);
              }}
            >
              {useSemantic()?(isHi?`मैं ${computedSummary.borrowerName} हूँ · जारी रखें`:`I am ${computedSummary.borrowerName} · Continue`):(isHi ? 'हाँ, सही है →' : 'Yes, correct →')}
            </button>
          </div>
        )}

        {stage === 'HANDOFF_BORROWER' && (
          <button type="button" className="vachan-primary-btn" onClick={handleBorrowerHandoffTap}>
            {isHi
              ? `मैं ${understanding.parties.borrowerName} हूँ`
              : `I am ${understanding.parties.borrowerName}`}
          </button>
        )}

        {stage === 'COMPREHENSION' && (
          <button
            type="button"
            className="vachan-secondary-btn"
            onClick={() => {
              setComprehensionResult('skipped');
              setStage('CONFIRM_BORROWER');
              const msg = isHi
                ? `${understanding.parties.borrowerName}, क्या आप इन शर्तों से सहमत हैं?`
                : `${understanding.parties.borrowerName}, do you agree to these terms?`;
              speakPromptAndListen(msg, 'CONFIRM_BORROWER', true, false);
            }}
          >
            {isHi ? 'जाँच छोड़ें' : 'Skip'}
          </button>
        )}

        {stage === 'CONFIRM_BORROWER' && (
          <div className="vachan-secondary-row">
            <button
              type="button"
              className="vachan-primary-btn"
              onClick={() => {
                setBorrowerConfAt(new Date().toISOString());
                setBorrowerConfVia('tap');
                borrowerConfirmationTextRef.current = undefined;
                setStage('HANDOFF_LENDER');
                const msg = isHi
                  ? `अब फ़ोन ${understanding.parties.lenderName} को दें।`
                  : `Please pass the phone to ${understanding.parties.lenderName}.`;
                speakPromptAndListen(msg, 'HANDOFF_LENDER', false);
              }}
            >
              {isHi ? 'सहमत हूँ' : 'Agree'}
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
              {isHi ? 'असहमत' : 'Do not agree'}
            </button>
          </div>
        )}

        {stage === 'HANDOFF_LENDER' && (
          <button type="button" className="vachan-primary-btn" onClick={handleLenderHandoffTap}>
            {isHi
              ? `मैं ${understanding.parties.lenderName} हूँ`
              : `I am ${understanding.parties.lenderName}`}
          </button>
        )}

        {stage === 'CONFIRM_LENDER' && (
          <div className="vachan-secondary-row">
            <button
              type="button"
              className="vachan-primary-btn"
              onClick={() => {
                handleSeal(
                  'tap',
                  borrowerConfViaRef.current,
                  borrowerConfAtRef.current ?? new Date().toISOString(),
                  compResultRef.current,
                  compAttemptsRef.current
                );
              }}
            >
              {isHi ? 'सहमत हूँ' : 'Agree'}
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
              {isHi ? 'असहमत' : 'Do not agree'}
            </button>
          </div>
        )}
      </section>

      {/* Persistent speech controls & optional fallback */}
      <div className="vachan-quiet-tools">
        {orbState === 'speaking' && (
          <button
            type="button"
            className="vachan-secondary-btn"
            onClick={interruptSpeech}
          >
            ⏹ {isHi ? 'बोलना रोकें' : 'Stop speaking'}
          </button>
        )}
        <button
          type="button"
          className="vachan-link-btn"
          aria-pressed={isMuted}
          onClick={() => {
            const next = !isMuted;
            setIsMuted(next);
            if (next) interruptSpeech();
            voiceCtrlRef.current?.setMuted(next);
          }}
        >
          {isMuted
            ? isHi ? '🔇 आवाज़ बंद (चालू करें)' : '🔇 Unmute voice'
            : isHi ? '🔊 आवाज़ बंद करें' : '🔊 Mute voice'}
        </button>
        <button
          type="button"
          className="vachan-link-btn"
          disabled={semanticBusy||finishingAudio||orbState==='thinking'}
          onClick={() => speakPromptAndListen(spokenNotice, stage, ['LISTEN', 'CLARIFY', 'REVIEW', 'COMPREHENSION', 'CONFIRM_BORROWER', 'CONFIRM_LENDER'].includes(stage), stage === 'LISTEN')}
        >
          {isHi ? 'फिर सुनें' : 'Repeat'}
        </button>
        <button
          type="button"
          className="vachan-link-btn"
          onClick={() => setReadingSpeed((s) => (s === 'normal' ? 'slow' : 'normal'))}
        >
          {readingSpeed === 'slow' ? (isHi ? 'धीमी गति' : 'Slow') : isHi ? 'सामान्य गति' : 'Normal'}
        </button>
        {stage !== 'START' && !semanticBusy && (
          <button
            type="button"
            className="vachan-link-btn"
            onClick={() => setShowTypedFallback((v) => !v)}
          >
            {isHi ? 'लिखकर जवाब दें' : 'Type instead'}
          </button>
        )}
        <button
          type="button"
          className="vachan-link-btn danger"
          onClick={() => {
            semanticRequestRef.current?.abort();semanticRequestRef.current=null;
            semanticTurnsRef.current=[];
            voiceCtrlRef.current?.invalidateContext();
            onExitToHome();
          }}
        >
          {isHi ? 'बाहर निकलें' : 'Exit'}
        </button>
      </div>

      {showTypedFallback && stage !== 'START' && !semanticBusy && !finishingAudio && orbState!=='thinking' && (
        <form onSubmit={handleFallbackSubmit} className="vachan-form vachan-fallback-drawer">
          <input
            type="text"
            className="vachan-input"
            aria-label={isHi ? 'उत्तर लिखें' : 'Type response'}
            value={fallbackInput}
            onChange={(e) => setFallbackInput(e.target.value)}
            placeholder={isHi ? 'यहाँ लिखें...' : 'Type here...'}
          />
          <button type="submit" className="vachan-secondary-btn">
            {isHi ? 'भेजें' : 'Send'}
          </button>
        </form>
      )}
    </main>
  );
};
