import React from 'react';
import type { ScreenId } from './HomeScreen';

interface PlaceholderScreenProps {
  screen: ScreenId;
  language: 'hi' | 'en';
  onBack: () => void;
}

export const PlaceholderScreen: React.FC<PlaceholderScreenProps> = ({
  screen,
  language,
  onBack,
}) => {
  const isHi = language === 'hi';

  const details: Record<
    Exclude<ScreenId, 'home' | 'voice'>,
    { title: string; pass: string; note: string }
  > = {
    create: {
      title: isHi ? 'नया वचन बनाएँ' : 'Make an agreement',
      pass: isHi ? 'चरण २ एवं ३ (योजनाबद्ध)' : 'Pass 2 & Pass 3 (Planned)',
      note: isHi
        ? 'आवाज़ और टाइपिंग द्वारा वार्तालाप तथा सत्यापन इंटरफ़ेस आगामी चरणों में आएगा। चरण १ में मूल वित्तीय गणित और सुरक्षा इंजन पूरी तरह सक्रिय हैं।'
        : 'The conversational speech/typing intake flow arrives in Pass 2 (language engine) & Pass 3 (conversation reducer). The underlying finance and cryptographic trust engines are completed and tested in Pass 1.',
    },
    demo: {
      title: isHi ? 'वचन का अनुभव करें' : 'Experience Vachan',
      pass: isHi ? 'चरण ४ (योजनाबद्ध)' : 'Pass 4 (Planned)',
      note: isHi
        ? 'वास्तविक इंजन द्वारा संचालित सिम्युलेटेड डेमो मोड चरण ४ में उपलब्ध होगा।'
        : 'The interactive demo mode will run real engine vectors in Pass 4. The 17 deterministic test vectors are verified in Pass 1.',
    },
    verify: {
      title: isHi ? 'वचन सत्यापित करें' : 'Verify an agreement',
      pass: isHi ? 'चरण ३ (योजनाबद्ध)' : 'Pass 3 (Planned)',
      note: isHi
        ? 'फ़ाइल अपलोड एवं सत्यापन यूआई चरण ३ में आएगा। हालांकि, ९-चरणीय डिजिटल सत्यापन तर्क (P-256 हस्ताक्षर एवं रिकॉर्ड हैश) चरण १ में पूरी तरह लागू और परीक्षित है।'
        : 'The file upload UI arrives in Pass 3. The underlying 9-step cryptographic verification engine (P-256 ECDSA, SHA-256, canonical JSON, recomputation) is fully implemented and passes all test vectors in Pass 1.',
    },
  };

  const current = screen !== 'home' && screen !== 'voice' ? details[screen] : details.create;

  return (
    <main className="vachan-placeholder">
      <div className="vachan-placeholder-card">
        <span className="vachan-badge">{current.pass}</span>
        <h2 className="vachan-placeholder-title">{current.title}</h2>
        <p className="vachan-placeholder-note">{current.note}</p>

        <button
          type="button"
          className="vachan-back-btn"
          onClick={onBack}
        >
          ← {isHi ? 'मुख्य पृष्ठ पर लौटें' : 'Back to Home'}
        </button>
      </div>
    </main>
  );
};
