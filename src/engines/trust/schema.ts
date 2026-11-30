import { z } from 'zod';

// Full C0 and C1 control characters (U+0000 to U+001F, U+007F, U+0080 to U+009F)
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/;
const LONE_SURROGATES = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const DOUBLE_SPACE = / {2,}/;

export function isCanonicalString(s: string): boolean {
  if (typeof (s as any).isWellFormed === 'function') {
    if (!(s as any).isWellFormed()) return false;
  } else if (LONE_SURROGATES.test(s)) {
    return false;
  }

  if (s.normalize('NFC') !== s) return false;
  if (CONTROL_CHARS.test(s)) return false;
  if (s.trim() !== s) return false;
  if (DOUBLE_SPACE.test(s)) return false;

  return true;
}

export const CanonicalStringSchema = z
  .string()
  .refine(isCanonicalString, {
    message: 'string not in canonical form',
  });

// Approved constant texts (SPEC Section 6.3, 6.6, and Appendix A)
export const APPROVED_NOT_RECORDED_EN =
  'This record covers only: amount, interest, duration, one payment at the end, and whether the money was received. Anything else the parties agreed is not recorded.';

export const APPROVED_NOT_RECORDED_HI =
  'यह रिकॉर्ड सिर्फ़ रकम, ब्याज, अवधि, अंत में एक भुगतान और पैसे मिलने की स्थिति दर्ज करता है। इसके अलावा जो भी तय हुआ है, वह दर्ज नहीं है।';

export const APPROVED_DISCLAIMER_IDENTITY_EN = 'Names are self-declared and not verified.';
export const APPROVED_DISCLAIMER_IDENTITY_HI = 'नाम खुद बताए गए हैं, सत्यापित नहीं।';

export const APPROVED_DISCLAIMER_LEGAL_EN = 'Record of what was said. Not legal advice.';
export const APPROVED_DISCLAIMER_LEGAL_HI =
  'यह सिर्फ़ बातचीत का रिकॉर्ड है। नाम खुद बताए गए हैं, सत्यापित नहीं। यह कानूनी सलाह नहीं है।';

export const APPROVED_DISCLAIMER_TIME_EN = 'Timestamps are device-reported.';
export const APPROVED_DISCLAIMER_TIME_HI = 'समय डिवाइस द्वारा दर्ज है।';

export const PartySchema = z
  .object({
    name: z
      .string()
      .refine(
        (val) => {
          if (!isCanonicalString(val) || CONTROL_CHARS.test(val)) return false;
          // Count Unicode code points rather than UTF-16 code units
          const codePoints = [...val].length;
          return codePoints >= 1 && codePoints <= 40;
        },
        {
          message: 'Name must be 1 to 40 Unicode code points in canonical form without control characters',
        }
      ),
  })
  .strict();

export const PartiesSchema = z
  .object({
    lender: PartySchema,
    borrower: PartySchema,
  })
  .strict();

export const TermsSchema = z
  .object({
    principalPaise: z
      .number()
      .int()
      .min(10000, 'Principal must be at least ₹100 (10,000 paise)')
      .max(1000000000, 'Principal must be at most ₹1,00,00,000 (1 crore paise)'),
    fixedRepaymentPaise: z.number().int().min(10000).max(Number.MAX_SAFE_INTEGER).optional(),
    rateBps: z
      .number()
      .int()
      .min(0, 'Rate must be at least 0 bps')
      .max(10000, 'Rate must be at most 10,000 bps (100%)'),
    ratePeriod: z.enum(['month', 'year', 'none']),
    method: z.enum(['simple', 'compound_monthly', 'none']),
    durationMonths: z
      .number()
      .int()
      .min(0, 'Duration cannot be negative')
      .max(120, 'Duration must be at most 120 months'),
    durationDays: z.number().int().min(1).max(3650).optional(),
    durationStartsOn: z.literal('money_received'),
    repayment: z.literal('single_payment_at_end'),
  })
  .strict()
  .superRefine((terms, ctx) => {
    if (terms.durationDays !== undefined ? (terms.durationMonths !== 0 || terms.rateBps !== 0 || terms.ratePeriod !== 'none' || terms.method !== 'none') : terms.durationMonths < 1) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Use either whole months or exact days with no separate percentage interest', path: ['durationMonths'] });
    }
    if (terms.fixedRepaymentPaise !== undefined && (terms.fixedRepaymentPaise < terms.principalPaise || terms.rateBps !== 0 || terms.ratePeriod !== 'none' || terms.method !== 'none')) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid fixed repayment terms', path: ['fixedRepaymentPaise'] });
    }
    if (terms.rateBps === 0) {
      if (terms.ratePeriod !== 'none') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "When rateBps is 0, ratePeriod must be 'none'",
          path: ['ratePeriod'],
        });
      }
      if (terms.method !== 'none') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "When rateBps is 0, method must be 'none'",
          path: ['method'],
        });
      }
    } else {
      if (terms.ratePeriod !== 'month' && terms.ratePeriod !== 'year') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "For positive rate, ratePeriod must be 'month' or 'year'",
          path: ['ratePeriod'],
        });
      }
      if (terms.method !== 'simple' && terms.method !== 'compound_monthly') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "For positive rate, method must be 'simple' or 'compound_monthly'",
          path: ['method'],
        });
      }
    }
  });

