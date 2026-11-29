import React, { useState, useEffect } from 'react';
import {
  formatINR,
  exactRupeesToPaise,
  exactPercentToBps,
} from '../../engines/conversation/formatting';
import { getAppendixAStrings } from '../../engines/conversation/strings';
import type { AgreementState, ConversationAction, ClarifyField } from '../../engines/conversation/types';

interface Props {
  state: AgreementState;
  dispatch: React.Dispatch<ConversationAction>;
}

export const ClarifyView: React.FC<Props> = ({ state, dispatch }) => {
  const lang = state.language === 'hi-IN' ? 'hi' : 'en';
  const isHi = lang === 'hi';
  const appA = getAppendixAStrings(lang);
  const field: ClarifyField = state.clarifyField ?? 'principal';
  const attempts = state.clarifyAttempts[field] ?? 0;
  const emphasizeStructured = attempts >= 2 || field === 'ratePeriod' || field === 'method';

  const [freeText, setFreeText] = useState('');
  const [structuredVal, setStructuredVal] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setFreeText('');
    setStructuredVal('');
    setLocalError(null);
  }, [field]);

  if (state.pendingConflict) {
    const conflict = state.pendingConflict;
    return (
      <section className="vachan-step-card" aria-labelledby="conflict-heading">
        <div className="vachan-step-eyebrow">{isHi ? 'स्पष्टीकरण' : 'Clarification'}</div>
        <h2 id="conflict-heading" className="vachan-step-title">
          {isHi ? 'दो अलग-अलग मान मिले हैं' : 'Which value is correct?'}
        </h2>
        <p className="vachan-prose">
          {isHi ? 'पहले दर्ज मान:' : 'Existing value:'}{' '}
          <strong>{String(conflict.existingValue)}</strong>
          <br />
          {isHi ? 'नया बताया गया मान:' : 'New candidate:'}{' '}
          <strong>{String(conflict.proposedValue)}</strong>
        </p>
        <div className="vachan-step-actions">
          <button
            type="button"
            className="vachan-secondary-btn"
            onClick={() => dispatch({ type: 'RESOLVE_CONFLICT', choice: 'keep_existing' })}
          >
            {isHi ? 'पहला मान रखें' : 'Keep existing value'}
          </button>
          <button
            type="button"
            className="vachan-primary-btn"
            onClick={() => dispatch({ type: 'RESOLVE_CONFLICT', choice: 'use_proposed' })}
          >
            {isHi ? 'नया मान चुनें' : 'Use new value'}
          </button>
        </div>
      </section>
    );
  }

  const questionText = (() => {
    switch (field) {
      case 'principal':
        return isHi ? 'उधार दी जाने वाली मूल रकम कितनी है?' : 'What is the loan amount (principal)?';
      case 'rate':
        return isHi ? 'ब्याज दर कितने प्रतिशत है? (बिना ब्याज के लिए 0 लिखें)' : 'What is the interest rate in percent? (Enter 0 for zero interest)';
      case 'ratePeriod':
        return appA.askPeriod;
      case 'method':
        return appA.askMethod;
      case 'durationMonths':
        return appA.askDuration;
    }
  })();

  const handleFreeTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!freeText.trim()) {
      setLocalError(isHi ? 'कृपया उत्तर लिखें।' : 'Please enter an answer.');
      return;
    }
    dispatch({ type: 'SUBMIT_CLARIFY_TEXT', text: freeText, via: 'typed' });
    setFreeText('');
  };

  const handleStructuredNumberSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (field === 'principal') {
      const paise = exactRupeesToPaise(structuredVal);
      if (paise === null || paise < 10000 || paise > 1000000000) {
        setLocalError(
          isHi
            ? 'रकम ₹100 से ₹1,00,00,000 के बीच होनी चाहिए।'
            : 'Amount must be between ₹100 and ₹1,00,00,000.'
        );
        return;
      }
      dispatch({ type: 'SUBMIT_CLARIFY_STRUCTURED', field: 'principal', value: paise });
      return;
    }

    if (field === 'rate') {
      const bps = exactPercentToBps(structuredVal);
      if (bps === null || bps < 0 || bps > 10000) {
        setLocalError(
          isHi
            ? 'ब्याज दर 0% से 100% के बीच (अधिकतम 2 दशमलव) होनी चाहिए।'
            : 'Rate must be between 0% and 100% (max 2 decimal places).'
        );
        return;
      }
      dispatch({ type: 'SUBMIT_CLARIFY_STRUCTURED', field: 'rate', value: bps });
      return;
    }

    if (field === 'durationMonths') {
      const trimmed = structuredVal.trim();
      if (!/^\d+$/.test(trimmed)) {
        setLocalError(isHi ? 'कृपया पूरे महीनों की संख्या लिखें।' : 'Please enter a whole number of months.');
        return;
      }
      const months = Number(trimmed);
      if (!Number.isSafeInteger(months) || months < 1 || months > 120) {
        setLocalError(isHi ? 'अवधि 1 से 120 महीनों के बीच होनी चाहिए।' : 'Duration must be between 1 and 120 months.');
        return;
      }
      dispatch({ type: 'SUBMIT_CLARIFY_STRUCTURED', field: 'durationMonths', value: months });
    }
  };

  return (
    <section className="vachan-step-card" aria-labelledby="clarify-heading">
      <div className="vachan-step-eyebrow">
        {isHi ? 'शर्त स्पष्ट करें' : 'Clarify term'}
      </div>
      <h2 id="clarify-heading" className="vachan-step-title">
        {questionText}
      </h2>

      {/* Recognized terms summary pill bar */}
      <div className="vachan-summary-chips" aria-label={isHi ? 'अब तक तय शर्तें' : 'Terms recorded so far'}>
        {state.acceptedTerms.principalPaise !== undefined && (
          <span className="vachan-chip">
            {isHi ? 'मूल रकम:' : 'Principal:'} {formatINR(state.acceptedTerms.principalPaise)}
          </span>
        )}
        {state.acceptedTerms.rateBps !== undefined && (
          <span className="vachan-chip">
            {isHi ? 'दर:' : 'Rate:'} {state.acceptedTerms.rateBps / 100}%
          </span>
        )}
        {state.acceptedTerms.ratePeriod && state.acceptedTerms.ratePeriod !== 'none' && (
          <span className="vachan-chip">
            {state.acceptedTerms.ratePeriod === 'month'
              ? isHi ? 'प्रति माह' : 'Monthly'
              : isHi ? 'प्रति वर्ष' : 'Yearly'}
          </span>
        )}
        {state.acceptedTerms.method && state.acceptedTerms.method !== 'none' && (
          <span className="vachan-chip">
            {state.acceptedTerms.method === 'simple'
              ? isHi ? 'साधारण ब्याज' : 'Simple'
              : isHi ? 'चक्रवृद्धि' : 'Compound monthly'}
          </span>
        )}
        {state.acceptedTerms.durationMonths !== undefined && (
          <span className="vachan-chip">
            {state.acceptedTerms.durationMonths} {isHi ? 'महीने' : 'months'}
          </span>
        )}
      </div>

      {/* Free-text natural language input (hidden when emphasizeStructured is radio-only or shown above structured) */}
      {field !== 'ratePeriod' && field !== 'method' && !emphasizeStructured && (
        <form onSubmit={handleFreeTextSubmit} className="vachan-form">
          <div className="vachan-field">
            <label htmlFor="clarify-freetext" className="vachan-label">
              {isHi ? 'अपना उत्तर लिखें (शब्दों या अंकों में)' : 'Type your answer (words or numbers)'}
            </label>
            <input
              id="clarify-freetext"
              type="text"
              className="vachan-input"
              value={freeText}
              onChange={(e) => setFreeText(e.target.value)}
              placeholder={
                field === 'principal'
                  ? isHi ? 'जैसे: दस हज़ार रुपये या 10000' : 'e.g. 10000 or ten thousand'
                  : field === 'rate'
                    ? isHi ? 'जैसे: 2 प्रतिशत या 0' : 'e.g. 2 percent or 0'
                    : isHi ? 'जैसे: 12 महीने या एक साल' : 'e.g. 12 months or 1 year'
              }
            />
          </div>
          <button type="submit" className="vachan-primary-btn">
            {isHi ? 'जमा करें →' : 'Submit answer →'}
          </button>
        </form>
      )}

      {/* Structured controls — always available, emphasized after 2 failed attempts */}
      <div className={`vachan-structured-box ${emphasizeStructured ? 'emphasized' : ''}`}>
        {attempts >= 2 && (
          <p className="vachan-hint">
            {isHi
              ? 'कृपया नीचे दिए गए सीधे विकल्प या संख्या का उपयोग करें:'
              : 'Please use the exact structured control below:'}
          </p>
        )}

        {field === 'ratePeriod' && (
          <div className="vachan-radio-buttons" role="group" aria-label={appA.askPeriod}>
            <button
              type="button"
              className="vachan-choice-btn"
              onClick={() => dispatch({ type: 'SUBMIT_CLARIFY_STRUCTURED', field: 'ratePeriod', value: 'month' })}
            >
              {isHi ? 'हर महीने (Monthly)' : 'Monthly (per month)'}
            </button>
            <button
              type="button"
              className="vachan-choice-btn"
              onClick={() => dispatch({ type: 'SUBMIT_CLARIFY_STRUCTURED', field: 'ratePeriod', value: 'year' })}
            >
              {isHi ? 'हर साल (Yearly)' : 'Yearly (per year)'}
            </button>
          </div>
        )}

        {field === 'method' && (
          <div className="vachan-radio-buttons" role="group" aria-label={appA.askMethod}>
            <button
              type="button"
              className="vachan-choice-btn"
              onClick={() => dispatch({ type: 'SUBMIT_CLARIFY_STRUCTURED', field: 'method', value: 'simple' })}
            >
              {isHi ? 'साधारण ब्याज (सिर्फ़ मूल रकम पर)' : 'Simple interest (original amount only)'}
            </button>
            <button
              type="button"
              className="vachan-choice-btn"
              onClick={() => dispatch({ type: 'SUBMIT_CLARIFY_STRUCTURED', field: 'method', value: 'compound_monthly' })}
            >
              {isHi ? 'चक्रवृद्धि (ब्याज पर भी ब्याज, मासिक)' : 'Compounded monthly (interest on interest)'}
            </button>
          </div>
        )}

        {(field === 'principal' || field === 'rate' || field === 'durationMonths') && (
          <form onSubmit={handleStructuredNumberSubmit} className="vachan-form">
            <div className="vachan-field">
              <label htmlFor="clarify-structured-input" className="vachan-label">
                {field === 'principal'
                  ? isHi ? 'सही रकम (रुपयों में)' : 'Exact amount in ₹ (Rupees)'
                  : field === 'rate'
                    ? isHi ? 'सही ब्याज दर (%)' : 'Exact rate (%)'
                    : isHi ? 'सही अवधि (महीनों में)' : 'Exact duration (whole months)'}
              </label>
              <input
                id="clarify-structured-input"
                type="text"
                inputMode="decimal"
                className="vachan-input"
                value={structuredVal}
                onChange={(e) => setStructuredVal(e.target.value)}
                placeholder={
                  field === 'principal' ? '10000' : field === 'rate' ? '2' : '12'
                }
              />
            </div>
            {localError && (
              <p className="vachan-field-error" role="alert">{localError}</p>
            )}
            <button
              type="submit"
              className={emphasizeStructured ? 'vachan-primary-btn' : 'vachan-secondary-btn'}
            >
              {isHi ? 'सही मान दर्ज करें →' : 'Set exact value →'}
            </button>
          </form>
        )}
      </div>
    </section>
  );
};
