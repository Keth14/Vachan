import React from 'react';
import type { AgreementState, ConversationAction } from '../../engines/conversation/types';

interface Props {
  role: 'borrower' | 'lender';
  state: AgreementState;
  dispatch: React.Dispatch<ConversationAction>;
}

export const HandoffView: React.FC<Props> = ({ role, state, dispatch }) => {
  const isHi = state.language === 'hi-IN';
  const name = role === 'borrower' ? state.parties.borrowerName : state.parties.lenderName;

  const handleConfirmHandoff = () => {
    dispatch({
      type: role === 'borrower' ? 'CONFIRM_BORROWER_HANDOFF' : 'CONFIRM_LENDER_HANDOFF',
      revision: state.reviewRevision,
    });
  };

  return (
    <section className="vachan-step-card vachan-handoff-card" aria-labelledby="handoff-heading">
      <div className="vachan-step-eyebrow">
        {isHi
          ? role === 'borrower' ? 'फ़ोन दें · उधार लेने वाला' : 'फ़ोन दें · उधार देने वाला'
          : role === 'borrower' ? 'Handoff · Borrower' : 'Handoff · Lender'}
      </div>
      <h2 id="handoff-heading" className="vachan-step-title">
        {isHi ? `फ़ोन ${name} को दें।` : `Pass the phone to ${name}.`}
      </h2>

      <p className="vachan-prose">
        {isHi
          ? 'आगे बढ़ने से पहले संबंधित व्यक्ति का स्वयं बटन दबाना ज़रूरी है। यह केवल स्वयं-घोषित कदम है, पहचान का सत्यापन नहीं।'
          : 'The named participant must tap below before continuing. This is a self-declared handoff, not identity verification, and does not confirm agreement yet.'}
      </p>

      <div className="vachan-step-actions">
        <button
          type="button"
          className="vachan-primary-btn"
          onClick={handleConfirmHandoff}
        >
          {isHi ? `मैं ${name} हूँ` : `I am ${name}`}
        </button>
      </div>
    </section>
  );
};
