import React, { useState } from 'react';
import { normalizeAndValidateName } from '../../engines/conversation/reducer';
import { getAppendixAStrings } from '../../engines/conversation/strings';
import type { AgreementState, ConversationAction } from '../../engines/conversation/types';

interface Props {
  state: AgreementState;
  dispatch: React.Dispatch<ConversationAction>;
}

export const PartiesView: React.FC<Props> = ({ state, dispatch }) => {
  const lang = state.language === 'hi-IN' ? 'hi' : 'en';
  const isHi = lang === 'hi';
  const appA = getAppendixAStrings(lang);

  const [lenderInput, setLenderInput] = useState(state.parties.lenderName);
  const [borrowerInput, setBorrowerInput] = useState(state.parties.borrowerName);

  const lenderCheck = lenderInput ? normalizeAndValidateName(lenderInput) : null;
  const borrowerCheck = borrowerInput ? normalizeAndValidateName(borrowerInput) : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    dispatch({
      type: 'SUBMIT_PARTIES',
      lenderName: lenderInput,
      borrowerName: borrowerInput,
    });
  };

  return (
    <section className="vachan-step-card" aria-labelledby="parties-heading">
      <div className="vachan-step-eyebrow">
        {isHi ? 'चरण 2 · पक्षों के नाम' : 'Step 2 · Participant names'}
      </div>
      <h2 id="parties-heading" className="vachan-step-title">
        {isHi ? 'किसके बीच यह वचन हो रहा है?' : 'Who is making this agreement?'}
      </h2>

      <p className="vachan-hint">{appA.identityDisclaimer}</p>

      <form onSubmit={handleSubmit} className="vachan-form">
        <div className="vachan-field">
          <label htmlFor="lender-name-input" className="vachan-label">
            {isHi ? 'उधार देने वाले का नाम (Lender)' : 'Lender name (who gives the money)'}
          </label>
          <input
            id="lender-name-input"
            type="text"
            className="vachan-input"
            value={lenderInput}
            onChange={(e) => setLenderInput(e.target.value)}
            placeholder={isHi ? 'उदाहरण: टेस्ट लेंडर' : 'e.g. Test Lender'}
            autoComplete="off"
          />
          {lenderCheck?.valid && lenderCheck.normalized !== lenderInput && (
            <p className="vachan-preview">
              {isHi ? 'दर्ज होने वाला नाम:' : 'Stored as:'} <strong>{lenderCheck.normalized}</strong>
            </p>
          )}
          {lenderCheck && !lenderCheck.valid && (
            <p className="vachan-field-error" role="alert">{lenderCheck.error}</p>
          )}
        </div>

        <div className="vachan-field">
          <label htmlFor="borrower-name-input" className="vachan-label">
            {isHi ? 'उधार लेने वाले का नाम (Borrower)' : 'Borrower name (who receives the money)'}
          </label>
          <input
            id="borrower-name-input"
            type="text"
            className="vachan-input"
            value={borrowerInput}
            onChange={(e) => setBorrowerInput(e.target.value)}
            placeholder={isHi ? 'उदाहरण: टेस्ट बॉरोवर' : 'e.g. Test Borrower'}
            autoComplete="off"
          />
          {borrowerCheck?.valid && borrowerCheck.normalized !== borrowerInput && (
            <p className="vachan-preview">
              {isHi ? 'दर्ज होने वाला नाम:' : 'Stored as:'} <strong>{borrowerCheck.normalized}</strong>
            </p>
          )}
          {borrowerCheck && !borrowerCheck.valid && (
            <p className="vachan-field-error" role="alert">{borrowerCheck.error}</p>
          )}
        </div>

        <div className="vachan-step-actions">
          <button type="submit" className="vachan-primary-btn">
            {isHi ? 'आगे बढ़ें →' : 'Continue →'}
          </button>
        </div>
      </form>
    </section>
  );
};
