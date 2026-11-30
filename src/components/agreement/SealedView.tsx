import React, { useState } from 'react';
import {
  formatAgreementFingerprint,
  formatSignerKeyId,
} from '../../engines/trust/crypto';
import { formatINR, amountToWords } from '../../engines/conversation/formatting';
import { getAppendixAStrings } from '../../engines/conversation/strings';
import type { ExportPackage } from '../../engines/trust/schema';
import { TamperDemoPanel } from '../TamperDemoPanel';

interface Props {
  pkg: ExportPackage;
  language: 'hi' | 'en';
  onVerifyPackage: (pkg: ExportPackage) => void;
  onReturnHome: () => void;
}

export const SealedView: React.FC<Props> = ({
  pkg,
  language,
  onVerifyPackage,
  onReturnHome,
}) => {
  const isHi = language === 'hi';
  const appA = getAppendixAStrings(language);
  const [showTamper, setShowTamper] = useState(false);

  const { record } = pkg;
  const fingerprint = formatAgreementFingerprint(pkg.recordHash);
  const signerKeyId = formatSignerKeyId(pkg.signature.publicKey);
  const fileName = `vachan-${record.agreementId.slice(0, 8)}.json`;

  const handleDownload = () => {
    const json = JSON.stringify(pkg, null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 100);
  };

  return (
    <section className="vachan-step-card vachan-sealed-card" aria-labelledby="sealed-heading">
      <div className="vachan-sealed-wordmark">
        <span className="vachan-title-deva">वचन</span>
        <span className="vachan-title-dot">·</span>
        <span className="vachan-title-latn">Vachan</span>
      </div>

      <div className="vachan-badge success">
        {isHi ? 'हस्ताक्षरित और सील किया गया रिकॉर्ड' : 'Signed & sealed record'}
      </div>
      <h2 id="sealed-heading" className="vachan-step-title">
        {isHi ? 'आपका वचन रिकॉर्ड तैयार है' : 'Your agreement record is sealed'}
      </h2>

      <div className="vachan-fingerprint-box">
        <div>
          <span className="vachan-fp-label">
            {isHi ? 'रिकॉर्ड फ़िंगरप्रिंट (Fingerprint)' : 'Agreement fingerprint'}
          </span>
          <strong className="vachan-fp-code">{fingerprint}</strong>
        </div>
        <div>
          <span className="vachan-fp-label">
            {isHi ? 'साइनिंग कुंजी आईडी (Signer Key ID)' : 'Signer key ID'}
          </span>
          <strong className="vachan-fp-code">{signerKeyId}</strong>
        </div>
      </div>

      <dl className="vachan-review-list">
        <div className="vachan-review-row">
          <dt>{isHi ? 'पक्ष (स्वयं घोषित)' : 'Parties (self-declared)'}</dt>
          <dd>
            {record.parties.lender.name} ({isHi ? 'देने वाला' : 'Lender'}) →{' '}
            {record.parties.borrower.name} ({isHi ? 'लेने वाला' : 'Borrower'})
          </dd>
        </div>
        <div className="vachan-review-row">
          <dt>{isHi ? 'मूल रकम' : 'Principal'}</dt>
          <dd>{formatINR(record.terms.principalPaise)}</dd>
        </div>
        <div className="vachan-review-row">
          <dt>{isHi ? 'कुल लौटाई जाने वाली रकम' : 'Total repayment'}</dt>
          <dd>
            <strong>{formatINR(record.computed.totalPaise)}</strong>{' '}
            <span className="vachan-subtext">({amountToWords(record.computed.totalPaise, language)})</span>
          </dd>
        </div>
        {record.terms.fixedRepaymentPaise !== undefined && <div className="vachan-review-row"><dt>{isHi ? 'वापसी का तरीका' : 'Repayment arrangement'}</dt><dd>{isHi ? 'तय रकम' : 'Fixed total, no separate percentage agreed'}</dd></div>}
        <div className="vachan-review-row">
          <dt>{isHi ? 'पैसे मिलने की स्थिति' : 'Disbursement status'}</dt>
          <dd>{appA.disbursementStatus(record.disbursement.status)}</dd>
        </div>
        <div className="vachan-review-row">
          <dt>{isHi ? 'रकम जाँच परिणाम' : 'Repayment check'}</dt>
          <dd>{appA.comprehensionOutcome(record.comprehension.result)}</dd>
        </div>
        <div className="vachan-review-row">
          <dt>{isHi ? 'पुष्टि करने वाले पक्ष' : 'Confirmed by'}</dt>
          <dd>
            {record.confirmations.map((c) => `${c.role} (${c.via})`).join(' · ')}
          </dd>
        </div>
      </dl>

      <div className="vachan-info-box">
        <p>{appA.durationStart(record.terms.durationMonths, record.parties.borrower.name, record.terms.durationDays)}</p>
        <p>{record.notRecorded}</p>
        <p>{record.disclaimers.identity} {record.disclaimers.legal} {record.disclaimers.time}</p>
      </div>

      <div className="vachan-step-actions">
        <button type="button" className="vachan-primary-btn" onClick={handleDownload}>
          {isHi ? `हस्ताक्षरित रिकॉर्ड डाउनलोड करें (${fileName})` : `Download signed record (${fileName})`}
        </button>

        <div className="vachan-secondary-row">
          <button
            type="button"
            className="vachan-secondary-btn"
            onClick={() => onVerifyPackage(pkg)}
          >
            {isHi ? 'इस फ़ाइल को सत्यापित करें' : 'Verify this file'}
          </button>

          <button
            type="button"
            className="vachan-secondary-btn"
            onClick={() => setShowTamper((prev) => !prev)}
          >
            {isHi ? 'छेड़छाड़ का परीक्षण करें' : 'Try tampering'}
          </button>
        </div>

        <button type="button" className="vachan-link-btn" onClick={onReturnHome}>
          {isHi ? '← मुख्य पृष्ठ पर लौटें' : '← Return to Home'}
        </button>
      </div>

      {showTamper && (
        <TamperDemoPanel
          pkg={pkg}
          language={language}
          onClose={() => setShowTamper(false)}
        />
      )}
    </section>
  );
};
