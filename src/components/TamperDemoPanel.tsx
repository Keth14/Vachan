import React, { useState } from 'react';
import { verifyPackage, type VerifyResult } from '../engines/trust/verify';
import type { ExportPackage } from '../engines/trust/schema';
import { exactRupeesToPaise, formatINR } from '../engines/conversation/formatting';

interface Props {
  pkg: ExportPackage;
  language: 'hi' | 'en';
  onClose?: () => void;
}

export const TamperDemoPanel: React.FC<Props> = ({ pkg, language, onClose }) => {
  const isHi = language === 'hi';
  const originalRupees = String(pkg.record.terms.principalPaise / 100);
  const [tamperedRupees, setTamperedRupees] = useState(
    String(pkg.record.terms.principalPaise / 100 + 1000)
  );
  const [tamperResult, setTamperResult] = useState<VerifyResult | null>(null);
  const [inputError, setInputError] = useState<string | null>(null);

  const handleRunTamper = (e: React.FormEvent) => {
    e.preventDefault();
    setInputError(null);

    const newPaise = exactRupeesToPaise(tamperedRupees);
    if (newPaise === null) {
      setInputError(
        isHi
          ? 'कृपया एक मान्य संख्या लिखें (जैसे 15000)।'
          : 'Please enter a valid rupee amount (e.g. 15000).'
      );
      return;
    }

    // Deep in-memory copy; original package is never mutated
    const copy = structuredClone(pkg);
    copy.record.terms.principalPaise = newPaise;

    // Run through the real independent verifyPackage engine without re-signing
    const result = verifyPackage(JSON.stringify(copy));
    setTamperResult(result);
  };

  return (
    <div className="vachan-tamper-panel" role="region" aria-label={isHi ? 'छेड़छाड़ परीक्षण (डेमो)' : 'Tamper demonstration'}>
      <div className="vachan-tamper-header">
        <div>
          <span className="vachan-badge">
            {isHi ? 'केवल परीक्षण प्रति (मूल फ़ाइल सुरक्षित है)' : 'Demonstration copy only · Original unchanged'}
          </span>
          <h3>{isHi ? 'छेड़छाड़ का परीक्षण करें (Try tampering)' : 'Try tampering with a signed value'}</h3>
        </div>
        {onClose && (
          <button type="button" className="vachan-link-btn" onClick={onClose}>
            {isHi ? 'बंद करें' : 'Close'}
          </button>
        )}
      </div>

      <p className="vachan-prose">
        {isHi
          ? `मूल रिकॉर्ड में मूल रकम ${formatINR(pkg.record.terms.principalPaise)} है। नीचे बदली गई प्रति में रकम बदलकर दोबारा जाँचें कि डिजिटल हस्ताक्षर इसे कैसे पकड़ता है।`
          : `The original signed record states ${formatINR(pkg.record.terms.principalPaise)} (₹${originalRupees}). Change the principal in this in-memory copy without re-signing, then run Verify again.`}
      </p>

      <form onSubmit={handleRunTamper} className="vachan-form">
        <div className="vachan-field">
          <label htmlFor="tamper-principal-input" className="vachan-label">
            {isHi ? 'छेड़छाड़ की गई मूल रकम (₹ में)' : 'Modified principal in copy (₹)'}
          </label>
          <input
            id="tamper-principal-input"
            type="text"
            inputMode="decimal"
            className="vachan-input"
            value={tamperedRupees}
            onChange={(e) => setTamperedRupees(e.target.value)}
          />
        </div>
        {inputError && <p className="vachan-field-error" role="alert">{inputError}</p>}

        <button type="submit" className="vachan-danger-btn">
          {isHi ? 'दोबारा सत्यापित करें (Verify again)' : 'Verify again'}
        </button>
      </form>

      {tamperResult && (
        <div
          className={`vachan-verify-result ${tamperResult.valid ? 'valid' : 'invalid'}`}
          role="status"
          aria-live="polite"
        >
          {tamperResult.valid ? (
            <p>
              {isHi
                ? 'रकम मूल मान के बराबर थी, इसलिए रिकॉर्ड वैध है।'
                : 'The value matches the original signed record, so integrity verified.'}
            </p>
          ) : (
            <div>
              <strong>
                {isHi ? 'छेड़छाड़ पकड़ी गई:' : 'Tampering detected:'} {tamperResult.code}
              </strong>
              <p>{tamperResult.message}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
