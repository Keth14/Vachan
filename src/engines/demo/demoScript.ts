import type { DisbursementStatus } from '../conversation/types';

export interface DemoConfig {
  lenderName: string;
  borrowerName: string;
  principalRupees: string;
  ratePercent: string;
  ratePeriod: 'month' | 'year';
  method: 'simple' | 'compound_monthly';
  durationMonths: string;
  disbursementStatus: DisbursementStatus;
}

export const DEFAULT_DEMO_CONFIG: DemoConfig = {
  lenderName: 'Test Lender',
  borrowerName: 'Test Borrower',
  principalRupees: '17850',
  ratePercent: '1.75',
  ratePeriod: 'month',
  method: 'simple',
  durationMonths: '7',
  disbursementStatus: 'received_in_full',
};

/**
 * Generates parser-compatible sample utterances from the judge-editable demo config.
 * Deliberately omits the rate period in the initial collection utterance for nonzero rates
 * so the demo demonstrates the missing-period clarification step (Pass 4 §13).
 */
export function buildDemoUtterances(config: DemoConfig): {
  collectUtterance: string;
  periodClarifyUtterance?: string;
  isZeroInterest: boolean;
} {
  const rateNum = Number(config.ratePercent);
  const isZero = rateNum === 0;

  if (isZero) {
    return {
      collectUtterance: `${config.principalRupees} rupees zero interest for ${config.durationMonths} months`,
      isZeroInterest: true,
    };
  }

  const methodText =
    config.method === 'simple' ? 'simple interest' : 'compound';

  return {
    collectUtterance: `${config.principalRupees} rupees, ${config.ratePercent} percent, ${methodText}, ${config.durationMonths} months`,
    periodClarifyUtterance: config.ratePeriod === 'month' ? 'monthly' : 'yearly',
    isZeroInterest: false,
  };
}
