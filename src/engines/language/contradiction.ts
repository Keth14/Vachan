/**
 * Vachan Language Engine — Contradiction Detection
 * Strictly implements SPEC 8.5 & Acceptance Criterion P6:
 * - Detects conflicts between an already-set term and a newly proposed candidate
 * - Never silently replaces an existing value
 * - Returns both values for explicit clarification
 */

import {
  ContradictionCheckResult,
  ContradictionItem,
  ExistingTerms,
  ExtractedTerms,
} from './types';

export function detectContradictions(
  existing: ExistingTerms,
  extracted: ExtractedTerms
): ContradictionCheckResult {
  const contradictions: ContradictionItem[] = [];

  // 1. Principal contradiction
  if (
    existing.principalPaise !== undefined &&
    extracted.principalPaise !== undefined &&
    existing.principalPaise !== extracted.principalPaise
  ) {
    contradictions.push({
      field: 'principalPaise',
      existingValue: existing.principalPaise,
      proposedValue: extracted.principalPaise,
      reason: `Existing principal ₹${existing.principalPaise / 100} conflicts with new proposed amount ₹${extracted.principalPaise / 100}`,
    });
  }

  // 2. Rate contradiction
  if (
    existing.rateBps !== undefined &&
    extracted.rateBps !== undefined &&
    existing.rateBps !== extracted.rateBps
  ) {
    contradictions.push({
      field: 'rateBps',
      existingValue: existing.rateBps,
      proposedValue: extracted.rateBps,
      reason: `Existing rate ${existing.rateBps / 100}% conflicts with new proposed rate ${extracted.rateBps / 100}%`,
    });
  }

  // 3. Rate period contradiction
  if (
    existing.ratePeriod !== undefined &&
    extracted.ratePeriod !== undefined &&
    extracted.ratePeriod !== 'missing' &&
    existing.ratePeriod !== extracted.ratePeriod
  ) {
    contradictions.push({
      field: 'ratePeriod',
      existingValue: existing.ratePeriod,
      proposedValue: extracted.ratePeriod,
      reason: `Existing rate period '${existing.ratePeriod}' conflicts with new proposed period '${extracted.ratePeriod}'`,
    });
  }

  // 4. Rate method contradiction
  if (
    existing.method !== undefined &&
    extracted.method !== undefined &&
    existing.method !== extracted.method
  ) {
    contradictions.push({
      field: 'method',
      existingValue: existing.method,
      proposedValue: extracted.method,
      reason: `Existing method '${existing.method}' conflicts with new proposed method '${extracted.method}'`,
    });
  }

  // 5. Duration contradiction
  if (
    existing.durationMonths !== undefined &&
    extracted.durationMonths !== undefined &&
    existing.durationMonths !== extracted.durationMonths
  ) {
    contradictions.push({
      field: 'durationMonths',
      existingValue: existing.durationMonths,
      proposedValue: extracted.durationMonths,
      reason: `Existing duration ${existing.durationMonths} months conflicts with new proposed duration ${extracted.durationMonths} months`,
    });
  }

  return {
    hasContradiction: contradictions.length > 0,
    contradictions,
  };
}
