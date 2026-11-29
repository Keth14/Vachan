/**
 * Vachan Language Engine — Core Domain Types
 * Pure, deterministic natural language extraction types for voice transcripts & typed text.
 */

export type RatePeriod = 'month' | 'year' | 'none';
export type RateMethod = 'simple' | 'compound_monthly' | 'none';

export type ExpectedField =
  | 'principal'
  | 'rate'
  | 'ratePeriod'
  | 'method'
  | 'durationMonths';

export interface NormalizedInput {
  raw: string;
  normalized: string;
  tokens: string[];
  hasMalformedGrouping: boolean;
}

export type NumberParseErrorCode =
  | 'OUT_OF_RANGE'
  | 'BELOW_MINIMUM'
  | 'UNSUPPORTED_PRECISION'
  | 'AMBIGUOUS'
  | 'MALFORMED_GROUPING'
  | 'NEGATIVE_NOT_ALLOWED'
  | 'UNRECOGNIZED';

export type NumberParseResult =
  | {
      status: 'valid';
      value: number; // safe integer or exact decimal as number
      paise?: number; // integer paise if monetary
      decimalPlaces: number;
      rawMatched: string;
    }
  | {
      status: 'ambiguous';
      candidates: number[];
      rawMatched: string;
      reason: string;
    }
  | {
      status: 'error';
      code: NumberParseErrorCode;
      message: string;
      rawMatched?: string;
    };

export type UnsupportedDurationUnit =
  | 'days'
  | 'weeks'
  | 'calendar_date'
  | 'unknown';

export interface ExtractedTerms {
  principalPaise?: number;
  rateBps?: number;
  ratePeriod?: RatePeriod | 'missing';
  method?: RateMethod;
  durationMonths?: number;
  unclassifiedNumbers: Array<{ value: number; raw: string }>;
  ambiguities: Array<{
    field: string;
    candidates: any[];
    reason: string;
  }>;
  unsupportedUnits: Array<{
    unit: UnsupportedDurationUnit;
    raw: string;
  }>;
  errors: Array<{
    code: string;
    message: string;
    field?: string;
  }>;
}

export type ConsentIntent = 'yes' | 'no' | 'unclear';

export interface ConsentResult {
  intent: ConsentIntent;
  normalized: string;
  matchedPhrase?: string;
  wordCount: number;
  isSilence: boolean;
  reason?: string;
}

export interface ExistingTerms {
  principalPaise?: number;
  rateBps?: number;
  ratePeriod?: RatePeriod;
  method?: RateMethod;
  durationMonths?: number;
  disbursementStatus?: 'received_in_full' | 'not_yet_received';
}

export interface ContradictionItem {
  field: 'principalPaise' | 'rateBps' | 'ratePeriod' | 'method' | 'durationMonths' | 'disbursementStatus';
  existingValue: any;
  proposedValue: any;
  reason: string;
}

export interface ContradictionCheckResult {
  hasContradiction: boolean;
  contradictions: ContradictionItem[];
}
