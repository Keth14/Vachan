import { z } from 'zod';
import { validateCanonicalString } from './canonical';

const FORBIDDEN_CONTROL_CHARS = /[\u007F-\u009F]/;
const LONE_SURROGATES = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const DOUBLE_SPACE = / {2,}/;

export function isCanonicalString(s: string): boolean {
  if (typeof (s as any).isWellFormed === 'function') {
    if (!(s as any).isWellFormed()) return false;
  } else if (LONE_SURROGATES.test(s)) {
    return false;
  }

  if (s.normalize('NFC') !== s) return false;
  if (FORBIDDEN_CONTROL_CHARS.test(s)) return false;
  if (s.trim() !== s) return false;
  if (DOUBLE_SPACE.test(s)) return false;

  return true;
}

export const CanonicalStringSchema = z
  .string()
  .refine(isCanonicalString, {
    message: 'string not in canonical form',
  });

export const PartySchema = z
  .object({
    name: CanonicalStringSchema.refine((val) => val.length >= 1 && val.length <= 40, {
      message: 'Name must be between 1 and 40 characters',
    }),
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
      .min(1, 'Duration must be at least 1 month')
      .max(120, 'Duration must be at most 120 months'),
    durationStartsOn: z.literal('money_received'),
    repayment: z.literal('single_payment_at_end'),
  })
  .strict()
  .superRefine((terms, ctx) => {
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
    identity: CanonicalStringSchema,
    legal: CanonicalStringSchema,
    time: CanonicalStringSchema,
  })
  .strict();

export const AgreementRecordSchema = z
  .object({
    schema: z.literal('vachan.agreement/0.1'),
    agreementId: z.string().uuid(),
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
    notRecorded: CanonicalStringSchema,
    disclaimers: DisclaimersSchema,
  })
  .strict();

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
          .regex(/^[0-9a-fA-F]{130}$/, 'publicKey must be 130 hex characters'),
        value: z
          .string()
          .regex(/^[0-9a-fA-F]{128}$/, 'signature value must be 128 hex characters'),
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
