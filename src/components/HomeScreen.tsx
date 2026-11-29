import React from 'react';
import type { PersistedDraft } from '../engines/draft/draft';
import { formatINR } from '../engines/conversation/formatting';

export type ScreenId = 'home' | 'voice' | 'create' | 'demo' | 'verify';

interface HomeScreenProps {
  language: 'hi' | 'en';
  onNavigate: (screen: ScreenId) => void;
  pendingDraft?: PersistedDraft | null;
  onResumeDraft?: () => void;
  onDiscardDraft?: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  language,
  onNavigate,
  pendingDraft,
  onResumeDraft,
  onDiscardDraft,
}) => {
  const isHi = language === 'hi';

  const strings = {
    tagline: isHi
      ? 'हर वादे का एक पक्का हिसाब होना चाहिए।'
      : 'Every promise deserves a record.',
    subtitle: isHi
      ? 'बोलकर तय किया गया आपसी ऋण — दोनों पक्षों की स्पष्ट सहमति और डिजिटल सुरक्षा के साथ।'
      : 'A voice-first record of a spoken personal loan — transparent, mutually confirmed, and independently verifiable.',
    actions: {
      create: {
        title: isHi ? '1. नया वचन बनाएँ' : '1. Make an agreement',
        desc: isHi
          ? 'ऋण की शर्तें बोलकर या लिखकर तय करें और दोनों पक्षों से पुष्टि लें।'
          : 'Record terms together by voice or typing with dual confirmations.',
      },
      demo: {
        title: isHi ? '2. वचन का अनुभव करें' : '2. Experience Vachan',
        desc: isHi
          ? 'नमूना बातचीत के ज़रिए पूरी प्रक्रिया को समझें और परखें।'
          : 'Explore a simulated agreement walkthrough driven by the real engine.',
      },
      verify: {
        title: isHi ? '3. वचन सत्यापित करें' : '3. Verify an agreement',
        desc: isHi
          ? 'पहले से सहेजी गई फ़ाइल की सत्यता और डिजिटल हस्ताक्षर की जाँच करें।'
          : 'Check any exported agreement JSON for tampering without needing an account.',
      },
    },
    badge: isHi ? 'वचन v0.1' : 'Vachan v0.1',
    disclaimer: isHi
      ? 'वचन कानूनी सलाह नहीं है। नाम स्वयं घोषित हैं और सत्यापित नहीं हैं।'
      : 'Vachan is a record of what was spoken. Names are self-declared. Not legal advice.',
  };

  return (
    <main className="vachan-home">
      {pendingDraft && (
        <section className="vachan-draft-banner" aria-label={isHi ? 'अधूरा मसौदा' : 'Saved draft'}>
          <div className="vachan-draft-info">
            <strong>
              {isHi ? 'अधूरा वचन मसौदा मिला' : 'Unfinished agreement draft found'}
            </strong>
            <p className="vachan-subtext">
              {pendingDraft.parties.lenderName && pendingDraft.parties.borrowerName
                ? `${pendingDraft.parties.lenderName} → ${pendingDraft.parties.borrowerName}`
                : isHi ? 'पक्षों के नाम दर्ज किए जा रहे थे' : 'Participant setup in progress'}
              {pendingDraft.acceptedTerms.principalPaise !== undefined
                ? ` · ${formatINR(pendingDraft.acceptedTerms.principalPaise)}`
                : ''}
            </p>
            <p className="vachan-subtext">
              {isHi
                ? 'यह मसौदा इस ब्राउज़र में बिना एन्क्रिप्शन के सहेजा गया है (24 घंटे में समाप्त होगा)।'
                : 'Stored unencrypted in this browser (expires after 24 hours). Both participants must consent again to resume.'}
            </p>
          </div>
          <div className="vachan-secondary-row">
            <button type="button" className="vachan-primary-btn" onClick={onResumeDraft}>
              {isHi ? 'जारी रखें (Resume)' : 'Resume draft'}
            </button>
            <button type="button" className="vachan-link-btn danger" onClick={onDiscardDraft}>
              {isHi ? 'हटाएँ (Discard)' : 'Discard draft'}
            </button>
          </div>
        </section>
      )}
      <div className="vachan-hero">
        <h1 className="vachan-title">
          <span className="vachan-title-deva">वचन</span>
          <span className="vachan-title-dot">·</span>
          <span className="vachan-title-latn">Vachan</span>
        </h1>
        <p className="vachan-tagline">{strings.tagline}</p>
        <p className="vachan-subtitle">{strings.subtitle}</p>
      </div>

      <div className="vachan-mic-hero-wrap">
        <button
          type="button"
          className="vachan-mic-hero-btn"
          onClick={() => onNavigate('voice')}
          aria-label={isHi ? 'बातचीत शुरू करें' : 'Start a conversation'}
        >
          <span className="vachan-mic-hero-orb" aria-hidden="true">🎤</span>
          <span className="vachan-mic-hero-title">
            {isHi ? 'बातचीत शुरू करें' : 'Start a conversation'}
          </span>
          <span className="vachan-mic-hero-desc">
            {isHi
              ? 'माइक्रोफ़ोन दबाएँ और आपस में बात करके वचन बनाएँ'
              : 'Tap the microphone and talk together'}
          </span>
        </button>
      </div>

      <nav className="vachan-actions" aria-label="Primary actions">
        <button
          type="button"
          className="vachan-action-card primary-card"
          onClick={() => onNavigate('create')}
        >
          <div className="vachan-card-content">
            <span className="vachan-card-title">{strings.actions.create.title}</span>
            <span className="vachan-card-desc">{strings.actions.create.desc}</span>
          </div>
          <span className="vachan-card-arrow" aria-hidden="true">→</span>
        </button>

        <button
          type="button"
          className="vachan-action-card"
          onClick={() => onNavigate('demo')}
        >
          <div className="vachan-card-content">
            <span className="vachan-card-title">{strings.actions.demo.title}</span>
            <span className="vachan-card-desc">{strings.actions.demo.desc}</span>
          </div>
          <span className="vachan-card-arrow" aria-hidden="true">→</span>
        </button>

        <button
          type="button"
          className="vachan-action-card"
          onClick={() => onNavigate('verify')}
        >
          <div className="vachan-card-content">
            <span className="vachan-card-title">{strings.actions.verify.title}</span>
            <span className="vachan-card-desc">{strings.actions.verify.desc}</span>
          </div>
          <span className="vachan-card-arrow" aria-hidden="true">→</span>
        </button>
      </nav>

      <footer className="vachan-footer">
        <p className="vachan-disclaimer">{strings.disclaimer}</p>
      </footer>
    </main>
  );
};
