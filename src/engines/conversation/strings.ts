import { repaymentDuration } from './formatting';
/**
 * Appendix A: Safety-critical strings (English reference + Hindi DRAFT)
 * Hindi strings remain marked pending native-speaker review (U8).
 */

import {
  APPROVED_NOT_RECORDED_EN,
  APPROVED_NOT_RECORDED_HI,
  APPROVED_DISCLAIMER_IDENTITY_EN,
  APPROVED_DISCLAIMER_IDENTITY_HI,
  APPROVED_DISCLAIMER_LEGAL_HI,
  APPROVED_DISCLAIMER_TIME_EN,
  APPROVED_DISCLAIMER_TIME_HI,
} from '../trust/schema';
import type { ComprehensionResultValue, DisbursementStatus } from './types';

export function getAppendixAStrings(lang: 'hi' | 'en') {
  const isHi = lang === 'hi';
  return {
    consent: isHi
      ? 'आवाज़ बोलने के लिए आपके ब्राउज़र की स्पीच सर्विस इस्तेमाल होती है, जो ऑडियो ऑनलाइन प्रोसेस कर सकती है। Vachan आपकी आवाज़ रिकॉर्ड या सेव नहीं करता। आप चाहें तो टाइप भी कर सकते हैं।'
      : "Voice input uses your browser's speech service, which may process audio online. Vachan does not record or save your voice. You can type instead.",
    notRecorded: isHi ? APPROVED_NOT_RECORDED_HI : APPROVED_NOT_RECORDED_EN,
    legal: isHi
      ? APPROVED_DISCLAIMER_LEGAL_HI
      : 'Record of what was said. Names are self-declared, not verified. Not legal advice.',
    identityDisclaimer: isHi ? APPROVED_DISCLAIMER_IDENTITY_HI : APPROVED_DISCLAIMER_IDENTITY_EN,
    timeDisclaimer: isHi ? APPROVED_DISCLAIMER_TIME_HI : APPROVED_DISCLAIMER_TIME_EN,
    realityAssumption: isHi
      ? 'यह उदाहरण मानता है कि पूरा भुगतान अंत में एक बार होगा, कोई अतिरिक्त शुल्क नहीं है और दर स्थिर है।'
      : 'This example assumes one repayment at the end, no extra fees, and a fixed rate.',
    askPeriod: isHi
      ? 'ब्याज हर महीने का है या हर साल का?'
      : 'Is the interest charged every month or every year?',
    askMethod: isHi
      ? 'ब्याज सिर्फ़ मूल रकम पर लगेगा, या ब्याज पर भी ब्याज लगेगा?'
      : 'Is interest charged only on the original amount, or also on the interest?',
    askDuration: isHi ? 'कितने महीनों के लिए?' : 'For how many months?',
    comprehension: (n: number, days?: number) =>
      isHi
        ? `अगर आप ${repaymentDuration(n, days, 'hi')} बाद पैसे लौटाते हैं, तो कुल कितना पैसा लौटाना होगा?`
        : `If you repay after ${repaymentDuration(n, days, 'en')}, how much in total will you return?`,
    askDisbursement: (borrower: string) =>
      isHi
        ? `क्या ${borrower} को पूरा पैसा मिल गया है, या अभी नहीं मिला?`
        : `Has ${borrower} received the money in full, or not yet?`,
    durationStart: (n: number, borrower: string, days?: number) =>
      isHi
        ? `${repaymentDuration(n, days, 'hi')} उस दिन से गिने जाएँगे जिस दिन ${borrower} को पैसा मिलेगा। Vachan वह तारीख़ दर्ज नहीं करता, इसलिए कृपया उसे खुद लिख लें। अगर पैसा अभी नहीं मिला है, तो अवधि अभी शुरू नहीं हुई है।`
        : `The ${repaymentDuration(n, days, 'en')} start on the day ${borrower} receives the money. Vachan does not record that date, so please note it yourselves. If the money has not been received yet, the period has not started.`,
    disbursementStatus: (status: DisbursementStatus) => {
      if (isHi) {
        return status === 'received_in_full'
          ? 'पैसा: पूरा मिल गया।'
          : 'पैसा: अभी नहीं मिला।';
      }
      return status === 'received_in_full'
        ? 'Money: received in full.'
        : 'Money: not yet received.';
    },
    confirmBorrower: (params: {
      name: string;
      principal: string;
      rate: string;
      method: string;
      total: string;
      n: number;
      days?: number;
      borrower: string;
      disbursementStatus: DisbursementStatus;
    }) => {
      const dsText =
        params.disbursementStatus === 'received_in_full'
          ? isHi
            ? 'पैसा: पूरा मिल गया।'
            : 'Money: received in full.'
          : isHi
            ? 'पैसा: अभी नहीं मिला।'
            : 'Money: not yet received.';
      const startText = isHi
        ? `${repaymentDuration(params.n, params.days, 'hi')} उस दिन से गिने जाएँगे जिस दिन ${params.borrower} को पैसा मिलेगा। Vachan वह तारीख़ दर्ज नहीं करता, इसलिए कृपया उसे खुद लिख लें। अगर पैसा अभी नहीं मिला है, तो अवधि अभी शुरू नहीं हुई है।`
        : `The ${repaymentDuration(params.n, params.days, 'en')} start on the day ${params.borrower} receives the money. Vachan does not record that date, so please note it yourselves. If the money has not been received yet, the period has not started.`;
      if (isHi) {
        return `${params.name}, उधार लेने वाले के रूप में: आप ${params.principal} उधार ले रहे हैं, ब्याज ${params.rate}, ${params.method}। आप ${repaymentDuration(params.n, params.days, 'hi')} बाद ${params.total} लौटाएँगे। ${startText} ${dsText} क्या आप इन शर्तों से सहमत हैं?`;
      }
      return `${params.name}, as the borrower: you borrow ${params.principal} at ${params.rate}, ${params.method}. You repay ${params.total} after ${repaymentDuration(params.n, params.days, 'en')}. ${startText} ${dsText} Do you agree to these terms?`;
    },
    confirmLender: (params: {
      name: string;
      principal: string;
      rate: string;
      method: string;
      total: string;
      n: number;
      days?: number;
      borrower: string;
      disbursementStatus: DisbursementStatus;
    }) => {
      const dsText =
        params.disbursementStatus === 'received_in_full'
          ? isHi
            ? 'पैसा: पूरा मिल गया।'
            : 'Money: received in full.'
          : isHi
            ? 'पैसा: अभी नहीं मिला।'
            : 'Money: not yet received.';
      const startText = isHi
        ? `${repaymentDuration(params.n, params.days, 'hi')} उस दिन से गिने जाएँगे जिस दिन ${params.borrower} को पैसा मिलेगा। Vachan वह तारीख़ दर्ज नहीं करता, इसलिए कृपया उसे खुद लिख लें। अगर पैसा अभी नहीं मिला है, तो अवधि अभी शुरू नहीं हुई है।`
        : `The ${repaymentDuration(params.n, params.days, 'en')} start on the day ${params.borrower} receives the money. Vachan does not record that date, so please note it yourselves. If the money has not been received yet, the period has not started.`;
      if (isHi) {
        return `${params.name}, उधार देने वाले के रूप में: आप ${params.principal} उधार दे रहे हैं, ब्याज ${params.rate}, ${params.method}। आपको ${repaymentDuration(params.n, params.days, 'hi')} बाद ${params.total} मिलेंगे। ${startText} ${dsText} क्या आप इन शर्तों से सहमत हैं?`;
      }
      return `${params.name}, as the lender: you lend ${params.principal} at ${params.rate}, ${params.method}. You receive ${params.total} after ${repaymentDuration(params.n, params.days, 'en')}. ${startText} ${dsText} Do you agree to these terms?`;
    },
    comprehensionOutcome: (result: ComprehensionResultValue) => {
      if (result === 'correct') {
        return isHi ? 'सही जवाब दिया।' : 'Answered correctly.';
      }
      if (result === 'incorrect_after_explanation') {
        return isHi
          ? 'सही जवाब नहीं दिया; रकम समझाई गई थी।'
          : 'Did not answer correctly; the amount was explained.';
      }
      return isHi ? 'जाँच छोड़ दी गई।' : 'Check skipped.';
    },
    overflow: isHi
      ? 'यह नतीजा रिकॉर्ड करने के लिए बहुत बड़ा है। कृपया रकम, दर या अवधि बदलें।'
      : 'That result is too large to record. Please change the amount, rate or duration.',
    verifyValidNote: isHi
      ? 'वैध का मतलब है कि फ़ाइल अपनी ही साइनिंग कुंजी से मेल खाती है। नाम खुद बताए गए हैं। फ़िंगरप्रिंट दूसरे पक्ष की कॉपी से मिलाइए।'
      : 'Valid means this file matches its own signing key. Names are self-declared. Compare the fingerprint with the other party’s copy.',
    unsupportedUnit: isHi
      ? 'Vachan अभी महीनों में काम करता है। कृपया समय महीनों में बताइए।'
      : 'Vachan v0.1 works in months. Please tell me the time in months.',
  };
}
