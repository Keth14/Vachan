import React, { useState, useEffect } from 'react';
import { verifyPackage, type VerifyResult, type VerifyErrorCode } from '../engines/trust/verify';
import type { ExportPackage } from '../engines/trust/schema';
import { formatINR, amountToWords, repaymentDuration } from '../engines/conversation/formatting';
import { getAppendixAStrings } from '../engines/conversation/strings';
import { TamperDemoPanel } from './TamperDemoPanel';

interface Props {
  language: 'hi' | 'en';
  initialPackage?: ExportPackage | null;
  onBack: () => void;
}

const MAX_BYTES = 204800; // 200 KiB per SPEC 11.5

function explainErrorCode(code: VerifyErrorCode, isHi: boolean): string {
  switch (code) {
    case 'E_TOO_LARGE':
      return isHi
        ? 'फ़ाइल 200 KB से बड़ी है, इसलिए इसे पढ़ा नहीं गया।'
        : 'File exceeds the 204,800-byte size limit and was rejected before reading.';
    case 'E_FORMAT':
      return isHi
        ? 'फ़ाइल मान्य UTF-8 JSON नहीं है।'
        : 'File is not valid UTF-8 JSON.';
    case 'E_SCHEMA_VERSION':
      return isHi
        ? 'यह रिकॉर्ड संस्करण Vachan v0.1 द्वारा समर्थित नहीं है।'
        : 'This record uses an unsupported schema version.';
    case 'E_SCHEMA':
      return isHi
        ? 'फ़ाइल की संरचना Vachan रिकॉर्ड प्रारूप से मेल नहीं खाती (या अनधिकृत/अपूर्ण फ़ील्ड मौजूद हैं)।'
        : 'File structure does not match the Vachan agreement schema or contains non-canonical/unknown fields.';
    case 'E_HASH_MISMATCH':
      return isHi
        ? 'रिकॉर्ड की सामग्री बदल दी गई है — रिकॉर्ड हैश मूल मान से मेल नहीं खाता।'
        : 'The record contents have changed — the recomputed record hash does not match.';
    case 'E_SIGNATURE_INVALID':
      return isHi
        ? 'डिजिटल हस्ताक्षर अमान्य है — या तो फ़ाइल बदली गई है या हस्ताक्षर गलत है।'
        : 'The digital signature is invalid for this record hash and public key.';
    case 'E_COMPUTE_MISMATCH':
      return isHi
        ? 'रिकॉर्ड में दर्ज कुल रकम या ब्याज की गणना शर्तों से मेल नहीं खाती।'
        : 'The stored interest or total repayment does not match deterministic recomputation.';
    case 'E_CONFIRMATIONS_INVALID':
      return isHi
        ? 'दोनों पक्षों की आवश्यक पुष्टि या टर्म-हैश मेल नहीं खाते।'
        : 'The borrower and lender confirmations are incomplete or bound to a different terms hash.';
  }
}

