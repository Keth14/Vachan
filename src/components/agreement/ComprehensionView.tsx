import React, { useState } from 'react';
import { parseNumber } from '../../engines/language/numbers';
import {
  formatINR,
  amountToWords,
  exactRupeesToPaise,
} from '../../engines/conversation/formatting';
import { getAppendixAStrings } from '../../engines/conversation/strings';
import type { AgreementState, ConversationAction } from '../../engines/conversation/types';

interface Props {
  state: AgreementState;
  dispatch: React.Dispatch<ConversationAction>;
}

export const ComprehensionView: React.FC<Props> = ({ state, dispatch }) => {
  const lang = state.language === 'hi-IN' ? 'hi' : 'en';
  const isHi = lang === 'hi';
  const appA = getAppendixAStrings(lang);
  const snap = state.reviewSnapshot;

  const [answerText, setAnswerText] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  if (!snap) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    const trimmed = answerText.trim();
    if (!trimmed) {
      setLocalError(isHi ? 'कृपया कुल रकम लिखें या जाँच छोड़ें।' : 'Please enter an amount or choose Skip.');
      return;
    }

    // Try exact structured rupee conversion first, then language-engine number parser
    let paise = exactRupeesToPaise(trimmed);
    if (paise === null) {
      const parsed = parseNumber(trimmed);
      if (parsed.status === 'valid' && parsed.paise !== undefined) {
        paise = parsed.paise;
      }
    }

    if (paise === null) {
      setLocalError(
        isHi
          ? 'कृपया सही संख्या लिखें (जैसे 12400)।'
          : 'Could not read that amount. Please enter a number in rupees (e.g. 12400).'
      );
      return;
    }

    setAnswerText('');
    dispatch({
      type: 'SUBMIT_COMPREHENSION',
      answerPaise: paise,
      revision: state.reviewRevision,
    });
  };

  return (
    <section className="vachan-step-card" aria-labelledby="comprehension-heading">
      <div className="vachan-step-eyebrow">
        {isHi ? 'ब्याज व कुल रकम की जाँच' : 'Repayment check'}
      </div>
      <h2 id="comprehension-heading" className="vachan-step-title">
        {appA.comprehension(snap.terms.durationMonths, snap.terms.durationDays)}
      </h2>

      {state.comprehension.attempts > 0 && (
        <div className="vachan-info-box" role="status">
          <p>
            {isHi
              ? `सीधा हिसाब: मूल रकम ${formatINR(snap.terms.principalPaise)} + ब्याज ${formatINR(snap.computed.interestPaise)} = कुल ${formatINR(snap.computed.totalPaise)} (${amountToWords(snap.computed.totalPaise, lang)})।`
              : `Plain explanation: Principal ${formatINR(snap.terms.principalPaise)} + Interest ${formatINR(snap.computed.interestPaise)} = Total ${formatINR(snap.computed.totalPaise)} (${amountToWords(snap.computed.totalPaise, lang)}).`}
          </p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="vachan-form">
        <div className="vachan-field">
          <label htmlFor="comprehension-input" className="vachan-label">
            {isHi ? 'कुल लौटाई जाने वाली रकम (₹ में)' : 'Total amount to return (in ₹)'}
          </label>
          <input
            id="comprehension-input"
            type="text"
            className="vachan-input"
            value={answerText}
            onChange={(e) => setAnswerText(e.target.value)}
            placeholder={isHi ? 'जैसे: 12400' : 'e.g. 12400'}
          />
        </div>
        {localError && <p className="vachan-field-error" role="alert">{localError}</p>}

        <div className="vachan-step-actions">
          <button type="submit" className="vachan-primary-btn">
            {isHi ? 'उत्तर जाँचें →' : 'Check answer →'}
          </button>
          <button
            type="button"
            className="vachan-secondary-btn"
            onClick={() =>
              dispatch({ type: 'SKIP_COMPREHENSION', revision: state.reviewRevision })
            }
          >
            {isHi ? 'जाँच छोड़ें (Skip)' : 'Skip check'}
          </button>
        </div>
      </form>
    </section>
  );
};
