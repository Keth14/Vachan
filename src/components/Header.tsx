import React from 'react';

interface HeaderProps {
  language: 'hi' | 'en';
  onLanguageChange: (lang: 'hi' | 'en') => void;
}

export const Header: React.FC<HeaderProps> = ({ language, onLanguageChange }) => {
  return (
    <header className="vachan-header">
      <div className="vachan-header-inner">
        <div className="vachan-brand" aria-label="Vachan home">
          <span className="vachan-brand-deva">वचन</span>
          <span className="vachan-brand-sep">·</span>
          <span className="vachan-brand-latn">Vachan</span>
        </div>

        <div className="vachan-lang-toggle" role="group" aria-label="Language selection">
          <button
            type="button"
            className={`vachan-lang-btn ${language === 'hi' ? 'active' : ''}`}
            onClick={() => onLanguageChange('hi')}
            aria-pressed={language === 'hi'}
          >
            हिन्दी
          </button>
          <span className="vachan-lang-divider" aria-hidden="true">/</span>
          <button
            type="button"
            className={`vachan-lang-btn ${language === 'en' ? 'active' : ''}`}
            onClick={() => onLanguageChange('en')}
            aria-pressed={language === 'en'}
          >
            English
          </button>
        </div>
      </div>
    </header>
  );
};