export const ComputedSchema = z
  .object({
    totalPaise: z.number().int().nonnegative(),
    interestPaise: z.number().int().nonnegative(),
  })
  .strict();

export const DisbursementSchema = z
  .object({
    status: z.enum(['received_in_full', 'not_yet_received']),
  })
  .strict();

export const ComprehensionSchema = z
  .object({
    result: z.enum(['correct', 'incorrect_after_explanation', 'skipped']),
    attempts: z.number().int().min(1),
  })
  .strict();

export const ConfirmationItemSchema = z
  .object({
    role: z.enum(['borrower', 'lender']),
    termsHash: z
      .string()
      .regex(/^[0-9a-f]{64}$/, 'termsHash must be 64 lowercase hex characters'),
    at: z.string().datetime({ message: 'Confirmation timestamp must be ISO-8601 UTC' }),
    via: z.enum(['voice', 'tap', 'typed']),
  })
  .strict();

export const DisclaimersSchema = z
  .object({
    identity: z.string().refine(
      (val) => val === APPROVED_DISCLAIMER_IDENTITY_EN || val === APPROVED_DISCLAIMER_IDENTITY_HI,
      { message: 'Identity disclaimer must match approved constant text' }
    ),
    legal: z.string().refine(
      (val) => val === APPROVED_DISCLAIMER_LEGAL_EN || val === APPROVED_DISCLAIMER_LEGAL_HI,
      { message: 'Legal disclaimer must match approved constant text' }
    ),
    time: z.string().refine(
      (val) => val === APPROVED_DISCLAIMER_TIME_EN || val === APPROVED_DISCLAIMER_TIME_HI,
      { message: 'Time disclaimer must match approved constant text' }
    ),
  })
  .strict();

const UUID_V4_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const AgreementRecordSchema = z
  .object({
    schema: z.enum(['vachan.agreement/0.1', 'vachan.agreement/0.2', 'vachan.agreement/0.3']),
    agreementId: z.string().regex(UUID_V4_REGEX, 'agreementId must be lowercase UUID v4'),
    mode: z.enum(['live', 'demo']),
    createdAt: z.string().datetime(),
    language: z.enum(['hi-IN', 'en-IN']),
    inputMode: z.enum(['voice', 'typed', 'mixed']),
    parties: PartiesSchema,
    terms: TermsSchema,
    computed: ComputedSchema,
    disbursement: DisbursementSchema,
    comprehension: ComprehensionSchema,
    confirmations: z.array(ConfirmationItemSchema),
    notRecorded: z.string().refine(
      (val) => val === APPROVED_NOT_RECORDED_EN || val === APPROVED_NOT_RECORDED_HI,
      { message: 'notRecorded must match approved constant text' }
    ),
    disclaimers: DisclaimersSchema,
  })
  .strict()
  .superRefine((record, ctx) => {
    const expectedSchema = record.terms.durationDays !== undefined ? 'vachan.agreement/0.3' : record.terms.fixedRepaymentPaise !== undefined ? 'vachan.agreement/0.2' : 'vachan.agreement/0.1';
    if (record.schema !== expectedSchema) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Agreement schema version does not match the repayment arrangement', path: ['schema'] });
    }
    // If language is en-IN, ensure English constants are used
    if (record.language === 'en-IN') {
      if (record.notRecorded !== APPROVED_NOT_RECORDED_EN) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'English records must use English notRecorded text',
          path: ['notRecorded'],
        });
      }
      if (record.disclaimers.identity !== APPROVED_DISCLAIMER_IDENTITY_EN) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'English records must use English identity disclaimer',
          path: ['disclaimers', 'identity'],
        });
      }
      if (record.disclaimers.legal !== APPROVED_DISCLAIMER_LEGAL_EN) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'English records must use English legal disclaimer',
          path: ['disclaimers', 'legal'],
        });
      }
      if (record.disclaimers.time !== APPROVED_DISCLAIMER_TIME_EN) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'English records must use English time disclaimer',
          path: ['disclaimers', 'time'],
        });
      }
    }
  });

export const EnvelopeSchema = z
  .object({
    record: z
      .object({
        schema: z.string(),
      })
      .passthrough(),
    recordHash: z
      .string()
      .regex(/^[0-9a-f]{64}$/, 'recordHash must be 64 lowercase hex characters'),
    signature: z
      .object({
        alg: z.literal('ECDSA-P256-SHA256'),
        publicKey: z
          .string()
          .regex(/^04[0-9a-f]{128}$/, 'publicKey must be 130 lowercase hex characters starting with 04'),
        value: z
          .string()
          .regex(/^[0-9a-f]{128}$/, 'signature value must be 128 lowercase hex characters'),
      })
      .strict(),
  })
  .strict();

export type AgreementRecord = z.infer<typeof AgreementRecordSchema>;
export type ExportPackage = {
  record: AgreementRecord;
  recordHash: string;
  signature: {
    alg: 'ECDSA-P256-SHA256';
    publicKey: string;
    value: string;
  };
};
