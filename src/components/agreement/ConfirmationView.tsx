import React, { useState } from 'react';
import { formatINR } from '../../engines/conversation/formatting';
import { getAppendixAStrings } from '../../engines/conversation/strings';
import type { AgreementState, ConversationAction } from '../../engines/conversation/types';

interface Props {
  role: 'borrower' | 'lender';
  state: AgreementState;
  dispatch: React.Dispatch<ConversationAction>;
  onSealNow?: () => void;
}

export const ConfirmationView: React.FC<Props> = ({ role, state, dispatch, onSealNow }) => {
  const lang = state.language === 'hi-IN' ? 'hi' : 'en';
  const isHi = lang === 'hi';
  const appA = getAppendixAStrings(lang);
  const snap = state.reviewSnapshot;

  const [typedConsent, setTypedConsent] = useState('');

  if (!snap) return null;

  const name = role === 'borrower' ? snap.parties.borrower.name : snap.parties.lender.name;
  const unclearAttempts =
    role === 'borrower'
      ? state.confirmations.borrowerUnclearAttempts
      : state.confirmations.lenderUnclearAttempts;
  const lenderAlreadyConfirmed = role === 'lender' && Boolean(state.confirmations.lender);

  const rateText =
    snap.terms.fixedRepaymentPaise !== undefined ? (isHi ? 'तय रकम' : 'fixed repayment') : snap.terms.rateBps === 0
      ? isHi ? '0% (बिना ब्याज)' : '0% (zero interest)'
      : `${snap.terms.rateBps / 100}% ${
          snap.terms.ratePeriod === 'month'
            ? isHi ? 'प्रति माह' : 'per month'
            : isHi ? 'प्रति वर्ष' : 'per year'
        }`;

  const methodText =
    snap.terms.fixedRepaymentPaise !== undefined ? (isHi ? 'कोई अलग दर नहीं' : 'no separate percentage agreed') : snap.terms.method === 'none'
      ? isHi ? 'कोई ब्याज नहीं' : 'no interest'
      : snap.terms.method === 'simple'
        ? isHi ? 'साधारण ब्याज' : 'simple interest'
        : isHi ? 'चक्रवृद्धि मासिक' : 'compound monthly';

  const promptParams = {
    name,
    principal: formatINR(snap.terms.principalPaise),
    rate: rateText,
    method: methodText,
    total: formatINR(snap.computed.totalPaise),
    n: snap.terms.durationMonths,
    days: snap.terms.durationDays,
    borrower: snap.parties.borrower.name,
    disbursementStatus: snap.disbursement.status,
  };

  const fullPrompt =
    role === 'borrower' ? appA.confirmBorrower(promptParams) : appA.confirmLender(promptParams);

  const handleTypedSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const now = new Date().toISOString();
    dispatch({
      type: role === 'borrower' ? 'SUBMIT_BORROWER_CONFIRMATION' : 'SUBMIT_LENDER_CONFIRMATION',
      decision: 'utterance',
      text: typedConsent,
      at: now,
      via: 'typed',
      revision: state.reviewRevision,
    });
    setTypedConsent('');
  };

  const handleTap = (decision: 'tap_agree' | 'tap_reject') => {
    const now = new Date().toISOString();
    dispatch({
      type: role === 'borrower' ? 'SUBMIT_BORROWER_CONFIRMATION' : 'SUBMIT_LENDER_CONFIRMATION',
      decision,
      at: now,
      via: 'tap',
      revision: state.reviewRevision,
    });
  };

  return (
    <section className="vachan-step-card vachan-confirm-card" aria-labelledby="confirm-heading">
      <div className="vachan-step-eyebrow">
        {isHi
          ? role === 'borrower' ? 'उधार लेने वाले की पुष्टि' : 'उधार देने वाले की पुष्टि'
          : role === 'borrower' ? 'Borrower confirmation' : 'Lender confirmation'}
      </div>
      <h2 id="confirm-heading" className="vachan-step-title">
        {isHi ? `${name}, क्या आप सहमत हैं?` : `${name}, do you agree?`}
      </h2>

      <div className="vachan-confirm-prompt">
        <p>{fullPrompt}</p>
      </div>

      {!lenderAlreadyConfirmed ? (
        <>
          {unclearAttempts < 2 && (
            <form onSubmit={handleTypedSubmit} className="vachan-form">
              <div className="vachan-field">
                <label htmlFor="typed-consent-input" className="vachan-label">
                  {isHi ? 'लिखकर पुष्टि करें (जैसे "हाँ" / "सही है" या "नहीं")' : 'Type your response (e.g. "yes" / "haan" or "no")'}
                </label>
                <input
                  id="typed-consent-input"
                  type="text"
                  className="vachan-input"
                  value={typedConsent}
                  onChange={(e) => setTypedConsent(e.target.value)}
                  placeholder={isHi ? 'हाँ या नहीं' : 'yes or no'}
                />
              </div>
              <button type="submit" className="vachan-secondary-btn">
                {isHi ? 'उत्तर दर्ज करें' : 'Submit typed response'}
              </button>
            </form>
          )}

          <div
            className={`vachan-confirm-buttons ${unclearAttempts >= 2 ? 'emphasized' : ''}`}
            role="group"
            aria-label={isHi ? 'सहमति बटन' : 'Confirmation buttons'}
          >
            {unclearAttempts >= 2 && (
              <p className="vachan-hint">
                {isHi
                  ? 'कृपया नीचे दिए गए स्पष्ट बटन में से चुनें:'
                  : 'Please choose one of the explicit buttons below:'}
              </p>
            )}
            <button
              type="button"
              className="vachan-primary-btn"
              onClick={() => handleTap('tap_agree')}
            >
              {isHi ? 'सहमत हूँ (Agree)' : 'Agree'}
            </button>
            <button
              type="button"
              className="vachan-danger-btn"
              onClick={() => handleTap('tap_reject')}
            >
              {isHi ? 'सहमत नहीं हूँ (Do not agree)' : 'Do not agree'}
            </button>
          </div>
        </>
      ) : (
        <div className="vachan-step-actions">
          <p className="vachan-prose">
            {isHi
              ? 'दोनों पक्षों ने इन शर्तों की पुष्टि कर दी है। अब डिजिटल हस्ताक्षर के साथ रिकॉर्ड सील करें।'
              : 'Both parties have confirmed these terms. Seal and sign the agreement record now.'}
          </p>
          {state.sealingError && (
            <p className="vachan-field-error" role="alert">{state.sealingError}</p>
          )}
          <button
            type="button"
            className="vachan-primary-btn"
            onClick={onSealNow}
          >
            {isHi ? 'वचन सील और हस्ताक्षर करें →' : 'Seal & sign agreement →'}
          </button>
        </div>
      )}
    </section>
  );
};