export const VerifyScreen: React.FC<Props> = ({ language, initialPackage, onBack }) => {
  const isHi = language === 'hi';
  const appA = getAppendixAStrings(language);

  const [verifyResult, setVerifyResult] = useState<VerifyResult | null>(null);
  const [verifiedPkg, setVerifiedPkg] = useState<ExportPackage | null>(null);
  const [selectedFileName, setSelectedFileName] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [showTamper, setShowTamper] = useState(false);

  useEffect(() => {
    if (initialPackage) {
      const res = verifyPackage(JSON.stringify(initialPackage));
      setVerifyResult(res);
      setVerifiedPkg(res.valid ? initialPackage : null);
      setSelectedFileName(`vachan-${initialPackage.record.agreementId.slice(0, 8)}.json`);
    }
  }, [initialPackage]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setReadError(null);
    setShowTamper(false);
    setVerifiedPkg(null);
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFileName(file.name);

    // Check file size BEFORE reading into memory
    if (file.size > MAX_BYTES) {
      setVerifyResult({
        valid: false,
        code: 'E_TOO_LARGE',
        message: `File is ${file.size} bytes (max ${MAX_BYTES} bytes)`,
      });
      return;
    }

    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      // Pass raw bytes directly without pre-parsing or normalizing
      const res = verifyPackage(bytes);
      setVerifyResult(res);
      if (res.valid) {
        const text = new TextDecoder().decode(bytes);
        setVerifiedPkg(JSON.parse(text) as ExportPackage);
      }
    } catch {
      setVerifyResult(null);
      setReadError(
        isHi
          ? 'फ़ाइल पढ़ने में त्रुटि हुई। कृपया दोबारा चुनें।'
          : 'Could not read the selected file. Please try selecting another file.'
      );
    }
  };

  const validDetails = verifyResult?.valid ? verifyResult.details : null;

  return (
    <main className="vachan-flow-container">
      <section className="vachan-step-card" aria-labelledby="verify-heading">
        <div className="vachan-step-eyebrow">
          {isHi ? 'स्वतंत्र सत्यापन' : 'Independent verification'}
        </div>
        <h2 id="verify-heading" className="vachan-step-title">
          {isHi ? 'वचन फ़ाइल सत्यापित करें' : 'Verify an agreement file'}
        </h2>

        <p className="vachan-prose">
          {isHi
            ? 'कोई भी डाउनलोड की गई Vachan JSON फ़ाइल चुनें। जाँच आपके ही ब्राउज़र में बिना इंटरनेट या खाते के होती है।'
            : 'Select any exported Vachan JSON file. Verification runs independently in your browser with no account or network request.'}
        </p>

        <div className="vachan-field">
          <label htmlFor="verify-file-input" className="vachan-label">
            {isHi ? 'वचन JSON फ़ाइल चुनें' : 'Choose Vachan JSON file'}
          </label>
          <input
            id="verify-file-input"
            type="file"
            accept=".json,application/json"
            className="vachan-file-input"
            onChange={handleFileChange}
          />
          {selectedFileName && (
            <p className="vachan-subtext">
              {isHi ? 'चुनी गई फ़ाइल:' : 'Selected file:'} <strong>{selectedFileName}</strong>
            </p>
          )}
        </div>

        {readError && (
          <div className="vachan-error-banner" role="alert">
            {readError}
          </div>
        )}

        {verifyResult && !verifyResult.valid && (
          <div className="vachan-verify-result invalid" role="alert" aria-live="assertive">
            <h3>
              {isHi ? 'सत्यापन विफल:' : 'Verification failed:'} <code>{verifyResult.code}</code>
            </h3>
            <p>{explainErrorCode(verifyResult.code, isHi)}</p>
            <p className="vachan-subtext">{verifyResult.message}</p>
          </div>
        )}

        {validDetails && (
          <div className="vachan-verify-result valid" role="status" aria-live="polite">
            <h3>
              {isHi
                ? 'सत्यता सत्यापित। हस्ताक्षर होने के बाद रिकॉर्ड में कोई बदलाव नहीं हुआ है।'
                : 'Integrity verified. The record has not changed since it was signed.'}
            </h3>

            <div className="vachan-info-box">
              <p>
                <strong>{appA.verifyValidNote}</strong>
              </p>
            </div>

            {validDetails.record.mode === 'demo' && (
              <div className="vachan-notice-banner">
                <strong>
                  {isHi ? 'अनुकरण (Simulated / Demo) रिकॉर्ड' : 'Simulated / Demo record'}
                </strong>
              </div>
            )}

            <div className="vachan-fingerprint-box">
              <div>
                <span className="vachan-fp-label">
                  {isHi ? 'फ़िंगरप्रिंट (Fingerprint)' : 'Agreement fingerprint'}
                </span>
                <strong className="vachan-fp-code">{validDetails.agreementFingerprint}</strong>
              </div>
              <div>
                <span className="vachan-fp-label">
                  {isHi ? 'साइनिंग कुंजी आईडी (Signer Key ID)' : 'Signer key ID'}
                </span>
                <strong className="vachan-fp-code">{validDetails.signerKeyId}</strong>
              </div>
            </div>

            <dl className="vachan-review-list">
              <div className="vachan-review-row">
                <dt>{isHi ? 'मोड' : 'Mode'}</dt>
                <dd>{validDetails.record.mode === 'demo' ? 'Simulated (demo)' : 'Live'}</dd>
              </div>
              <div className="vachan-review-row">
                <dt>{isHi ? 'पक्ष (स्वयं घोषित)' : 'Parties (self-declared)'}</dt>
                <dd>
                  {validDetails.record.parties.lender.name} ({isHi ? 'देने वाला' : 'Lender'}) →{' '}
                  {validDetails.record.parties.borrower.name} ({isHi ? 'लेने वाला' : 'Borrower'})
                </dd>
              </div>
              <div className="vachan-review-row">
                <dt>{isHi ? 'मूल रकम' : 'Principal'}</dt>
                <dd>{formatINR(validDetails.record.terms.principalPaise)}</dd>
              </div>
              <div className="vachan-review-row">
                <dt>{isHi ? 'ब्याज दर व तरीका' : 'Rate & method'}</dt>
                <dd>
                  {validDetails.record.terms.fixedRepaymentPaise !== undefined
                    ? (isHi ? 'तय वापसी रकम' : 'Fixed repayment amount')
                    : validDetails.record.terms.rateBps === 0
                    ? '0% (zero interest)'
                    : `${validDetails.record.terms.rateBps / 100}% / ${validDetails.record.terms.ratePeriod} (${validDetails.record.terms.method})`}
                </dd>
              </div>
              <div className="vachan-review-row">
                <dt>{isHi ? 'अवधि' : 'Duration'}</dt>
                <dd>{repaymentDuration(validDetails.record.terms.durationMonths, validDetails.record.terms.durationDays, language)}</dd>
              </div>
              <div className="vachan-review-row">
                <dt>{isHi ? 'कुल लौटाई जाने वाली रकम' : 'Total repayment'}</dt>
                <dd>
                  <strong>{formatINR(validDetails.record.computed.totalPaise)}</strong>{' '}
                  <span className="vachan-subtext">
                    ({amountToWords(validDetails.record.computed.totalPaise, language)})
                  </span>
                </dd>
              </div>
              <div className="vachan-review-row">
                <dt>{isHi ? 'पैसे मिलने की स्थिति' : 'Disbursement'}</dt>
                <dd>{appA.disbursementStatus(validDetails.record.disbursement.status)}</dd>
              </div>
              <div className="vachan-review-row">
                <dt>{isHi ? 'रकम जाँच परिणाम' : 'Repayment check'}</dt>
                <dd>{appA.comprehensionOutcome(validDetails.record.comprehension.result)}</dd>
              </div>
            </dl>

            <div className="vachan-info-box">
              <p>{validDetails.record.notRecorded}</p>
              <p>
                {validDetails.record.disclaimers.identity}{' '}
                {validDetails.record.disclaimers.legal}{' '}
                {validDetails.record.disclaimers.time}
              </p>
            </div>

            <div className="vachan-step-actions">
              <button
                type="button"
                className="vachan-secondary-btn"
                onClick={() => setShowTamper((prev) => !prev)}
              >
                {isHi ? 'छेड़छाड़ का परीक्षण करें (Try tampering)' : 'Try tampering'}
              </button>
            </div>

            {showTamper && verifiedPkg && (
              <TamperDemoPanel
                pkg={verifiedPkg}
                language={language}
                onClose={() => setShowTamper(false)}
              />
            )}
          </div>
        )}

        <div className="vachan-step-actions">
          <button type="button" className="vachan-link-btn" onClick={onBack}>
            {isHi ? '← मुख्य पृष्ठ पर लौटें' : '← Back to Home'}
          </button>
        </div>
      </section>
    </main>
  );
};
