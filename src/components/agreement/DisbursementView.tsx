import React from 'react';
import { getAppendixAStrings } from '../../engines/conversation/strings';
import type { AgreementState, ConversationAction } from '../../engines/conversation/types';

interface Props {
  state: AgreementState;
  dispatch: React.Dispatch<ConversationAction>;
}

export const DisbursementView: React.FC<Props> = ({ state, dispatch }) => {
  const lang = state.language === 'hi-IN' ? 'hi' : 'en';
  const isHi = lang === 'hi';
  const appA = getAppendixAStrings(lang);

  return (
    <section className="vachan-step-card" aria-labelledby="disbursement-heading">
      <div className="vachan-step-eyebrow">
        {isHi ? 'चरण 4 · पैसे की स्थिति' : 'Step 4 · Disbursement status'}
      </div>
      <h2 id="disbursement-heading" className="vachan-step-title">
        {appA.askDisbursement(state.parties.borrowerName)}
      </h2>

      <p className="vachan-prose">
        {isHi
          ? 'समीक्षा से पहले यह तय करना ज़रूरी है कि क्या पूरा पैसा मिल गया है या अभी मिलना बाकी है। Vachan तारीख़ दर्ज नहीं करता — यदि पैसा अभी नहीं मिला है, तो अवधि अभी शुरू नहीं हुई है।'
          : 'Before reviewing, confirm whether the full loan amount has been received. Vachan does not record the actual receipt date; if the money has not yet been received, the repayment period has not started.'}
      </p>

      <div className="vachan-consent-grid" role="group" aria-label={isHi ? 'पैसे मिलने की स्थिति' : 'Disbursement status'}>
        <button
          type="button"
          className="vachan-choice-btn"
          onClick={() => dispatch({ type: 'SUBMIT_DISBURSEMENT', status: 'received_in_full' })}
        >
          {isHi ? 'पूरा पैसा मिल गया (Received in full)' : 'Received in full'}
        </button>

        <button
          type="button"
          className="vachan-choice-btn"
          onClick={() => dispatch({ type: 'SUBMIT_DISBURSEMENT', status: 'not_yet_received' })}
        >
          {isHi ? 'अभी नहीं मिला (Not yet received)' : 'Not yet received'}
        </button>

        <button
          type="button"
          className="vachan-choice-btn subtle"
          onClick={() => dispatch({ type: 'REJECT_PARTIAL_DISBURSEMENT' })}
        >
          {isHi ? 'आंशिक / थोड़ा पैसा मिला' : 'Received in part (partial)'}
        </button>
      </div>
    </section>
  );
};
