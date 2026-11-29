import React, { useState } from 'react';
import type { AgreementState, ConversationAction } from '../../engines/conversation/types';

interface Props {
  state: AgreementState;
  dispatch: React.Dispatch<ConversationAction>;
}

export const CollectView: React.FC<Props> = ({ state, dispatch }) => {
  const isHi = state.language === 'hi-IN';
  const [text, setText] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    dispatch({
      type: 'SUBMIT_COLLECT_UTTERANCE',
      text,
      via: 'typed',
    });
  };

  return (
    <section className="vachan-step-card" aria-labelledby="collect-heading">
      <div className="vachan-step-eyebrow">
        {isHi ? 'चरण 3 · शर्तें लिखें' : 'Step 3 · Describe the loan'}
      </div>
      <h2 id="collect-heading" className="vachan-step-title">
        {isHi ? 'आप दोनों के बीच क्या तय हुआ है?' : 'What loan terms did you both agree on?'}
      </h2>

      <p className="vachan-prose">
        {isHi
          ? 'रकम, ब्याज दर (महीने या साल), ब्याज का तरीका और कितने महीनों के लिए है — एक साथ या अपनी भाषा में लिखें।'
          : 'Describe the amount, interest rate (monthly or yearly), method, and duration in months in English, Hindi, or Hinglish.'}
      </p>

      <div className="vachan-example-box">
        <span className="vachan-example-label">{isHi ? 'उदाहरण:' : 'Example:'}</span>{' '}
        <span>"10000 rupees at 2 percent per month simple interest for 12 months"</span>
      </div>

      <form onSubmit={handleSubmit} className="vachan-form">
        <div className="vachan-field">
          <label htmlFor="collect-textarea" className="vachan-label">
            {isHi ? 'ऋण का विवरण' : 'Loan details'}
          </label>
          <textarea
            id="collect-textarea"
            className="vachan-textarea"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              isHi
                ? 'जैसे: 10000 रुपये, 2 रुपये सैकड़ा हर महीने, साधारण ब्याज, 12 महीने'
                : 'e.g. 10000 rupees at 2 percent per month simple interest for 12 months'
            }
          />
        </div>

        <div className="vachan-step-actions">
          <button type="submit" className="vachan-primary-btn">
            {isHi ? 'शर्तें जाँचें →' : 'Check terms →'}
          </button>
          <button
            type="button"
            className="vachan-secondary-btn"
            onClick={() => dispatch({ type: 'SKIP_COLLECT' })}
          >
            {isHi ? 'एक-एक करके भरें' : 'Enter step by step instead'}
          </button>
        </div>
      </form>
    </section>
  );
};
