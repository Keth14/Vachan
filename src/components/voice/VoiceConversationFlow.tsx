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
  normalizeAndValidateName,
} from '../../engines/conversation/reducer';
import { sealReviewedAgreement } from '../../engines/conversation/sealing';
import { calculateFinance } from '../../engines/finance/finance';
import { formatINR, exactRupeesToPaise, repaymentDuration, amountToWords } from '../../engines/conversation/formatting';
import { parseNumber, interpretConsent } from '../../engines/language';
import { readRepayment } from '../../engines/conversation/repayment';
import { generateAgreementId } from '../../engines/trust/id';
import type { ExportPackage } from '../../engines/trust/schema';
import { SealedView } from '../agreement/SealedView';
import { getInterpreterStatus, interpretDiscussion, applyDirectAnswer, retainClarifiedFacts, tryPlainFixedExchange, proposeFixedAmounts, proposeUncertainFixedExchange, hasForeignCurrency, type DiscussionTurn, type InterpreterMode } from '../../engines/conversation/semantic';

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
  const [interpreterMode, setInterpreterMode] = useState<InterpreterMode>('basic');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);
  const [statusReady, setStatusReady] = useState(false);
  const [recordedSpeech, setRecordedSpeech] = useState(false);
  const finishingRef = useRef(false);
  const [analysisFailed, setAnalysisFailed] = useState(false);
  const [offerGuided, setOfferGuided] = useState(false);
  const guidedRef = useRef(false);
  const guidedPermissionRef = useRef(false);
  const guidedProposalRef = useRef<ConversationUnderstanding | null>(null);
  const guidedDeclinedRef = useRef(false);
  const guidedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modeRef = useRef<InterpreterMode>('basic');
  const consentStartedRef = useRef(false);
  const initialDisclosureRef = useRef<{mode:InterpreterMode;recording:boolean;speech?:'local'|'remote'} | null>(null);
  const discussionRef = useRef<DiscussionTurn[]>([]);
  const analysisRef = useRef<AbortController | null>(null);
  const promptRef = useRef('');
  const correctionRef = useRef(false);
  const currencyPendingRef = useRef(false);
  const currencyConfirmedThroughRef = useRef(0);
  const retryRef = useRef<() => void>(() => {});

  const sessionIdRef = useRef(`voice-${Date.now()}`);
  const agreementIdRef = useRef<string | null>(null);
  const voiceCtrlRef = useRef<VoiceController | null>(null);
  const answersRef = useRef<number[]>([]);
  const sealedOnceRef = useRef(false);
  const borrowerConfirmationTextRef = useRef<string | undefined>();
  const inputsRef = useRef({ voice: false, typed: false });
  const recordingNumberRef=useRef(0);
  const [speakerCount,setSpeakerCount]=useState(0);
  const handleSegmentRef = useRef<(text: string, via?: 'voice' | 'typed', turns?:DiscussionTurn[]) => void>(() => {});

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
      s === 'COMPREHENSION' || s === 'CONFIRM_BORROWER' || (s === 'REVIEW' && modeRef.current !== 'basic')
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
    promptRef.current = promptText;
    const ctrl = voiceCtrlRef.current;
    if (!ctrl) return;
    const options={continuous,onEndedUnexpectedly:()=>{
      if(stageRef.current==='LISTEN'&&!isPausedRef.current){
        isPausedRef.current=true;setIsPaused(true);
        setSpokenNotice(isHiRef.current?'माइक्रोफ़ोन रुक गया है। फिर सुनने के लिए बीच का बटन दबाएँ।':'Microphone paused. Tap the microphone to keep listening.');
      }
    }};
    if(listenAfter&&!isPausedRef.current&&ctrl.isUsingTranscription()&&(targetStage==='LISTEN'||targetStage==='CLARIFY')&&!guidedPermissionRef.current&&!currencyPendingRef.current&&getNextClarificationQuestion(understandingRef.current,language)?.target!=='disbursement'){
      ctrl.speakAndListen(promptText,langTagRef.current,speedRef.current,makeContext(targetStage),options);
    }else ctrl.speak(promptText, langTagRef.current, speedRef.current, () => {
      if (!listenAfter || isPausedRef.current || stageRef.current !== targetStage) return;
      if (!ctrl.getCapabilities().canUseRecognition) return;
      ctrl.startListening(makeContext(targetStage),options);
    });
  };

  const buildDisclosure = (ctrl:VoiceController, mode:InterpreterMode, recording:boolean, speech:'local'|'remote'|undefined):string => {
    const currentCaps=ctrl.getCapabilities();
    const hi=isHiRef.current;
    let disclosure:string;
    if(!currentCaps.canUseRecognition){
      disclosure=currentCaps.isFirefox
        ? (hi?'Firefox में आवाज़ पहचान बंद रहती है। कृपया Google Chrome खोलें या नीचे लिखकर बनाएँ।':'Firefox disables speech recognition by default. Please open Vachan in Google Chrome for voice, or switch to typing below.')
        : (hi?'माइक्रोफ़ोन उपलब्ध नहीं है। अनुमति और कनेक्शन की जाँच करें।':'Voice recognition is not available. Check microphone permission and use HTTPS or localhost.');
    }else{
      const externalAudio=!recording || speech==='remote';
      const externalText=mode==='remote';
      disclosure=hi?'मैं आपकी बातचीत सुनकर वचन बनाऊँगा।':'I will listen to both of you and make a record.';
      if(externalAudio) disclosure+=hi?' आवाज़ ऑनलाइन सेवा में जा सकती है।':' Your audio may be processed online.';
      if(externalText) disclosure+=hi?' बातचीत का लिखा रूप बाहरी एआई सेवा को जाएगा।':' The transcript goes to an external AI service.';
      if(!externalAudio&&!externalText) disclosure+=hi?' आवाज़ और बातचीत इसी कंप्यूटर पर संसाधित होंगी।':' Your audio and discussion are processed on this computer.';
      if(mode==='basic') disclosure+=hi?' इस सीमित मोड में कुछ बातें छूट सकती हैं।':' Basic mode may miss parts of the discussion.';
      disclosure+=hi?' वचन ऑडियो नहीं रखता। दोनों लोग सहमति दें।':' Vachan does not keep the audio. Both people, tap agree to begin.';
    }

    return disclosure;
  };

  useEffect(() => {
    const ctrl = new VoiceController({
      callbacks: {
        onStateChange: (next, err) => {
          setOrbState(next);
          if (err) setErrorMsg(isHiRef.current ? 'आवाज़ साफ़ नहीं आई। माइक्रोफ़ोन दबाकर फिर कोशिश करें।' : 'I could not hear clearly. Tap the microphone to try again.');
          else if (next === 'listening') setErrorMsg(null);
        },
        onInterimTranscript: (t) => setInterimText(t),
        onFinalTranscript: (text, ctx, turns) => {
          if (ctx.sessionId !== sessionIdRef.current || ctx.language !== langTagRef.current || ctx.step !== makeContext(stageRef.current).step || ctx.role !== makeContext(stageRef.current).role) {
            return;
          }
          handleSegmentRef.current(text, 'voice',turns);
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

    if (!caps.canUseRecognition) {
      setUnavailableReason(caps.unavailableReason ?? 'unsupported_browser');
      setSpokenNotice(caps.isFirefox ? (isHi ? 'Firefox में आवाज़ पहचान बंद रहती है।' : 'Firefox disables speech recognition by default.') : (isHi ? 'माइक्रोफ़ोन की जाँच हो रही है।' : 'Checking microphone availability.'));
    } else {
      setSpokenNotice(isHi ? 'तैयार हो रहा है…' : 'Getting ready…');
    }

    const statusAbort = new AbortController();
    let warmTimer: ReturnType<typeof setTimeout> | undefined;
    let warmShown = false;
    const readStatus = (): void => { void getInterpreterStatus(statusAbort.signal).then(({ mode, speech, tts, warming }) => {
      if (statusAbort.signal.aborted || consentStartedRef.current || stageRef.current !== 'START') return;
      // Local models may still be downloading: keep checking until they answer, so the
      // person gets the full conversation AI as soon as it is ready without reloading.
      if (warming && mode === 'basic') { warmTimer = setTimeout(readStatus, 5000); if (warmShown) return; warmShown = true; }
      if (tts) ctrl.enableServerSpeech();
      const recording = mode !== 'basic' && !!speech && ctrl.enableTranscription();
      setRecordedSpeech(recording);
      if (recording) setUnavailableReason(null);
      modeRef.current = mode;
      setInterpreterMode(mode);
      initialDisclosureRef.current={mode,recording,speech};
      const disclosure=buildDisclosure(ctrl,mode,recording,speech);
      setSpokenNotice(disclosure);
      setStatusReady(true);
      ctrl.speak(disclosure,langTagRef.current,speedRef.current);
    }); };
    readStatus();
    return () => {
      statusAbort.abort();
      if (warmTimer) clearTimeout(warmTimer);
      analysisRef.current?.abort();
      if(guidedTimerRef.current)clearTimeout(guidedTimerRef.current);
      discussionRef.current = [];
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
    analysisRef.current?.abort();
    analysisRef.current = null;
    setIsAnalyzing(false);
    setIsFinishing(false);
    finishingRef.current = false;
    setAnalysisFailed(false);
    voiceCtrlRef.current?.invalidateContext();
    setLastHeardText('');
    setInterimText('');
    if (stageRef.current === 'START') {
      consentStartedRef.current=false;
      setBorrowerConsent(false);
      setLenderConsent(false);
      const config=initialDisclosureRef.current;
      const ctrl=voiceCtrlRef.current;
      if(config&&ctrl){const msg=buildDisclosure(ctrl,config.mode,config.recording,config.speech);setSpokenNotice(msg);ctrl.speak(msg,langTagRef.current,speedRef.current);}
      return;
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
        durationDays: u.terms.durationDays,
      });
      return {
        fin,
        lenderName: u.parties.lenderName,
        borrowerName: u.parties.borrowerName,
        principalPaise: u.terms.principalPaise,
        durationMonths: u.terms.durationMonths,
        durationDays: u.terms.durationDays,
      };
    } catch {
      return null;
    }
  })();

  // Speech recognition can mishear names, and names go into the signed record: allow a typed fix.
  const applyNameCorrection = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const lender = normalizeAndValidateName(String((form.elements.namedItem('lenderName') as HTMLInputElement).value));
    const borrower = normalizeAndValidateName(String((form.elements.namedItem('borrowerName') as HTMLInputElement).value));
    if (!lender.valid || !borrower.valid) {
      setErrorMsg(isHiRef.current ? 'नाम 1 से 40 अक्षरों का होना चाहिए।' : 'Each name must be 1 to 40 characters.');
      return;
    }
    if (lender.normalized.toLowerCase() === borrower.normalized.toLowerCase()) {
      setErrorMsg(isHiRef.current ? 'दोनों के नाम अलग होने चाहिए।' : 'The two names must be different.');
      return;
    }
    const cur = understandingRef.current;
    const nextU = { ...cur, parties: { ...cur.parties, lenderName: lender.normalized, borrowerName: borrower.normalized } };
    understandingRef.current = nextU;
    setUnderstanding(nextU);
    borrowerConfAtRef.current = null;
    setBorrowerConfAt(null);
    borrowerConfirmationTextRef.current = undefined;
    answersRef.current = [];
    compResultRef.current = 'skipped';
    setComprehensionResult('skipped');
    setComprehensionAttempts(0);
    setErrorMsg(null);
    advanceAfterUnderstanding(nextU); // re-reads the summary aloud with the corrected names
  };
  const askForCorrection = () => {
    borrowerConfAtRef.current=null;
    setBorrowerConfAt(null);
    borrowerConfirmationTextRef.current=undefined;
    answersRef.current=[];
    compResultRef.current='skipped';
    setComprehensionResult('skipped');
    setComprehensionAttempts(0);
    correctionRef.current = true;
    setStage('CLARIFY');
    const msg=isHiRef.current?'कौन सी बात गलत है? सही बात बताइए।':'Which part is wrong? Please tell me the correct detail.';
    speakPromptAndListen(msg,'CLARIFY',true);
  };
  const sameTerms=(a:ConversationUnderstanding,b:ConversationUnderstanding)=>{
    const keys=['principalPaise','fixedRepaymentPaise','rateBps','ratePeriod','method','durationMonths','durationDays'] as const;
    return a.parties.lenderName===b.parties.lenderName&&a.parties.borrowerName===b.parties.borrowerName&&a.disbursementStatus===b.disbursementStatus&&keys.every(k=>a.terms[k]===b.terms[k]);
  };

  const advanceAfterUnderstanding = (nextU: ConversationUnderstanding) => {
    if(currencyPendingRef.current || guidedPermissionRef.current)return;
    if (nextU.semanticIssue) {
      setStage('CLARIFY');
      setErrorMsg(null);
      const msg=isHiRef.current?'आपकी एक शर्त इस वचन में दर्ज नहीं हो सकती। पूरे महीनों के बाद एक भुगतान, या बिना अलग प्रतिशत ब्याज के निश्चित दिनों की अवधि दर्ज हो सकती है। अगर यही आपका समझौता है, तो साफ़ बताइए; नहीं तो बाहर निकलें।':'One condition cannot be recorded by this version. It supports a single repayment after whole months, or exact days for a fixed total or zero-interest loan. Do not change your agreement just for Vachan. If that is not your arrangement, exit without signing.';
      speakPromptAndListen(msg, 'CLARIFY', true);
      return;
    }
    const q = getNextClarificationQuestion(nextU, isHiRef.current ? 'hi' : 'en');
    if (!q && nextU.lastError) {
      setStage('CLARIFY');
      setErrorMsg(isHiRef.current ? 'कृपया बदलाव फिर से बताइए।' : 'Please repeat the correction.');
      speakPromptAndListen(isHiRef.current ? 'कृपया बदलाव फिर से बताइए।' : 'Please repeat the correction, or say the agreed terms again.', 'CLARIFY', true);
      return;
    }
    if (q) {
      setStage('CLARIFY');
      const question = modeRef.current !== 'basic' && q.target === 'parties' ? (isHiRef.current ? 'पैसा कौन दे रहा है? उनका नाम बताइए।' : 'Who is giving the money? Please tell me their name.') : modeRef.current !== 'basic' && q.target === 'disbursement' ? (isHiRef.current ? `क्या ${nextU.parties.borrowerName} को पूरा पैसा मिल चुका है?` : `Has ${nextU.parties.borrowerName} received the money in full?`) : modeRef.current !== 'basic' && q.target === 'durationMonths' && nextU.terms.rateBps===0 ? (isHiRef.current ? 'पैसा कब लौटाना है? दिन, हफ्ते या महीने बताइए।' : 'When will the money be returned? Tell me the number of days, weeks, or months.') : q.text;
      const clarifiedQuestion=q.target==='durationMonths' && nextU.durationHint==='end_of_week' ? (isHiRef.current?'आपने हफ्ते के अंत तक कहा। पूरा पैसा मिलने के कितने दिन बाद लौटाना है?':'You said by the end of the week. How many days after receiving the money should it be returned?') : question;
      const spoken = nextU.lastError ? `${isHiRef.current ? 'मैं ठीक से समझ नहीं पाया।' : 'I did not catch that.'} ${clarifiedQuestion}` : clarifiedQuestion;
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
        durationDays: nextU.terms.durationDays,
      });
      const summary = buildSpokenAgreementSummary({
        lang: isHiRef.current ? 'hi' : 'en',
        compact: modeRef.current !== 'basic',
        lenderName: nextU.parties.lenderName!,
        borrowerName: nextU.parties.borrowerName!,
        principalPaise: nextU.terms.principalPaise!,
        totalPaise: fin.totalPaise,
        fixedRepaymentPaise: nextU.terms.fixedRepaymentPaise,
        rateBps: nextU.terms.rateBps!,
        ratePeriod: nextU.terms.ratePeriod!,
        method: nextU.terms.method!,
        durationMonths: nextU.terms.durationMonths!,
        durationDays: nextU.terms.durationDays,
        disbursementStatus: nextU.disbursementStatus!,
      });
      setStage('REVIEW');
      if (modeRef.current === 'basic') {
        speakPromptAndListen(summary, 'REVIEW', true, false);
      } else {
        // The review is the borrower's first explicit confirmation, not a
        // preliminary approval followed by a separate identity screen.
        const lang = isHiRef.current ? 'hi' : 'en';
        const terms = summary.replace(/(?:Is this information correct\?|क्या यह सारी जानकारी सही है\?)$/u, '').trim();
        const prompt = lang === 'hi'
          ? `फ़ोन ${nextU.parties.borrowerName} को दें। ${terms} ${nextU.parties.borrowerName}, क्या आप सहमत हैं? हाँ या नहीं बोलें।`
          : `Pass the phone to ${nextU.parties.borrowerName}. ${terms} ${nextU.parties.borrowerName}, do you agree? Say yes or no.`;
        speakPromptAndListen(prompt, 'REVIEW', true, false);
      }
      } catch {
        const next = { ...nextU, repaymentUnresolved: true };
        understandingRef.current = next;
        setUnderstanding(next);
        setStage('CLARIFY');
        speakPromptAndListen(isHiRef.current ? 'कुल वापसी की रकम फिर से बताइए।' : 'Please tell me the total amount to return again.', 'CLARIFY', true);
      }
    }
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
    if (sealedOnceRef.current || currencyPendingRef.current || guidedPermissionRef.current) return;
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
      discussionRef.current = [];
      setSealedPkg(sealed.pkg);
      setStage('SEALED');
      const doneMsg = isHiRef.current
        ? 'आपका वचन तैयार है। दोनों लोग अपने पास एक प्रति रखें। नीचे वाला डाउनलोड बटन दबाएँ।'
        : 'Your agreement is signed and sealed. Tap Download to save a copy for each of you.';
      setSpokenNotice(doneMsg);
      voiceCtrlRef.current?.speak(doneMsg, langTagRef.current, speedRef.current);
    } else {
      setErrorMsg(sealed.error);
    }
  };

  const acceptBorrower = (via: 'voice' | 'tap' | 'typed', text?: string) => {
    const u = understandingRef.current;
    if (!u.parties.borrowerName || !u.parties.lenderName || getNextClarificationQuestion(u,isHiRef.current?'hi':'en') || u.semanticIssue || u.lastError) return;
    const at = new Date().toISOString();
    borrowerConfAtRef.current = at;
    borrowerConfViaRef.current = via;
    setBorrowerConfAt(at);
    setBorrowerConfVia(via);
    borrowerConfirmationTextRef.current = text;
    if (modeRef.current === 'basic') {
      setStage('HANDOFF_LENDER');
      speakPromptAndListen(isHiRef.current ? `अब फ़ोन ${u.parties.lenderName} को दें।` : `Please pass the phone to ${u.parties.lenderName}.`, 'HANDOFF_LENDER', false);
      return;
    }
    const fin = calculateFinance({
      principalPaise:u.terms.principalPaise!,fixedRepaymentPaise:u.terms.fixedRepaymentPaise,
      rateBps:u.terms.rateBps!,ratePeriod:u.terms.ratePeriod!,method:u.terms.method!,
      durationMonths:u.terms.durationMonths!,durationDays:u.terms.durationDays,
    });
    const terms = buildSpokenAgreementSummary({
      lang:isHiRef.current?'hi':'en',compact:true,lenderName:u.parties.lenderName,borrowerName:u.parties.borrowerName,
      principalPaise:u.terms.principalPaise!,totalPaise:fin.totalPaise,fixedRepaymentPaise:u.terms.fixedRepaymentPaise,
      rateBps:u.terms.rateBps!,ratePeriod:u.terms.ratePeriod!,method:u.terms.method!,
      durationMonths:u.terms.durationMonths!,durationDays:u.terms.durationDays,disbursementStatus:u.disbursementStatus!,
    }).replace(/(?:Is this information correct\?|क्या यह सारी जानकारी सही है\?)$/u,'').trim();
    setStage('CONFIRM_LENDER');
    speakPromptAndListen(isHiRef.current
      ? `अब फ़ोन ${u.parties.lenderName} को दें। ${terms} ${u.parties.lenderName}, क्या आप सहमत हैं? हाँ या नहीं बोलें।`
      : `Pass the phone to ${u.parties.lenderName}. ${terms} ${u.parties.lenderName}, do you agree? Say yes or no.`, 'CONFIRM_LENDER', true, false);
  };

  // Every model call uses the full discussion, including the actual preceding
  // questions. No per-utterance regex parsing in model mode.
  // An unavailable general model must not trap the user. Guided recovery
  // explicitly starts a simple agreement from spoken answers, not guessed facts
  // from an incompletely understood transcript. Prior transcript is retained.
  const startGuided = (proposal: ConversationUnderstanding | null = null) => {
    if (!proposal || currencyPendingRef.current || correctionRef.current || understandingRef.current.semanticIssue || understandingRef.current.pendingConflict || understandingRef.current.repaymentUnresolved) return;
    analysisRef.current?.abort();
    analysisRef.current=null;
    if(guidedTimerRef.current)clearTimeout(guidedTimerRef.current);
    setOfferGuided(false);
    setIsAnalyzing(false);
    setAnalysisFailed(false);
    setErrorMsg(null);
    guidedPermissionRef.current=true;
    guidedProposalRef.current=proposal;
    setStage('CLARIFY');
    const lang=isHiRef.current?'hi':'en';
    const loan=proposal?.terms.principalPaise, total=proposal?.terms.fixedRepaymentPaise;
    const term=proposal?.terms.durationDays!==undefined ? (lang==='hi'?` ${proposal.terms.durationDays} दिन बाद`:` after ${proposal.terms.durationDays} days`) : '';
    const prompt=loan!==undefined && total!==undefined
      ? (isHiRef.current ? `मैंने ${amountToWords(loan,lang)} उधार और कुल ${amountToWords(total,lang)} एक बार में${term} वापस सुना। क्या यही तय है, बिना दूसरी शर्तों के?` : `I heard ${amountToWords(loan,lang)} lent and ${amountToWords(total,lang)} returned once${term}. Is that right, with no other conditions?`)
      : (isHiRef.current?'क्या तय रकम एक बार में लौटानी है, बिना दूसरी शर्तों के?':'Is this a loan with one fixed repayment and no other conditions?');
    speakPromptAndListen(prompt+(isHiRef.current?' हाँ या नहीं।':' Say yes or no.'),'CLARIFY',true);
  };
  const analyzeDiscussion = (afterCurrencyConfirmation = false) => {
    if (modeRef.current === 'basic' || analysisRef.current) return;
    if (!discussionRef.current.length) {
      advanceAfterUnderstanding(createEmptyUnderstanding());
      return;
    }
    if (discussionRef.current.slice(currencyConfirmedThroughRef.current).some(t=>hasForeignCurrency(t.text))) {
      currencyPendingRef.current=true;
      setStage('CLARIFY');
      speakPromptAndListen(isHiRef.current?'मैं सिर्फ़ भारतीय रुपये दर्ज करता हूँ। क्या सारी रकम भारतीय रुपये में है?':'I only record Indian rupees. Were all the amounts you mentioned in Indian rupees?', 'CLARIFY', true);
      return;
    }
    const initialCurrencyClarification=afterCurrencyConfirmation && discussionRef.current.filter(t=>t.question).length===1 && Object.keys(understandingRef.current.terms).length===0 && !understandingRef.current.parties.lenderName && !understandingRef.current.parties.borrowerName;
    if((stageRef.current==='LISTEN' || initialCurrencyClarification) && !correctionRef.current){
      const quick=tryPlainFixedExchange(initialCurrencyClarification?discussionRef.current.filter(t=>!t.question):discussionRef.current,initialCurrencyClarification);
      if(quick){
        quick.segments=discussionRef.current.map(t=>t.text);
        understandingRef.current=quick;
        setUnderstanding(quick);
        advanceAfterUnderstanding(quick);
        return;
      }
    }
    if(stageRef.current==='LISTEN' && !guidedDeclinedRef.current && !correctionRef.current){
      const proposal=proposeFixedAmounts(discussionRef.current) ?? proposeUncertainFixedExchange(discussionRef.current);
      if(proposal){startGuided(proposal);return;}
    }
    voiceCtrlRef.current?.invalidateContext();
    const controller = new AbortController();
    analysisRef.current = controller;
    const currentLanguage = langTagRef.current;
    const currentStage = stageRef.current;
    const snapshot = discussionRef.current.map(t => ({ ...t }));
    setIsAnalyzing(true);
    setOfferGuided(false);
    if(guidedTimerRef.current)clearTimeout(guidedTimerRef.current);
    guidedTimerRef.current=setTimeout(()=>{if(analysisRef.current===controller&&!correctionRef.current&&!understandingRef.current.semanticIssue)setOfferGuided(!!(proposeFixedAmounts(snapshot) ?? proposeUncertainFixedExchange(snapshot)));},8000);
    setAnalysisFailed(false);
    setErrorMsg(null);
    setInterimText('');
    setSpokenNotice(isHiRef.current ? 'आपकी बात समझ रहा हूँ…' : 'Understanding your conversation…');
    voiceCtrlRef.current?.speak(isHiRef.current?'मैं आपकी बात समझ रहा हूँ।':'I am checking what you agreed to.',langTagRef.current,speedRef.current);
    void interpretDiscussion(snapshot, isHiRef.current ? 'hi' : 'en', controller.signal) .then(proposal => {
      if (controller.signal.aborted || analysisRef.current !== controller || langTagRef.current !== currentLanguage || stageRef.current !== currentStage) return;
      const next = currentStage==='CLARIFY' && !correctionRef.current && !understandingRef.current.semanticIssue ? retainClarifiedFacts(understandingRef.current,proposal) : proposal;
      analysisRef.current = null;
      if(guidedTimerRef.current)clearTimeout(guidedTimerRef.current);
      setOfferGuided(false);
      setIsAnalyzing(false);
      if(correctionRef.current && sameTerms(understandingRef.current,next) && !next.semanticIssue && !next.pendingConflict && !next.repaymentUnresolved){askForCorrection();return;}
      correctionRef.current=false;
      understandingRef.current = next;
      setUnderstanding(next);
      advanceAfterUnderstanding(next);
    }).catch((err:unknown) => {
      if (controller.signal.aborted || analysisRef.current !== controller) return;
      analysisRef.current = null;
      if(guidedTimerRef.current)clearTimeout(guidedTimerRef.current);
      setOfferGuided(!correctionRef.current&&!understandingRef.current.semanticIssue&&!!(proposeFixedAmounts(snapshot) ?? proposeUncertainFixedExchange(snapshot)));
      setIsAnalyzing(false);
      setAnalysisFailed(true);
      const invalid=err instanceof Error&&err.message==='interpretation_invalid';
      const msg = invalid ? (isHiRef.current?'मैं आपकी बात ठीक से समझ नहीं पाया। आपकी बातचीत यहीं है। फिर कोशिश करें।':'I could not understand the discussion reliably. Your conversation is still here. Try again.') : (isHiRef.current ? 'अभी बात समझने वाली सेवा नहीं चली। आपकी बात यहीं है। फिर कोशिश करें।' : 'The conversation service did not respond. Your discussion is still here. Please try again.');
      setErrorMsg(msg);
      setSpokenNotice(msg);
      voiceCtrlRef.current?.speak(msg, langTagRef.current, speedRef.current);
    });
  };
  retryRef.current = analyzeDiscussion;

  const finishDiscussion = () => {
    const ctrl = voiceCtrlRef.current;
    if (!ctrl || finishingRef.current || analysisRef.current) return;
    finishingRef.current = true;
    setIsFinishing(true);
    ctrl.finishListening(ok => {
      finishingRef.current = false;
      setIsFinishing(false);
      if (stageRef.current !== 'LISTEN') return;
      if (!ok) {
        setErrorMsg(isHiRef.current ? 'आखिरी बात साफ़ नहीं आई। फिर बोलें।' : 'I missed the last part. Please say it again.');
        setIsPaused(true);
        return;
      }
      if (modeRef.current !== 'basic' && discussionRef.current.length === 0) {
        setErrorMsg(isHiRef.current ? 'अभी तक कुछ सुनाई नहीं दिया। पहले बात करें, फिर "बात पूरी हुई" दबाएँ।' : 'I have not heard anything yet. Talk first, then press Done talking.');
        isPausedRef.current = true;
        setIsPaused(true);
        return;
      }
      isPausedRef.current=false;
      setIsPaused(false);
      if (modeRef.current !== 'basic') analyzeDiscussion();
      else {
        // Basic mode must recognize the same fully understood, bounded exchange
        // as AI mode. Use the entire transcript, not isolated ASR fragments.
        const previous = understandingRef.current;
        const quick = tryPlainFixedExchange(previous.segments.map(text => ({ text })));
        const candidate = !quick && !previous.pendingConflict && !previous.semanticIssue && !previous.repaymentUnresolved ? proposeUncertainFixedExchange(previous.segments.map(text => ({ text }))) : null;
        if(candidate){startGuided(candidate);return;}
        const next = quick ?? previous;
        understandingRef.current = next;
        setUnderstanding(next);
        advanceAfterUnderstanding(next);
      }
    });
  };

  const handleSpokenSegment = (text: string, via: 'voice' | 'typed' = 'voice', turns?:DiscussionTurn[]) => {
    setErrorMsg(null);
    setLastHeardText(text);
    const curStage = stageRef.current;
    if (analysisRef.current || sealedOnceRef.current) return;
    if (curStage === 'LISTEN' || curStage === 'CLARIFY' || curStage === 'REVIEW') inputsRef.current[via] = true;
    if(guidedPermissionRef.current){
      const intent=interpretConsent(text).intent;
      if(intent==='yes'){
        guidedPermissionRef.current=false;
        guidedRef.current=true;
        const candidate=guidedProposalRef.current;
        if(!candidate){guidedRef.current=false;advanceAfterUnderstanding(understandingRef.current);return;}
        const next=retainClarifiedFacts(understandingRef.current,candidate);
        guidedProposalRef.current=null;
        next.segments=discussionRef.current.length?discussionRef.current.map(t=>t.text):candidate.segments;
        understandingRef.current=next;setUnderstanding(next);
        advanceAfterUnderstanding(next);
      }else if(intent==='no'){
        guidedPermissionRef.current=false;
        guidedDeclinedRef.current=true;
        guidedProposalRef.current=null;
        setAnalysisFailed(true);
        setSpokenNotice(isHiRef.current?'यह समझौता सरल तरीके से दर्ज नहीं हो सकता। फिर कोशिश करें या बाहर निकलें।':'This agreement needs full interpretation. Retry the AI or exit without signing.');
      }else speakPromptAndListen(promptRef.current,'CLARIFY',true);
      return;
    }
    if(currencyPendingRef.current){
      const intent=interpretConsent(text).intent;
      if(intent==='yes' || /^(?:indian rupees|rupees|भारतीय रुपये|रुपये)[.!]?$/iu.test(text.trim())){
        currencyPendingRef.current=false;
        discussionRef.current.push({text,question:promptRef.current});
        currencyConfirmedThroughRef.current=discussionRef.current.length;
        analyzeDiscussion(true);
      }else{
        const msg=intent==='no'?(isHiRef.current?'यह वचन केवल भारतीय रुपये में बन सकता है। अगर रकम रुपये में नहीं है तो बाहर निकलें।':'This app only records Indian rupees. If the loan is in another currency, exit without signing.'):(isHiRef.current?'क्या सभी रकम भारतीय रुपये में हैं? हाँ या नहीं बोलें।':'Are all the amounts in Indian rupees? Say yes or no.');
        speakPromptAndListen(msg,'CLARIFY',true);
      }
      return;
    }
    if(curStage==='REVIEW' && interpretConsent(text).intent==='no'){
      if(modeRef.current!=='basic')discussionRef.current.push({text,question:promptRef.current});
      askForCorrection();return;
    }

    if (modeRef.current !== 'basic' && (curStage === 'LISTEN' || curStage === 'CLARIFY' || curStage === 'REVIEW' && interpretConsent(text).intent !== 'yes')) {
      if(curStage==='LISTEN'&&turns?.length){
        const recording=++recordingNumberRef.current;
        setSpeakerCount(new Set(turns.map(t=>t.speaker).filter(Boolean)).size);
        discussionRef.current.push(...turns.map(t=>({text:t.text,...(t.speaker&&/^speaker-\d+$/u.test(t.speaker)?{speaker:'recording-'+recording+':'+t.speaker}:{})})));
      }else discussionRef.current.push({ text, ...(curStage !== 'LISTEN' && promptRef.current ? { question: promptRef.current } : {}) });
      if(curStage!=='LISTEN' && hasForeignCurrency(text)){analyzeDiscussion();return;}
      if (curStage === 'CLARIFY' && !correctionRef.current) {
        const q = getNextClarificationQuestion(understandingRef.current, isHiRef.current ? 'hi' : 'en');
        const direct = applyDirectAnswer(understandingRef.current,q?.target,text);
        if (direct) {
          understandingRef.current = direct;
          setUnderstanding(direct);
          advanceAfterUnderstanding(direct);
          return;
        }
      }
      if (curStage !== 'LISTEN') {
        if(guidedRef.current&&!correctionRef.current){
          if(getNextClarificationQuestion(understandingRef.current,language)?.target==='durationMonths' && /^\s*\d+\s*[.!]?\s*$/u.test(text)){
            speakPromptAndListen(isHiRef.current?'दिन या महीने? संख्या के साथ इकाई बताइए।':'Days, weeks, or months? Say the number and the unit.','CLARIFY',true);return;
          }
          const msg=isHiRef.current?'कृपया सिर्फ़ पूछी गई जानकारी बताइए।':'Please answer just that question. ';
          speakPromptAndListen(msg+promptRef.current.replace(/^(?:Please answer just that question\. )+/u,''),'CLARIFY',true);
        }else analyzeDiscussion();
      }
      return;
    }

    if (curStage === 'LISTEN') {
      const nextU = processConversationSegment(understandingRef.current, text);
      understandingRef.current = nextU;
      setUnderstanding(nextU);
      if (nextU.lastError) {
        setErrorMsg(isHiRef.current ? 'मैं ठीक से समझ नहीं पाया।' : 'I did not catch that. Please repeat the relevant detail.');
      }
      return;
    }

    if (curStage === 'CLARIFY') {
      const q = getNextClarificationQuestion(
        understandingRef.current,
        isHiRef.current ? 'hi' : 'en'
      );
      const nextU = processConversationSegment(understandingRef.current, text, q?.target);
      if(correctionRef.current && sameTerms(understandingRef.current,nextU) && !nextU.pendingConflict){askForCorrection();return;}
      correctionRef.current=false;
      understandingRef.current = nextU;
      setUnderstanding(nextU);
      advanceAfterUnderstanding(nextU);
      return;
    }

    if (curStage === 'REVIEW') {
      const consent = interpretConsent(text);
      if (consent.intent === 'yes') {
        if (modeRef.current !== 'basic') {acceptBorrower(via,text);return;}
        setStage('HANDOFF_BORROWER');
        const msg = isHiRef.current
          ? `अब फ़ोन ${understandingRef.current.parties.borrowerName} को दें।`
          : `Please pass the phone to ${understandingRef.current.parties.borrowerName}.`;
        speakPromptAndListen(msg, 'HANDOFF_BORROWER', false);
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
      if (paise === null && !/extra|additional|अतिरिक्त|ज़्यादा|ज्यादा/i.test(text)) {
        paise = readRepayment(text, false).total ?? null;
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
        durationDays: uNow.terms.durationDays,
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
        acceptBorrower(via,text);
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

  const startListeningNow = () => {
    isPausedRef.current = false;
    setIsPaused(false);
    setStage('LISTEN');
    const prompt = isHi
      ? 'आप दोनों बात करें। मैं सुनूँगा। बात पूरी हो तो नीचे वाला बटन दबाएँ।'
      : 'Talk to each other. I will listen. Press Done talking when you finish.';
    speakPromptAndListen(prompt, 'LISTEN', true, true);
  };

  // Auto-start as soon as BOTH participants tap agree (2 taps total, zero extra Start button!)
  const handleConsentTap = (who: 'borrower' | 'lender') => {
    if (!statusReady) return;
    consentStartedRef.current = true;
    const nextB = who === 'borrower' ? !borrowerConsent : borrowerConsent;
    const nextL = who === 'lender' ? !lenderConsent : lenderConsent;
    setBorrowerConsent(nextB);
    setLenderConsent(nextL);
    if (nextB && nextL && !unavailableReason) {
      startListeningNow();
    }
  };

  const handleCentralOrbTap = () => {
    if (analysisRef.current || analysisFailed || finishingRef.current || !statusReady) return;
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
      const ctrl = voiceCtrlRef.current;
      if (!ctrl) return;
      if (orbState === 'thinking') return;
      if(orbState==='speaking'){interruptSpeech();return;}
      if (isPaused || orbState !== 'listening') {
        isPausedRef.current = false;
        setIsPaused(false);
        setErrorMsg(null);
        ctrl.startListening(makeContext('LISTEN'), { continuous: true });
      } else {
        isPausedRef.current = true;
        setIsPaused(true);
        finishingRef.current = true;
        setIsFinishing(true);
        ctrl.finishListening(ok => {
          finishingRef.current = false;
          setIsFinishing(false);
          if (!ok) setErrorMsg(isHiRef.current ? 'फिर बोलें।' : 'I missed the last part. Please repeat it.');
        });
      }
      return;
    }
    voiceCtrlRef.current?.handleOrbTap(makeContext(stage));
  };

  const interruptSpeech = () => {
    const ctrl = voiceCtrlRef.current;
    if (!ctrl || ctrl.getState() !== 'speaking') return;
    ctrl.stopSpeaking();
    if(ctrl.getState()==='listening')return;
    if (!analysisRef.current && !analysisFailed && !isPausedRef.current && ['LISTEN', 'CLARIFY', 'REVIEW', 'COMPREHENSION', 'CONFIRM_BORROWER', 'CONFIRM_LENDER'].includes(stageRef.current)) {
      ctrl.startListening(makeContext(stageRef.current), { continuous: stageRef.current === 'LISTEN' });
    }
  };

  const handleBorrowerHandoffTap = () => {
    setStage('COMPREHENSION');
    const period = repaymentDuration(understanding.terms.durationMonths ?? 1, understanding.terms.durationDays, language);
    const msg = isHi
      ? `${understanding.parties.borrowerName}, अगर आप ${period} बाद लौटाते हैं, तो कुल कितना पैसा लौटाना होगा?`
      : `${understanding.parties.borrowerName}, if you repay after ${period}, how much in total will you return?`;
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
    if (!fallbackInput.trim() || analysisRef.current || analysisFailed || finishingRef.current) return;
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
    if (isAnalyzing || isFinishing) return isHi ? 'समझ रहा है…' : 'Understanding…';
    if (orbState === 'listening') return isHi ? 'सुन रहा है...' : 'Listening...';
    if (orbState === 'speaking') return isHi ? 'बोल रहा है...' : 'Speaking...';
    if (orbState === 'thinking') return isHi ? 'समझ रहा है...' : 'Understanding...';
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
    understoodChips.push(repaymentDuration(understanding.terms.durationMonths, understanding.terms.durationDays, language));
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
            className={`vachan-central-orb state-${isAnalyzing ? 'thinking' : orbState}`}
            disabled={isAnalyzing || analysisFailed || isFinishing || !statusReady}
            onClick={handleCentralOrbTap}
            aria-label={orbStatusLabel}
          >
            <span aria-hidden="true">
              {orbState === 'listening'
                ? '●'
                : orbState === 'speaking'
                  ? '◉'
                  : orbState === 'unavailable'
                    ? '⊘'
                    : '🎤'}
            </span>
          </button>
          <span className="vachan-orb-status">{orbStatusLabel}</span>
        </div>

        <h2 className="vachan-central-prompt">{spokenNotice}</h2>
        {stage === 'START' && !statusReady && <p className="vachan-subtext">{isHi ? 'तैयार हो रहा है…' : 'Getting ready…'}</p>}
        {stage === 'START' && statusReady && <p className="vachan-subtext">{interpreterMode === 'remote' ? (isHi ? 'बातचीत एआई सेवा' : 'Conversation AI · online') : interpreterMode === 'local' ? (isHi ? 'स्थानीय बातचीत एआई' : 'Conversation AI · local model') : (isHi ? 'सीमित बातचीत पहचान' : 'Basic speech mode · limited understanding')}</p>}
        {stage === 'START' && statusReady && recordedSpeech && <p className="vachan-subtext">{isHi ? 'बातचीत की रिकॉर्डिंग से आवाज़ पहचानी जाएगी।' : 'Conversation audio will be transcribed when you finish.'}</p>}
        {offerGuided && !guidedPermissionRef.current && <button type="button" className="vachan-secondary-btn" onClick={()=>startGuided(proposeFixedAmounts(discussionRef.current) ?? proposeUncertainFixedExchange(discussionRef.current))}>{isHi?'छोटे सवालों से जारी रखें':'Continue with short questions'}</button>}
        {stage==='CLARIFY' && (guidedPermissionRef.current || currencyPendingRef.current || (!correctionRef.current && !understanding.semanticIssue && getNextClarificationQuestion(understanding,language)?.target==='disbursement')) && !isAnalyzing && !analysisFailed && (
          <div className="vachan-secondary-row">
            <button type="button" className="vachan-primary-btn" onClick={()=>handleSpokenSegment(isHi?'हाँ':'yes','typed')}>{isHi?'हाँ':'Yes'}</button>
            <button type="button" className="vachan-secondary-btn" onClick={()=>handleSpokenSegment(isHi?'नहीं':'no','typed')}>{isHi?'नहीं':'No'}</button>
          </div>
        )}
        {analysisFailed && <button type="button" className="vachan-primary-btn" onClick={() => retryRef.current()}>{isHi ? 'फिर कोशिश करें' : 'Try again'}</button>}

        {speakerCount>0&&stage!=='START'&&<p className="vachan-subtext">{isHi?`इस रिकॉर्डिंग में ${speakerCount} अनुमानित आवाज़ें`:`${speakerCount} estimated voice groups in the latest recording`}</p>}
        {lastHeardText && stage !== 'START' && (
          <p className="vachan-subtext" aria-live="polite">
            {isHi ? 'सुना/दर्ज किया:' : 'Heard:'} “{lastHeardText.length > 180 ? `${lastHeardText.slice(0, 180)}…` : lastHeardText}”
          </p>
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

        {stage === 'START' && statusReady && !unavailableReason && (
          <div className="vachan-consent-checks">
            <button
              type="button"
              className={`vachan-check-btn ${borrowerConsent ? 'checked' : ''}`}
              aria-pressed={borrowerConsent}
              onClick={() => handleConsentTap('borrower')}
            >
              <span>{borrowerConsent ? '✓' : '○'}</span>
              <span>{isHi ? 'उधार लेने वाला सहमत है' : 'Borrower agrees'}</span>
            </button>
            <button
              type="button"
              className={`vachan-check-btn ${lenderConsent ? 'checked' : ''}`}
              aria-pressed={lenderConsent}
              onClick={() => handleConsentTap('lender')}
            >
              <span>{lenderConsent ? '✓' : '○'}</span>
              <span>{isHi ? 'उधार देने वाला सहमत है' : 'Lender agrees'}</span>
            </button>
          </div>
        )}

        {stage === 'LISTEN' && !isAnalyzing && !analysisFailed && !isFinishing && (
          <div className="vachan-secondary-row">
            <button
              type="button"
              className="vachan-primary-btn"
              disabled={orbState === 'speaking' || orbState === 'thinking'}
              onClick={finishDiscussion}
            >
              {isHi ? 'बात पूरी हुई →' : 'Done talking →'}
            </button>
            <button type="button" className="vachan-secondary-btn" onClick={handleCentralOrbTap}>
              {isPaused ? (isHi ? 'फिर सुनें' : 'Resume') : isHi ? 'रोकें' : 'Pause'}
            </button>
          </div>
        )}

        {recordedSpeech && ['CLARIFY', 'REVIEW', 'COMPREHENSION', 'CONFIRM_BORROWER', 'CONFIRM_LENDER'].includes(stage) && orbState === 'listening' && !isAnalyzing && !isFinishing && (
          <button type="button" className="vachan-primary-btn" onClick={() => voiceCtrlRef.current?.finishListening(ok => { if (!ok) setErrorMsg(isHi ? 'फिर बोलें।' : 'I could not hear that. Please try again.'); })}>
            {isHi ? 'बात पूरी हुई' : 'Done speaking'}
          </button>
        )}
        {stage === 'CLARIFY' && correctionRef.current && !isAnalyzing && !analysisFailed && !understanding.semanticIssue && <button type="button" className="vachan-secondary-btn" disabled={orbState==='thinking'} onClick={()=>{correctionRef.current=false;advanceAfterUnderstanding(understandingRef.current);}}>{isHi?'पहले वाली बात सही है':'Keep previous terms'}</button>}
        {stage === 'CLARIFY' && !isAnalyzing && !analysisFailed && understanding.pendingConflict && (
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

        {stage === 'REVIEW' && !isAnalyzing && !analysisFailed && computedSummary && (
          <div className="vachan-step-actions">
            <p className="vachan-total-highlight">
              {formatINR(computedSummary.fin.totalPaise)}
            </p>
            <button
              type="button"
              className="vachan-primary-btn"
              disabled={orbState === 'thinking'}
              onClick={() => {
                if (modeRef.current !== 'basic') {acceptBorrower('tap');return;}
                setStage('HANDOFF_BORROWER');
                const msg = isHi
                  ? `अब फ़ोन ${computedSummary.borrowerName} को दें।`
                  : `Please pass the phone to ${computedSummary.borrowerName}.`;
                speakPromptAndListen(msg, 'HANDOFF_BORROWER', false);
              }}
            >
              {interpreterMode === 'basic' ? (isHi ? 'हाँ, सही है →' : 'Yes, correct →') : (isHi ? `मैं ${computedSummary.borrowerName} हूँ — सहमत हूँ` : `I am ${computedSummary.borrowerName} — I agree`)}
            </button>
            {interpreterMode !== 'basic' && <button type="button" className="vachan-secondary-btn" disabled={orbState==='thinking'} onClick={handleBorrowerHandoffTap}>{isHi?'वापसी की रकम की जाँच करें':'Check the repayment amount'}</button>}
            <button type="button" className="vachan-secondary-btn" disabled={orbState==='thinking'} onClick={askForCorrection}>{isHi?'कुछ गलत है':'Something is wrong'}</button>
            <details className="vachan-name-fix">
              <summary>{isHi ? 'नाम ठीक करें' : 'Fix names'}</summary>
              <form onSubmit={applyNameCorrection} key={`${computedSummary.lenderName}|${computedSummary.borrowerName}`}>
                <label className="vachan-field-label"><span>{isHi ? 'देने वाले का नाम' : 'Lender name'}</span><input className="vachan-input" name="lenderName" type="text" maxLength={80} defaultValue={computedSummary.lenderName} autoComplete="off" /></label>
                <label className="vachan-field-label"><span>{isHi ? 'लेने वाले का नाम' : 'Borrower name'}</span><input className="vachan-input" name="borrowerName" type="text" maxLength={80} defaultValue={computedSummary.borrowerName} autoComplete="off" /></label>
                <button type="submit" className="vachan-secondary-btn">{isHi ? 'नाम बदलें' : 'Update names'}</button>
              </form>
            </details>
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
            disabled={orbState === 'thinking'}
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
              disabled={orbState === 'thinking'}
              onClick={() => {
                acceptBorrower('tap');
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
              disabled={orbState === 'thinking'}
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
              {interpreterMode === 'basic' ? (isHi ? 'सहमत हूँ' : 'Agree') : (isHi ? `मैं ${understanding.parties.lenderName} हूँ — सहमत हूँ` : `I am ${understanding.parties.lenderName} — I agree`)}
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
          disabled={isAnalyzing || analysisFailed || isFinishing || (recordedSpeech && (orbState === 'listening' || orbState === 'thinking'))}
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
        {stage !== 'START' && (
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
            analysisRef.current?.abort();
            analysisRef.current = null;
            discussionRef.current = [];
            voiceCtrlRef.current?.invalidateContext();
            onExitToHome();
          }}
        >
          {isHi ? 'बाहर निकलें' : 'Exit'}
        </button>
      </div>

      {showTypedFallback && stage !== 'START' && !isAnalyzing && !analysisFailed && !isFinishing && (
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
