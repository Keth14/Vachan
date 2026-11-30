import React, { useState } from 'react';
import {
  formatINR,
  amountToWords,
  digitsSpoken,
  exactRupeesToPaise,
  exactPercentToBps,
  repaymentDuration,
} from '../../engines/conversation/formatting';
import { getAppendixAStrings } from '../../engines/conversation/strings';
import type { AgreementState, ConversationAction, ClarifyField } from '../../engines/conversation/types';

interface Props {
  state: AgreementState;
  dispatch: React.Dispatch<ConversationAction>;
}

type EditTarget = 'parties' | ClarifyField | 'disbursement' | null;

export const ReviewView: React.FC<Props> = ({ state, dispatch }) => {
  const lang = state.language === 'hi-IN' ? 'hi' : 'en';
  const isHi = lang === 'hi';
  const appA = getAppendixAStrings(lang);

  const [editing, setEditing] = useState<EditTarget>(null);
  const [editLender, setEditLender] = useState(state.parties.lenderName);
  const [editBorrower, setEditBorrower] = useState(state.parties.borrowerName);
  const [editInput, setEditInput] = useState('');
  const [editError, setEditError] = useState<string | null>(null);

  const snap = state.reviewSnapshot;

  const startEdit = (target: EditTarget) => {
    setEditError(null);
    setEditInput('');
    if (target === 'parties') {
      setEditLender(state.parties.lenderName);
      setEditBorrower(state.parties.borrowerName);
    }
    setEditing(target);
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    setEditError(null);
    if (!editing) return;

    if (editing === 'parties') {
      dispatch({
        type: 'EDIT_FROM_REVIEW',
        target: 'parties',
        parties: { lenderName: editLender, borrowerName: editBorrower },
      });
      setEditing(null);
      return;
    }

    if (editing === 'principal') {
      const paise = exactRupeesToPaise(editInput);
      if (paise === null || paise < 10000 || paise > 1000000000) {
        setEditError(isHi ? 'रकम ₹100 से ₹1,00,00,000 के बीच होनी चाहिए।' : 'Amount must be between ₹100 and ₹1,00,00,000.');
        return;
      }
      dispatch({ type: 'EDIT_FROM_REVIEW', target: 'principal', value: paise });
      setEditing(null);
      return;
    }

    if (editing === 'rate') {
      const bps = exactPercentToBps(editInput);
      if (bps === null || bps < 0 || bps > 10000) {
        setEditError(isHi ? 'दर 0% से 100% के बीच होनी चाहिए।' : 'Rate must be between 0% and 100%.');
        return;
      }
      dispatch({ type: 'EDIT_FROM_REVIEW', target: 'rate', value: bps });
      setEditing(null);
      return;
    }

    if (editing === 'durationMonths') {
      if (!/^\d+$/.test(editInput.trim())) {
        setEditError(isHi ? 'पूरे महीनों की संख्या लिखें।' : 'Enter a whole number of months.');
        return;
      }
      const m = Number(editInput.trim());
      if (m < 1 || m > 120) {
        setEditError(isHi ? 'अवधि 1 से 120 महीनों के बीच होनी चाहिए।' : 'Duration must be between 1 and 120 months.');
        return;
      }
      dispatch({ type: 'EDIT_FROM_REVIEW', target: 'durationMonths', value: m });
      setEditing(null);
    }
  };

  const formatRateDisplay = () => {
    if (state.acceptedTerms.fixedRepaymentPaise !== undefined) return `${isHi ? 'तय वापसी रकम' : 'Fixed repayment'}: ${formatINR(state.acceptedTerms.fixedRepaymentPaise)}`;
    const bps = state.acceptedTerms.rateBps ?? 0;
    if (bps === 0) return isHi ? '0% (बिना ब्याज)' : '0% (Zero interest)';
    const period =
      state.acceptedTerms.ratePeriod === 'month'
        ? isHi ? 'प्रति माह' : 'per month'
        : isHi ? 'प्रति वर्ष' : 'per year';
    return `${bps / 100}% ${period}`;
  };

  const formatMethodDisplay = () => {
    const m = state.acceptedTerms.method;
    if (m === 'none') return isHi ? 'कोई ब्याज नहीं' : 'None (zero interest)';
    if (m === 'simple') return isHi ? 'साधारण ब्याज (Simple)' : 'Simple interest';
    return isHi ? 'चक्रवृद्धि मासिक (Compound monthly)' : 'Compounded monthly';
  };

  return (
    <section className="vachan-step-card vachan-review-card" aria-labelledby="review-heading">
      <div className="vachan-step-eyebrow">
        {isHi ? 'चरण 5 · पूरी समीक्षा एवं जाँच' : 'Step 5 · Review & Reality Check'}
      </div>
      <h2 id="review-heading" className="vachan-step-title">
        {isHi ? 'पुष्टि करने से पहले सभी शर्तें ध्यान से जाँचें' : 'Review all terms together'}
      </h2>

      {state.overflowError && (
        <div className="vachan-error-banner" role="alert">
          <strong>{appA.overflow}</strong>
        </div>
      )}

      {/* Inline Editor Panel */}
      {editing && (
        <div className="vachan-edit-panel" role="region" aria-label={isHi ? 'शर्त बदलें' : 'Edit term'}>
          <div className="vachan-edit-header">
            <strong>{isHi ? 'मान बदलें' : 'Change value'}</strong>
            <button type="button" className="vachan-link-btn" onClick={() => setEditing(null)}>
              {isHi ? 'रद्द करें' : 'Cancel'}
            </button>
          </div>

          {editing === 'ratePeriod' && (
            <div className="vachan-radio-buttons">
              <button
                type="button"
                className="vachan-choice-btn"
                onClick={() => {
                  dispatch({ type: 'EDIT_FROM_REVIEW', target: 'ratePeriod', value: 'month' });
                  setEditing(null);
                }}
              >
                {isHi ? 'हर महीने (Monthly)' : 'Monthly'}
              </button>
              <button
                type="button"
                className="vachan-choice-btn"
                onClick={() => {
                  dispatch({ type: 'EDIT_FROM_REVIEW', target: 'ratePeriod', value: 'year' });
                  setEditing(null);
                }}
              >
                {isHi ? 'हर साल (Yearly)' : 'Yearly'}
              </button>
            </div>
          )}

          {editing === 'method' && (
            <div className="vachan-radio-buttons">
              <button
                type="button"
                className="vachan-choice-btn"
                onClick={() => {
                  dispatch({ type: 'EDIT_FROM_REVIEW', target: 'method', value: 'simple' });
                  setEditing(null);
                }}
              >
                {isHi ? 'साधारण ब्याज' : 'Simple interest'}
              </button>
              <button
                type="button"
                className="vachan-choice-btn"
                onClick={() => {
                  dispatch({ type: 'EDIT_FROM_REVIEW', target: 'method', value: 'compound_monthly' });
                  setEditing(null);
                }}
              >
                {isHi ? 'चक्रवृद्धि मासिक' : 'Compound monthly'}
              </button>
            </div>
          )}

          {editing === 'disbursement' && (
            <div className="vachan-radio-buttons">
              <button
                type="button"
                className="vachan-choice-btn"
                onClick={() => {
                  dispatch({ type: 'EDIT_FROM_REVIEW', target: 'disbursement', value: 'received_in_full' });
                  setEditing(null);
                }}
              >
                {isHi ? 'पूरा पैसा मिल गया' : 'Received in full'}
              </button>
              <button
                type="button"
                className="vachan-choice-btn"
                onClick={() => {
                  dispatch({ type: 'EDIT_FROM_REVIEW', target: 'disbursement', value: 'not_yet_received' });
                  setEditing(null);
                }}
              >
                {isHi ? 'अभी नहीं मिला' : 'Not yet received'}
              </button>
            </div>
          )}

          {(editing === 'parties' || editing === 'principal' || editing === 'rate' || editing === 'durationMonths') && (
            <form onSubmit={handleSaveEdit} className="vachan-form">
              {editing === 'parties' ? (
                <>
                  <label className="vachan-label" htmlFor="edit-lender">
                    {isHi ? 'उधार देने वाला' : 'Lender name'}
                  </label>
                  <input
                    id="edit-lender"
                    type="text"
                    className="vachan-input"
                    value={editLender}
                    onChange={(e) => setEditLender(e.target.value)}
                  />
                  <label className="vachan-label" htmlFor="edit-borrower">
                    {isHi ? 'उधार लेने वाला' : 'Borrower name'}
                  </label>
                  <input
                    id="edit-borrower"
                    type="text"
                    className="vachan-input"
                    value={editBorrower}
                    onChange={(e) => setEditBorrower(e.target.value)}
                  />
                </>
              ) : (
                <>
                  <label className="vachan-label" htmlFor="edit-value-input">
                    {editing === 'principal'
                      ? isHi ? 'नई मूल रकम (₹)' : 'New principal (₹)'
                      : editing === 'rate'
                        ? isHi ? 'नई ब्याज दर (%)' : 'New rate (%)'
                        : isHi ? 'नई अवधि (महीने)' : 'New duration (months)'}
                  </label>
                  <input
                    id="edit-value-input"
                    type="text"
                    inputMode="decimal"
                    className="vachan-input"
                    value={editInput}
                    onChange={(e) => setEditInput(e.target.value)}
                  />
                </>
              )}
              {editError && <p className="vachan-field-error" role="alert">{editError}</p>}
              <button type="submit" className="vachan-primary-btn">
                {isHi ? 'बदलाव सहेजें' : 'Save change'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Terms Breakdown */}
      <dl className="vachan-review-list">
        <div className="vachan-review-row">
          <dt>{isHi ? 'पक्ष (स्वयं घोषित)' : 'Parties (self-declared)'}</dt>
          <dd>
            <div>
              <strong>{state.parties.lenderName}</strong> ({isHi ? 'देने वाला' : 'Lender'}) →{' '}
              <strong>{state.parties.borrowerName}</strong> ({isHi ? 'लेने वाला' : 'Borrower'})
            </div>
            <button type="button" className="vachan-change-btn" onClick={() => startEdit('parties')}>
              {isHi ? 'बदलें' : 'Change'}
            </button>
          </dd>
        </div>

        <div className="vachan-review-row">
          <dt>{isHi ? 'मूल रकम (Principal)' : 'Principal amount'}</dt>
          <dd>
            <div>
              <strong>{formatINR(state.acceptedTerms.principalPaise ?? 0)}</strong>
              <div className="vachan-subtext">
                {amountToWords(state.acceptedTerms.principalPaise ?? 0, lang)}
              </div>
              <div className="vachan-digits-spoken" aria-label="Digits">
                {digitsSpoken(state.acceptedTerms.principalPaise ?? 0)}
              </div>
            </div>
            <button type="button" className="vachan-change-btn" onClick={() => startEdit('principal')}>
              {isHi ? 'बदलें' : 'Change'}
            </button>
          </dd>
        </div>

        <div className="vachan-review-row">
          <dt>{isHi ? 'ब्याज दर' : 'Interest rate'}</dt>
          <dd>
            <span>{formatRateDisplay()}</span>
            <button type="button" className="vachan-change-btn" onClick={() => startEdit('rate')}>
              {isHi ? 'बदलें' : 'Change'}
            </button>
          </dd>
        </div>

        {state.acceptedTerms.rateBps !== 0 && (
          <>
            <div className="vachan-review-row">
              <dt>{isHi ? 'ब्याज अवधि' : 'Interest period'}</dt>
              <dd>
                <span>
                  {state.acceptedTerms.ratePeriod === 'month'
                    ? isHi ? 'हर महीने' : 'Monthly'
                    : isHi ? 'हर साल' : 'Yearly'}
                </span>
                <button type="button" className="vachan-change-btn" onClick={() => startEdit('ratePeriod')}>
                  {isHi ? 'बदलें' : 'Change'}
                </button>
              </dd>
            </div>

            <div className="vachan-review-row">
              <dt>{isHi ? 'ब्याज का तरीका' : 'Interest method'}</dt>
              <dd>
                <span>{formatMethodDisplay()}</span>
                <button type="button" className="vachan-change-btn" onClick={() => startEdit('method')}>
                  {isHi ? 'बदलें' : 'Change'}
                </button>
              </dd>
            </div>
          </>
        )}

        <div className="vachan-review-row">
          <dt>{isHi ? 'अवधि' : 'Repayment duration'}</dt>
          <dd>
            <span>
              {repaymentDuration(state.acceptedTerms.durationMonths ?? 0, state.acceptedTerms.durationDays, lang)} ({isHi ? 'अंत में एक भुगतान' : 'single payment at end'})
            </span>
            <button type="button" className="vachan-change-btn" onClick={() => startEdit('durationMonths')}>
              {isHi ? 'बदलें' : 'Change'}
            </button>
          </dd>
        </div>

        <div className="vachan-review-row">
          <dt>{isHi ? 'पैसे मिलने की स्थिति' : 'Disbursement status'}</dt>
          <dd>
            <span>
              {state.disbursementStatus
                ? appA.disbursementStatus(state.disbursementStatus)
                : ''}
            </span>
            <button type="button" className="vachan-change-btn" onClick={() => startEdit('disbursement')}>
              {isHi ? 'बदलें' : 'Change'}
            </button>
          </dd>
        </div>
      </dl>

      {/* Computed Totals & Reality Check */}
      {snap && !state.overflowError && (
        <div className="vachan-reality-check">
          <h3>{isHi ? 'वास्तविक हिसाब (Reality Check)' : 'Reality Check'}</h3>
          <div className="vachan-total-grid">
            <div>
              <span className="vachan-total-label">{isHi ? 'कुल ब्याज' : 'Interest payable'}</span>
              <strong className="vachan-total-val">{formatINR(snap.computed.interestPaise)}</strong>
            </div>
            <div>
              <span className="vachan-total-label">{isHi ? 'कुल लौटाई जाने वाली रकम' : 'Total repayment'}</span>
              <strong className="vachan-total-val primary">{formatINR(snap.computed.totalPaise)}</strong>
              <div className="vachan-subtext">{amountToWords(snap.computed.totalPaise, lang)}</div>
            </div>
          </div>

          <p className="vachan-prose">{appA.realityAssumption}</p>

          {snap.terms.fixedRepaymentPaise === undefined && <div className="vachan-comparison-box">
            <span className="vachan-comp-badge">
              {isHi ? 'केवल तुलना, सहमति नहीं (Comparison, not agreed)' : 'Comparison, not agreed'}
            </span>
            <div className="vachan-comp-rows">
              <span>
                {isHi ? 'वार्षिक साधारण दर:' : 'Yearly rate (simple):'}{' '}
                <strong>{snap.computed.comparisons.yearlySimplePercent}%</strong>
              </span>
              <span>
                {isHi ? 'प्रभावी वार्षिक चक्रवृद्धि:' : 'Effective yearly (compound monthly):'}{' '}
                <strong>{snap.computed.comparisons.effectiveYearlyCompoundPercent}%</strong>
              </span>
            </div>
          </div>}
        </div>
      )}

      {/* Repayment start, notRecorded, Disclaimers */}
      <div className="vachan-info-box">
        <p>
          {appA.durationStart(
            state.acceptedTerms.durationMonths ?? 0,
            state.parties.borrowerName,
            state.acceptedTerms.durationDays
          )}
        </p>
        <p>{appA.notRecorded}</p>
        <p>{appA.legal}</p>
        <p>{appA.timeDisclaimer}</p>
      </div>

      <div className="vachan-step-actions">
        <button
          type="button"
          className="vachan-primary-btn"
          disabled={state.overflowError || !snap}
          onClick={() =>
            dispatch({
              type: 'PROCEED_TO_BORROWER_HANDOFF',
              revision: state.reviewRevision,
            })
          }
        >
          {isHi ? 'दोनों पक्षों की पुष्टि शुरू करें →' : 'Proceed to confirmations →'}
        </button>
      </div>
    </section>
  );
};
