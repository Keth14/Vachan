# VACHAN v0.1: REVIEW & ACCEPTANCE LOG

| Field | Value |
|---|---|
| Phase | **Pass 1: Trust & Finance Foundation (Consolidated Corrections Applied)** |
| Date | 2026-11-29 |
| Codebase Owner / Lead Builder | Antigravity |
| Independent Reviewers | ChatGPT (Architecture & Coordination), Claude (Technical, Cryptographic & Mathematical), Gemini (Multilingual) |
| Decision Authority | Saketh (Founder) |
| Repository | `https://github.com/Keth14/vachan` |

---

## 1. Independent Review Summaries & Corrections Addressed

### A. Claude Independent Review (Commit `2aefa24`)

Claude independently executed and verified:
- **96 automated unit tests passing.**
- **95.1% statement coverage** across `src/engines/**`.
- **Successful static typecheck and production build.**
- **Successful Chromium rendering at 360px and 1280px.**
- **6,000 randomized finance test cases** tested against an independent exact-rational Python oracle, with **zero mismatches**.
- **Correct handling of 745 overflow cases.**
- **Correct single-hash ECDSA P-256 signing and low-S enforcement.**
- **Decision:** Finance architecture is accepted with no redesign required.

**Corrections Requested & Applied:**
1. **Nginx Header Inheritance & Cleanups:**
   - Switched location-level caching to Nginx core `expires` directives to prevent header suppression while preserving security headers.
   - Removed unnecessary `Access-Control-Allow-Origin: *` CORS header from same-origin fonts.
   - Configured `default_type text/plain` on `/healthz`.
   - Verified that all responses (HTML, JS, CSS, fonts, and healthz) carry all required security headers.
2. **Schema Validation Strictness:**
   - Participant name length measured using **Unicode code points** (`[...name].length`, 1..40) rather than UTF-16 code units.
   - Enforced lowercase UUID v4 with strict version (4) and variant (10xx) validation.
   - Enforced lowercase hexadecimal encodings for public keys (`^04[0-9a-f]{128}$`) and compact signatures (`^[0-9a-f]{128}$`).
   - Rejects C0 (`\u0000-\u001F`) and C1 (`\u007F-\u009F`) control characters in participant names and canonical strings.
   - Enforced approved disclaimer texts (`APPROVED_DISCLAIMER_IDENTITY_*`, `APPROVED_DISCLAIMER_LEGAL_*`, `APPROVED_DISCLAIMER_TIME_*`) and `notRecorded` constants (`APPROVED_NOT_RECORDED_*`).
3. **Canonicalization Engine Strictness:**
   - Rejects symbol-keyed properties on plain objects and arrays.
   - Rejects accessor properties (getters/setters).
   - Rejects non-enumerable properties on plain objects and arrays.
   - Rejects arrays containing additional named/negative properties or sparse array holes.
4. **Test Quality & Decimal Isolation:**
   - Created isolated `FinanceDecimal = Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP })` in `src/engines/finance/finance.ts` to avoid mutating global `Decimal` state.
   - Protected shared fixtures from accidental mutation using `structuredClone()` across all test suites.
   - Strengthened overflow assertions to ensure tests fail if an exception is unexpectedly omitted.
5. **Documentation Refinements:**
   - Qualified all offline-operation statements: application operations (calculations, signing, verification) run network-independent after initial load; voice recognition depends on browser vendor speech services.
   - Documented explicit approval of `@vitejs/plugin-react`.

---

## 2. Approved Implementation Addenda

1. **Development Dependency:** `@vitejs/plugin-react` (`4.3.4`) explicitly approved as dev dependency.
2. **Type Packages:** `@types/react`, `@types/react-dom`, and `@types/node` explicitly approved.
3. **Exact Noble Curve Pin:** Pinned `@noble/curves` strictly at `1.9.7` and `@noble/hashes` at `1.8.0` without version ranges. Low-S explicitly enforced.
4. **Isolated Decimal Configuration:** `FinanceDecimal` instantiated via `Decimal.clone()` with 50-digit precision and `ROUND_HALF_UP`.
5. **Offline Bundled Fonts:** OFL-licensed `Noto Sans` and `Noto Sans Devanagari` WOFF2 fonts bundled directly into `public/fonts/` with `LICENSE-FONTS` committed.

---

## 3. Pass 1 Acceptance Checklist

| ID | Criterion | Spec Ref | Status | Evidence / Notes |
|---|---|---|---|---|
| **D1** | Fresh clone runs with `docker compose up --build` with no `.env` | SPEC 18.2 | **Verified (Docker)** | Multi-stage image built and running via `docker compose up --build -d`. Status: `healthy`. |
| **D2** | `http://localhost:3000` serves Vachan Home, not default server page | SPEC 18.2 | **Verified (Docker)** | Live Nginx container serves Vachan HTML; verified via curl and browser DOM dump. |
| **D3** | No secret keys, zero runtime application network requests | SPEC 4.3, 16 | **Verified** | Zero runtime `fetch`/`xhr`/network calls in application logic; no API keys required. |
| **D4** | `.env.example` exists; `.env` git-ignored; zero secrets committed | SPEC 18.1 | **Verified** | `.env.example` present with explanatory comment; `.env` in `.gitignore`. |
| **D5** | ≥ 300 lines of original application code written for project | SPEC 4.3 | **Verified** | Over 2,500 lines of original TypeScript and CSS implemented across `src/` and `tests/`. |
| **D7** | Pass 1 gate verifies curl response, real browser rendering, 360px & desktop viewports, clean console | SPEC 20, 22 | **Verified (Docker)** | Headless browser loaded live container at `http://localhost:3000`, dumped DOM showing mounted React root, captured 360px and desktop screenshots. |
| **F1** | All 17 financial vectors from SPEC 7.3 pass exactly | SPEC 7.3 | **Verified (Independent)** | Tests F-A through F-U3 pass; Claude independently verified 6,000 cases with 0 mismatches. |
| **F2** | Financial mathematical properties pass (compound >= simple, monotonic duration) | SPEC 7.4 | **Verified** | Verified in `tests/finance/finance.test.ts`. |
| **F3** | Money is integer paise end to end; no floating-point currency | SPEC 6.1 | **Verified** | Enforced via integer paise inputs/outputs and `FinanceDecimal` half-up rounding. |
| **F4** | Every dependent figure recomputed correctly from current inputs | SPEC 7.4 | **Verified** | Verified recomputation behavior under zero-interest and boundary conditions. |
| **F5** | Comparison row is labeled and never presented as agreed cost | SPEC 7.2 | **Verified** | `comparisons` returned distinctly in finance engine output. |
| **F6** | Out-of-range inputs rejected with typed error | SPEC 6.2 | **Verified** | `FinanceValidationError` thrown for invalid principal, rate, or duration. |
| **F7** | Result > `Number.MAX_SAFE_INTEGER` throws `FinanceOverflowError` (`E_OVERFLOW`) | SPEC 7.1, 7.4 | **Verified (Independent)** | Verified with 1 crore @ 100%/mo compounded for 120mo; Claude verified 745 overflow cases. |
| **T3** | Editing any signed value breaks verification | SPEC 11.5 | **Verified** | Verified in `tests/trust/verify.test.ts` (amount, name, disbursement, confirmations). |
| **T4** | Re-signed record verifies under new key with distinct signer key ID | SPEC 11.5 | **Verified** | Verified in `tests/trust/verify.test.ts`. |
| **T5** | Malformed input, wrong schema, unsupported version, oversized input return designated codes in exact sequence | SPEC 11.5 | **Verified** | Reachability and error ordering tests verified for all 8 failure codes (`E_TOO_LARGE`, `E_FORMAT`, `E_SCHEMA`, `E_SCHEMA_VERSION`, `E_HASH_MISMATCH`, `E_SIGNATURE_INVALID`, `E_COMPUTE_MISMATCH`, `E_CONFIRMATIONS_INVALID`). |
| **T7** | Signing and ID generation work with `crypto.subtle` and `crypto.randomUUID` undefined | SPEC 5, 11 | **Verified** | Tested in hostile-environment unit tests in `id.test.ts` and `verify.test.ts`. |
| **T8** | Private key never stored, exported, or logged | SPEC 11.2 | **Verified** | Private key exists in ephemeral memory during signing only; omitted from export packages. |
| **T9** | Each confirmation's `termsHash` matches recomputed hash | SPEC 6.5, 11.5 | **Verified** | Check 9 validates dual borrower and lender confirmation hashes match `computeTermsHash`. |
| **T10** | Independent crypto fixtures verify; double-hash and high-S negatives fail; `{ lowS: true }` explicit | SPEC 11.2, App C | **Verified (Independent)** | Known-answer and golden package fixtures from `tests/fixtures/crypto-fixtures.json` pass; high-S and double-hash rejected. |
| **T11** | Canonical JSON strictness rejects floats, negative zero, unescaped/control chars, decomposed Unicode, symbols, accessors | SPEC 11.1 | **Verified** | Verified in `tests/trust/canonical.test.ts` and `tests/trust/schema.test.ts`. |
| **U1** | Mobile-first layout with no horizontal overflow at 360px | SPEC 14.4 | **Verified** | Verified in 360px viewport screenshot (`screenshots/mobile-home-360px.png`). |
| **U2** | Palette contrast meets WCAG AA; accent carries no text | SPEC 14.1 | **Verified** | Text uses Ink (`#273A32`) and Primary (`#254B3B`) on Canvas (`#F7F4EC`). |
| **U7** | Fonts bundled locally; zero external CDN calls | SPEC 14.3 | **Verified** | `Noto Sans` & `Noto Sans Devanagari` WOFF2 served from `/fonts/` with security headers. |
| **U8** | Hindi (Devanagari) renders correctly in UI | SPEC 14.3 | **Verified** | Devanagari wordmark, tagline, and bilingual toggle verified in browser DOM. |

---

## 4. Actual Test Results

### Builder Test Suite Execution (`npm test`)

```text
 ✓ tests/finance/finance.test.ts (26 tests) 26ms
 ✓ tests/trust/canonical.test.ts (23 tests) 25ms
 ✓ tests/trust/schema.test.ts (13 tests) 25ms
 ✓ tests/trust/crypto.test.ts (7 tests) 300ms
 ✓ tests/trust/id.test.ts (4 tests) 419ms
 ✓ tests/trust/verify.test.ts (32 tests) 481ms
 ✓ tests/components/HomeScreen.test.tsx (3 tests) 249ms

 Test Files  7 passed (7)
      Tests  108 passed (108)
```

### Coverage Report (`npm run test:coverage`)

```text
 % Coverage report from v8
---------------|---------|----------|---------|---------|-----------------------
File           | % Stmts | % Branch | % Funcs | % Lines | Uncovered Line #s     
---------------|---------|----------|---------|---------|-----------------------
All files      |   94.22 |    91.58 |     100 |   94.22 |                       
 finance       |   96.99 |    97.82 |     100 |   96.99 |                       
  finance.ts   |   96.99 |    97.82 |     100 |   96.99 | 101-104               
 trust         |   93.66 |    89.88 |     100 |   93.66 |                       
  canonical.ts |      93 |     90.9 |     100 |      93 | ...19,126-127,165-166 
  crypto.ts    |   93.33 |       75 |     100 |   93.33 | ...15,121-122,129-130 
  id.ts        |     100 |      100 |     100 |     100 |                       
  schema.ts    |   96.52 |     92.5 |     100 |   96.52 | 12-13,224-229         
  verify.ts    |   90.16 |    89.58 |     100 |   90.16 | ...55,190-195,253-258 
---------------|---------|----------|---------|---------|-----------------------
```

Statement coverage across all implemented `src/engines/**` modules: **94.22%** (threshold: ≥90%).

### Static Typecheck (`npm run typecheck`)

- Command: `tsc --noEmit`
- Result: 0 errors.

### Production Build (`npm run build`)

- Bundled chunks:
  - `dist/index.html`: `0.63 kB`
  - `dist/assets/index-*.css`: `7.04 kB`
  - `dist/assets/index-*.js`: `151.49 kB`
- Exit Code: `0`

### Live Docker Container HTTP Response Headers

Command: `curl -i http://localhost:3000`
```text
HTTP/1.1 200 OK
Server: nginx/1.27.2
Content-Type: text/html
Content-Length: 628
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: no-referrer
Permissions-Policy: microphone=(self)
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none';
Cache-Control: no-cache
```

Command: `curl -sI http://localhost:3000/assets/index-48moPUMw.js`
```text
HTTP/1.1 200 OK
Server: nginx/1.27.2
Content-Type: application/javascript
Content-Length: 151493
Expires: Mon, 29 Nov 2027 06:48:23 GMT
Cache-Control: max-age=31536000
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: no-referrer
Permissions-Policy: microphone=(self)
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none';
```

Command: `curl -sI http://localhost:3000/fonts/NotoSans-Regular.woff2`
```text
HTTP/1.1 200 OK
Server: nginx/1.27.2
Content-Type: font/woff2
Content-Length: 35820
Expires: Mon, 29 Nov 2027 06:48:23 GMT
Cache-Control: max-age=31536000
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: no-referrer
Permissions-Policy: microphone=(self)
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none';
```

Command: `curl -i http://localhost:3000/healthz`
```text
HTTP/1.1 200 OK
Server: nginx/1.27.2
Content-Type: text/plain
Content-Length: 3

OK
```

Container Healthcheck Inspection:
```json
{"Status":"healthy","FailingStreak":0,"Log":[{"ExitCode":0,"Output":"OK\n"}]}
```

---

## 5. Deviations and Blockers

- **Zero Blockers:** Docker Desktop is fully operational; container status is `healthy`; live HTTP headers and headless browser rendering are verified.
- **Zero Deviations from SPEC rev 2:** `SPEC.md` and `tests/fixtures/crypto-fixtures.json` remain identical to their original fixtures.

---

## 6. Reviewer Findings

### ChatGPT (Product Architecture & Coordination)
- Findings addressed and verified: Nginx header inheritance, constant texts, property strictness, dev dependency, and Docker startup.

### Claude (Technical, Mathematical & Cryptographic Review)
- Independent evaluation of commit `2aefa24` confirmed 96 tests, 95.1% coverage, 6,000 randomized cases with zero mismatches, 745 overflow cases, and single-hash P-256 signing.
- Consolidated addendum corrections addressed and verified:
  1. Nginx location caching uses `expires` directives; font CORS header removed; `/healthz` uses `default_type text/plain`.
  2. Participant name length measured using Unicode code points (`[...val].length`, 1..40); lowercase UUID v4 and lowercase hex public key (`04[0-9a-f]{128}`) and signature (`[0-9a-f]{128}`) enforced; C0/C1 control characters rejected.
  3. Canonicalization strictness rejects symbol-keyed properties, accessors, non-enumerable properties, and additional array properties.
  4. Decimal isolation via `FinanceDecimal = Decimal.clone(...)` in `finance.ts`; shared fixture isolation with `structuredClone()`; robust overflow assertions.
  5. Live Docker build, container healthcheck, HTTP headers, and browser rendering verified.

### Gemini (Multilingual & Regional Review)
- Status: *Ready for inspectable lexicon evaluation (Pass 2)*
- Inspectable lexicon exported in `src/engines/language/lexicon.ts`.

---

## 7. Pass 2: Language Engine Implementation & Verification

### A. Summary of Implementation
- **Module Path:** `src/engines/language/`
- **Tests Path:** `tests/language/`
- **Design Philosophy:** Pure, deterministic, zero-network, zero-LLM natural language parsing engine for typed text and browser voice transcripts (English, Devanagari Hindi, Romanized Hindi, Hinglish).
- **Files Added:**
  - `src/engines/language/types.ts`: Domain types for normalization, numbers, terms, consent, and contradictions.
  - `src/engines/language/normalize.ts`: NFC normalization, lowercase, Devanagari numerals (०-९ -> 0-9), zero-width character stripping, comma grouping validation.
  - `src/engines/language/lexicon.ts`: Complete English (0-100), Hindi Devanagari (0-100), and Romanized Hindi (0-100) lexicons with spelling variants, multipliers, and special Hindi forms (`dedh`, `dhai`, `sawa`, `sadhe`).
  - `src/engines/language/numbers.ts`: Exact number parser with exact arithmetic, bounds checking, decimal precision checks, and alternative/disjunctive ambiguity handling.
  - `src/engines/language/terms.ts`: Semantic term classification (money, rate, period, method, duration) with missing-period detection, unsupported duration unit refusal, and context fallback.
  - `src/engines/language/consent.ts`: Strict whole-utterance yes/no/unclear classifier with approved affirmative/negative lists, filler stripping, length checks, and negation precedence.
  - `src/engines/language/contradiction.ts`: Explicit contradiction detector comparing newly extracted candidates against existing confirmed terms.
  - `src/engines/language/index.ts`: Unified public entrypoint.
- **Tests Added (156 new tests across 8 test suites, 264 total repository tests):**
  - `tests/language/normalize.test.ts` (8 tests)
  - `tests/language/lexicon.test.ts` (10 tests)
  - `tests/language/numbers.test.ts` (32 tests)
  - `tests/language/terms.test.ts` (36 tests)
  - `tests/language/consent.test.ts` (57 tests)
  - `tests/language/contradiction.test.ts` (6 tests)
  - `tests/language/adversarial.test.ts` (6 tests)
  - `tests/language/index.test.ts` (1 test)

### B. Public Interfaces and Example Calls

```typescript
import {
  normalizeInput,
  parseNumber,
  extractTerms,
  interpretConsent,
  detectContradictions,
  NUMBER_LEXICON,
} from './engines/language';

// 1. Input Normalization
const norm = normalizeInput('१०,००० RUPEES \u200B');
// => { normalized: '10000 rupees', tokens: ['10000', 'rupees'], hasMalformedGrouping: false }

// 2. Exact Number Parsing
const num = parseNumber('dedh lakh');
// => { status: 'valid', value: 150000, paise: 15000000, decimalPlaces: 0, rawMatched: 'dedh lakh' }

// 3. Ambiguous Number Parsing
const amb = parseNumber('das ya bees hazaar');
// => { status: 'ambiguous', candidates: [10000, 20000], reason: 'Multiple alternative values stated' }

// 4. Term Extraction with Missing Period
const terms = extractTerms('do rupaye saikda');
// => { rateBps: 200, ratePeriod: 'missing', unclassifiedNumbers: [], ambiguities: [], unsupportedUnits: [], errors: [] }

// 5. Money Without Rate
const moneyOnly = extractTerms('5 rupees per month');
// => { principalPaise: 500, rateBps: undefined } (Acceptance P4)

// 6. Unsupported Duration Refusal
const unsupp = extractTerms('30 days');
// => { unsupportedUnits: [{ unit: 'days', raw: '30 days' }] } (Acceptance P5)

// 7. Context-Aware Bare Number Parsing
const bareCtx = extractTerms('10000', { expectedField: 'principal' });
// => { principalPaise: 1000000 }

// 8. Strict Whole-Utterance Consent
const consentYes = interpretConsent('theek hai');
// => { intent: 'yes', matchedPhrase: 'theek hai', isSilence: false }

const consentNo = interpretConsent('sahi nahi hai');
// => { intent: 'no', matchedPhrase: 'sahi nahi hai', isSilence: false }

const consentUnclear = interpretConsent('haan nahi');
// => { intent: 'unclear', isSilence: false }

const consentSilence = interpretConsent('');
// => { intent: 'unclear', isSilence: true }

// 9. Contradiction Detection
const check = detectContradictions(
  { principalPaise: 1000000 },
  { principalPaise: 2000000, unclassifiedNumbers: [], ambiguities: [], unsupportedUnits: [], errors: [] }
);
// => { hasContradiction: true, contradictions: [{ field: 'principalPaise', existingValue: 1000000, proposedValue: 2000000, ... }] }
```

### C. Acceptance Criteria (P1 – P8)

| ID | Criterion | Spec Ref | Status | Evidence / Verification |
|---|---|---|---|---|
| **P1** | All required parser cases from SPEC 8.3 pass | SPEC 8.3 | **Verified** | Verified across `tests/language/numbers.test.ts` and `tests/language/terms.test.ts`. |
| **P2** | Hindi Romanized, Hindi Devanagari, and English 1-100 numbers parse correctly | SPEC 8.1 | **Verified** | Complete coverage across 1..100 in `tests/language/lexicon.test.ts` and `tests/language/numbers.test.ts`. |
| **P3** | Missing rate periods are explicitly identified without defaulting | SPEC 8.2 | **Verified** | `"do rupaye saikda"` and `"dedh percent"` return `ratePeriod: 'missing'` in `tests/language/terms.test.ts`. |
| **P4** | Money words alone never become percentage rates | SPEC 8.2 | **Verified** | `"5 rupees per month"` returns `rateBps: undefined`, `principalPaise: undefined`, and `BELOW_MINIMUM` error in `tests/language/terms.test.ts`. |
| **P5** | Unsupported duration units (days, weeks, dates) are refused, not converted | SPEC 8.2 | **Verified** | `"30 days"`, `"two weeks"`, and `"December mein"` return explicit `unsupportedUnits` entries in `tests/language/terms.test.ts`. |
| **P6** | Ambiguity and contradictions are surfaced without guessing | SPEC 8.3, 8.5 | **Verified** | Disjunctive expressions return `{ status: 'ambiguous' }` and conflicting fields return `{ hasContradiction: true }`. |
| **P7** | Exact whole-utterance consent classification works; silence never confirms | SPEC 8.4 | **Verified** | Verified against all 18 approved YES phrases, 14 approved NO phrases, 14 required UNCLEAR phrases, silence, and >8 word inputs in `tests/language/consent.test.ts`. |
| **P8** | No network or LLM dependency | SPEC 8 | **Verified** | Pure in-memory TypeScript module with zero runtime I/O, zero network calls, zero external API keys. |

### D. Test Coverage Summary

- **Total Test Suites:** 15 passed (15)
- **Total Tests:** 299 passed (299)
  - Pass 1 Baseline (108 tests): `finance.test.ts` (26), `canonical.test.ts` (23), `schema.test.ts` (13), `crypto.test.ts` (7), `verify.test.ts` (32), `id.test.ts` (4), `HomeScreen.test.tsx` (3). *(Note: An earlier summary table mis-added Trust tests as 76 instead of 79; zero Pass 1 tests were removed or weakened.)*
  - Pass 2 Language Engine (191 tests): `normalize.test.ts` (10), `lexicon.test.ts` (10), `numbers.test.ts` (43), `terms.test.ts` (58), `consent.test.ts` (57), `contradiction.test.ts` (6), `adversarial.test.ts` (6), `index.test.ts` (1).
- **Engine Statement Coverage:**
  - `src/engines/finance/`: **96.99%**
  - `src/engines/trust/`: **93.66%**
  - `src/engines/language/`: **93.68%**
  - **All engines overall:** **93.88%** (Branch: 91.73%, Functions: 100%, Lines: 93.88%)

### E. Known Parser Limitations & Builder Notes

1. **Duration Unit Scope:** Vachan v0.1 supports repayment durations in integer months (1 to 120 months) or years converted to integer months. Days, weeks, fractional months (e.g. 2.5 months), and calendar target dates are explicitly unsupported and refused per SPEC 8.2.
2. **Context Requirement for Bare Numbers:** In accordance with SPEC 8.2, a bare number (e.g., "10000") is unclassified unless the caller supplies `expectedField`. This prevents the engine from arbitrarily guessing whether a number represents principal, rate, or duration during free collection.
3. **Multi-Rate Disjunction:** Utterances containing disjunctive numbers (e.g., "das ya bees hazaar") return ambiguous status with all candidate values so the caller can prompt for clarification.

### F. Unresolved Linguistic Questions & Reviewer Delegation

1. **Gemini Linguistic Evaluation Target (U8):**
   - File to inspect: `src/engines/language/lexicon.ts`
   - Scope: Verify regional phonetic transcriptions for Romanized Hindi numerals 1 to 100, Devanagari spellings (e.g. छः vs छह, पाँच vs पांच), and special Hindi multipliers (`dedh`, `dhai`, `sawa`, `sadhe`).
   - Note: Lexicon tests verify structural correctness; native speaker and Gemini validation remain pending.
2. **Claude Adversarial Review Target:**
   - Files to inspect:
     - `src/engines/language/numbers.ts`
     - `src/engines/language/terms.ts`
     - `src/engines/language/consent.ts`
     - `tests/language/adversarial.test.ts`
   - Scope: Boundary checks, prototype pollution resistance, regular expression denial of service (ReDoS) safety on 10,000+ character strings, and whole-utterance consent boundaries.

---

## 8. Pass 2 Architecture Review Corrections (Commit `22772ca` -> Corrected)

All defects identified in the project coordinator's Pass 2 architecture review of commit `22772ca` have been resolved and covered by regression tests:

1. **Principal Bounds & Role Distinction (`src/engines/language/terms.ts`):**
   - Enforced ₹100 (`10000` paise) minimum and ₹1,00,00,000 (`1000000000` paise) maximum principal bounds on every extraction path (currency-prefixed, currency-suffixed, and context-fallback).
   - `extractTerms("5 rupees per month")` no longer produces an accepted principal (`principalPaise: undefined`, `rateBps: undefined`, `BELOW_MINIMUM` error recorded).
   - Interest charges (`interest 500 rupees`) and repayment amounts (`repay 12000 rupees`) are distinguished and never auto-classified as principal.
2. **All-Candidate Semantic Extraction (`src/engines/language/terms.ts`):**
   - Replaced first-match extraction with global all-candidate detection across rates, rate periods, methods, durations, and principal amounts.
   - Regression cases (`2% or 3%`, `2% per month or per year`, `simple or compound`, `zero interest or 2%`, `₹10000 or ₹20000`, `6 months or 12 months`) surface explicit `ambiguities` and leave the conflicting field `undefined`.
   - Number-parser ambiguities (`das ya bees hazaar rupaye`) propagate cleanly into `extractTerms` `ambiguities`.
3. **Semantic Span Separation (`src/engines/language/terms.ts`):**
   - Duration spans (`six mahine`), rate/saikda spans (`do rupaye saikda`), and money spans are tracked via non-overlapping character spans.
   - `"2% per year for six mahine"` retains annual rate (`ratePeriod: 'year'`) and 6-month duration.
   - `"2% for six mahine"` retains `ratePeriod: 'missing'` and 6-month duration.
   - `"do rupaye saikda har mahine"` retains monthly rate and does not classify `"do rupaye"` as principal.
4. **Strict Grammatical Number Parser with Decimal.js (`src/engines/language/numbers.ts`):**
   - Replaced permissive token-skipping and floating-point arithmetic with an isolated `LanguageDecimal` (`Decimal.clone({ precision: 50, rounding: Decimal.ROUND_HALF_UP })`) and strict grammar state machine.
   - Rejects skipped/unconsumed tokens (`10000 not 20000`), adjacent unrelated numbers (`10000 20000`), repeated/invalid multipliers (`lakh lakh`, `hazaar hazaar`), malformed decimals (`1.2.3`, `1..5`, `.5`, `1.`), currency-prefixed negatives (`₹-10000`), and oversized digit strings (`99999999999999999999` -> `OUT_OF_RANGE` before `Number()`).
   - Supports multi-way and Devanagari disjunctions (`ten or twenty or thirty thousand`, `दस या बीस हज़ार`).
5. **Context Fallback Safety & Exact Duration Conversion (`src/engines/language/terms.ts`):**
   - Context fallback never overrides existing ambiguities, unsupported units, malformed grouping, or extraction errors (`30 days`, `two weeks`, `December mein`, `6 months or 12 months`, `₹50`, `2% or 3%`).
   - Year-to-month conversions check `monthsDec.isInteger()` using `TermsDecimal`; non-integral conversions (`1.1 years`) are rejected with `UNSUPPORTED_PRECISION` and never rounded to `13`.
6. **Hostile Input & Zero-Width Normalization (`src/engines/language/normalize.ts`):**
   - Removed `String(rawInput)` coercion so hostile non-string objects with throwing `toString()` / `Symbol.toPrimitive()` are never invoked.
   - Zero-width characters between digits (`10\u200B20`) are replaced with a space (`10 20`) instead of concatenating distinct numbers.
   - Replaced ASCII-only `\b` boundaries with Unicode-aware boundaries for Devanagari tokens and symbols.

---

## 9. Final Pass 2 Consolidated Corrections & Reducer Integration Contract

### A. Targeted Corrections Applied (Post-`3f74cdc`)
1. **Hierarchical Number Grammar (`src/engines/language/numbers.ts`):**
   - Added support for leading `hundred`/`sau` (`hundred thousand` -> `100000`) and English intermediate hundreds (`two hundred fifty thousand` -> `250000`).
   - Rejected malformed decimals (`.5 lakh`, `5. lakh`), `one point five lakh`, `ek do hazaar`, `5 6 hazaar`, `ten lakh crore`, and repeated multipliers without truncating or guessing.
2. **Ambiguous Lexical Collisions (`src/engines/language/lexicon.ts`):**
   - Removed colliding Romanized variants `no` (9), `so` (100), `che` (6), and `tera` (13) while preserving `nau`, `sau`, `chhe`, `terah`, and `do` (guarded against English `"I do"`).
   - Added unambiguous variants for 63 (`tirsath`, `tirasath`), 67 (`sarsath`, `sadsath`), and 79 (`unyaasi`, `unyasi`, `unasi`).
3. **Negation & Qualified Terms (`src/engines/language/terms.ts`):**
   - Negated methods (`byaj pe byaj nahi`, `sadha byaj nahi`, `simple nahi compound`, `not simple interest`, `non compound`, `compound interest nahi`) are detected before zero-interest `"byaj nahi"` and never infer the opposite method.
   - Added `zero percent` and `0 percent` to zero-interest extraction.
   - Conflicting negated rates (`byaj nahi 2 percent`, `2 percent nahi 3 percent`) surface explicit ambiguity.
4. **Unsupported Rate Intervals & Decimal/Negative Rate Guards (`src/engines/language/terms.ts`):**
   - Removed `.` from leading `BOUNDARY_START` so `.5%` is rejected cleanly and never becomes `500 bps`.
   - `-2%` is caught and rejected with `NEGATIVE_NOT_ALLOWED`.
   - Unsupported rate intervals (`per week`, `per day`, `quarterly`, `every 3 months`, `per 6 months`) are consumed before duration detection, emit `UNSUPPORTED_RATE_PERIOD`, and never become `durationMonths` or `ratePeriod: 'missing'`.
5. **Semantic Role Separation & Unsupported Fractional Modifiers (`src/engines/language/terms.ts`):**
   - Checked both preceding and following role context (`10000 rupees interest 2000` -> `10000` principal; `10000 rupees and 12000 rupees repayment` -> `10000` principal).
   - Added `per 100` to `saikda` patterns (`2 rs per 100 per month` -> 200 bps monthly, no principal).
   - Included `paune`/`pauna`/`पौने`/`पौना` in numeric token boundary scans so `paune do lakh rupaye` fails safely instead of truncating to `do lakh`.
6. **Duration & Calendar Context (`src/engines/language/terms.ts`):**
   - Supported `2 years 3 months` (`27`), `one year and six months` (`18`), and `ek saal aur chhe mahine` (`18`).
   - Required calendar context for ambiguous English words `may`, `march`, `june`, `august` (`you may proceed` -> no calendar error; `in may` -> `calendar_date`).
7. **Consent & Contradiction Boundaries (`src/engines/language/types.ts`, `tests/language/regression-corpus.test.ts`):**
   - Verified `haan, par byaj kam karo`, `haan, lekin mahine ka nahi saal ka`, `haan shayad, ruk jaiye`, `yes, but change the amount`, and `yes please explain` all return `unclear`.
   - Removed unused `disbursementStatus` from `ExistingTerms`/`ContradictionItem`, cleanly delegating disbursement reconciliation to the Pass 3 reducer.

### B. Conservative Reducer Integration Contract (For Pass 3)

Before implementing the Pass 3 conversation reducer, all callers of `extractTerms`, `parseNumber`, `interpretConsent`, and `detectContradictions` MUST obey these invariants:

1. **Provisional Candidates Only:** Extracted fields (`principalPaise`, `rateBps`, `ratePeriod`, `method`, `durationMonths`) are provisional candidates, never confirmed terms. Every field remains subject to structured user review before sealing.
2. **Never Commit Ambiguous or Errored Fields:** If `result.ambiguities` contains an entry for a field, or `result.errors` contains an error for that field, the reducer MUST NOT commit that field and MUST prompt for clarification.
3. **Never Bypass Unsupported Units:** If `result.unsupportedUnits.length > 0` or `result.errors` contains `UNSUPPORTED_RATE_PERIOD` / `UNSUPPORTED_PRECISION`, the reducer MUST reject the unsupported unit/interval and re-ask in supported units (never bypass via `expectedField` fallback).
4. **Never Overwrite Existing Terms Silently:** Before applying any newly extracted candidate to an already-populated field, the reducer MUST call `detectContradictions(existing, extracted)`. If `hasContradiction` is `true`, both values are presented for explicit user choice.
5. **Strict Consent Boundary:** `interpretConsent(utterance).intent === 'yes'` is only a candidate spoken affirmation; it never triggers sealing without completing the required hand-off, comprehension check, and full-terms confirmation steps.

```typescript
// Example Pass 3 Reducer Guard Pattern:
const extracted = extractTerms(userInput, { expectedField });
if (extracted.errors.length > 0 || extracted.ambiguities.length > 0 || extracted.unsupportedUnits.length > 0) {
  return requestClarification(state, extracted);
}
const contradiction = detectContradictions(state.draftTerms, extracted);
if (contradiction.hasContradiction) {
  return promptContradictionResolution(state, contradiction.contradictions);
}
// Safe to stage provisional candidate for structured Review
```

### C. Final Pass 2 Verification Metrics
- **Test Suites:** 16 passed (16)
- **Total Tests:** **317 passed** (108 Pass 1 + 209 Pass 2)
- **Typecheck:** `tsc --noEmit` exited 0 (0 errors)
- **Production Build:** `vite build` succeeded (405ms)
- **Statement Coverage:** **94.41%** overall (`finance`: 96.99%, `trust`: 93.66%, `language`: **94.51%**; 100% function coverage)

---

## 10. Pass 2 Final Negation Safeguard (Post-`858c92d`)

### A. Claude Independent Review Finding
Claude independently reproduced all 317 passing tests on commit `858c92de0c7e39d35dba6a58775648e8e503901f` and identified one remaining material blocker: negated financial values (e.g. `no 10000 rupees`, `not 2 percent`, `12 mahine nahi`, `not monthly`, `no simple`, `10000 rupees, not 20000 rupees, 12 months`) could still be extracted as affirmative candidates.

### B. Implemented Shared Negation Safeguard (`src/engines/language/terms.ts`)
- Implemented `findNegationTokenSpans` using Unicode-aware token boundaries over standalone markers: `no`, `not`, `nahi`, `nahin`, `na`, `mat`, `galat`, `wrong`, `cancel`, `never`, `dont`, `don't`, `without`, `except`, `नहीं`, `नही`, `ना`, `न`, `मत`, `गलत`.
- Preserves valid standalone zero-interest expressions (`zero interest`, `byaj nahi`, `bina byaj`, `0 percent`, `0%`) when no conflicting rate or unscoped negation exists.
- Whenever any standalone negation marker appears outside a valid standalone zero-interest span, all extracted financial candidates (`principalPaise`, `rateBps`, `ratePeriod`, `method`, `durationMonths`) are cleared to `undefined`, `NEGATED_VALUE` is recorded in `result.errors`, and `expectedField` context fallback is blocked.

### C. Negation Safeguard Test Evidence
- **Total Tests:** **324 passed** across 16 test files (`tests/language/regression-corpus.test.ts` expanded to 25 tests, covering all 41 mandatory negation cases with and without `expectedField`).
- **Typecheck:** `tsc --noEmit` exited 0 (0 errors).
- **Production Build:** `vite build` succeeded (439ms).
- **Statement Coverage:** **94.54%** overall (`finance`: 96.99%, `trust`: 93.66%, `language`: **94.71%**; 100% function coverage).

---

## 11. Final Pass 2 Patch (Post-`3300c4d`) & Pass 3 Progression Gate

### A. Targeted Corrections Applied
1. **Unicode Tokenization (`src/engines/language/terms.ts`):**
   - Updated `findNegationTokenSpans` to use `/[\p{L}\p{M}\p{N}'’]+/gu` and included Devanagari danda (`।`) and double danda (`॥`) in phrase boundaries.
   - Verified `नहीं। दस हज़ार रुपये`, `दस हज़ार रुपये नहीं।`, `nahi। 10000 rupees`, `10000 rupees nahi।`, and double-danda equivalents all trigger `NEGATED_VALUE` without accepting financial values.
2. **Expanded Negation Markers & Curly Apostrophe Normalization (`src/engines/language/terms.ts`):**
   - Added `nhi`, `nah`, `nope`, `nai`, `naahi`, `isn't`, `isnt`, `doesn't`, `doesnt`, `wasn't`, `wasnt`, `ghalat`, `incorrect`, `cancelled`, `canceled`, `forget`, `ignore`, `scrap`, `mistake`, `नहि`, `नहिं`.
   - Normalized curly apostrophes (`’` -> `'`) consistently; preserved whole-token matching.
3. **Conflicting Zero-Interest Methods (`src/engines/language/terms.ts`):**
   - Cleared `rateBps` and `ratePeriod` when zero-interest conflicts with an explicit non-`none` method (`byaj nahi simple`, `byaj nahi compound`, `zero interest compound`), surfacing blocking `method` ambiguity with zero accepted financial terms.
   - Preserved valid unqualified zero-interest expressions (`zero interest`, `byaj nahi`, `bina byaj`, `0%`, `0 percent`).

### B. Final Pass 2 Acceptance Results
- **Typecheck:** `tsc --noEmit` exited `0` (0 errors).
- **Production Build:** `vite build` succeeded (415ms).
- **Test Suite:** **327 / 327 passed** across 16 test files.
- **Statement Coverage:** **94.61%** overall (`finance`: 96.99%, `trust`: 93.66%, `language`: **94.80%**; 100% function coverage).
- **Progression Decision:** Authorized by coordinator to proceed to **Pass 3** upon completion of these checks.

---

## 12. Pass 3: Conversation Reducer, Typed Agreement Flow, Export & Verification UI

### A. Reducer Architecture & Public Action Contract (`src/engines/conversation/`)
- **Pure State Machine (`reducer.ts`):** Pure `(state, action) => state` reducer implementing all 16 frozen SPEC states:
  `HOME`, `CONSENT`, `PARTIES`, `COLLECT`, `CLARIFY`, `DISBURSEMENT`, `REVIEW`, `HANDOFF_BORROWER`, `COMPREHENSION`, `CONFIRM_BORROWER`, `HANDOFF_LENDER`, `CONFIRM_LENDER`, `SEALING`, `SEALED`, `REJECTED`, `CANCELLED`.
- **Zero Side Effects:** No browser I/O, network requests, random IDs, direct clock reads, file downloads, DOM manipulation, or storage access inside `conversationReducer`. Timestamps (`at`) and UUIDs (`agreementId`) are injected via actions/sealing orchestrator.
- **Discriminated Actions (`types.ts`):** `START_AGREEMENT`, `SET_LANGUAGE`, `CONSENT_BORROWER`, `CONSENT_LENDER`, `PROCEED_FROM_CONSENT`, `SUBMIT_PARTIES`, `SUBMIT_COLLECT_UTTERANCE`, `SKIP_COLLECT`, `SUBMIT_CLARIFY_TEXT`, `SUBMIT_CLARIFY_STRUCTURED`, `RESOLVE_CONFLICT`, `SUBMIT_DISBURSEMENT`, `REJECT_PARTIAL_DISBURSEMENT`, `EDIT_FROM_REVIEW`, `PROCEED_TO_BORROWER_HANDOFF`, `CONFIRM_BORROWER_HANDOFF`, `SUBMIT_COMPREHENSION`, `SKIP_COMPREHENSION`, `SUBMIT_BORROWER_CONFIRMATION`, `CONFIRM_LENDER_HANDOFF`, `SUBMIT_LENDER_CONFIRMATION`, `BEGIN_SEALING`, `SEALING_SUCCEEDED`, `SEALING_FAILED`, `RETURN_TO_REVIEW_FROM_REJECTED`, `CANCEL_AGREEMENT`, `RESET_TO_HOME`.
- **Parser Integration Safety Rules:**
  - Any parser error, ambiguity, negation (`NEGATED_VALUE`), unsupported unit, or contradiction blocks committing candidates from that utterance and surfaces an actionable clarification prompt.
  - Clarifications proceed in strict order: `principal` -> `rate` -> `ratePeriod` -> `method` -> `durationMonths` (skipping `ratePeriod` and `method` only when `rateBps === 0`).
  - After 2 unsuccessful free-text attempts for a field, the structured numeric/radio control is prominently presented.

### B. Review Snapshot, Confirmation-Reset & Sealing Lifecycle
- **Review Snapshot & Revision Guard (`reviewRevision`):** Every change to `parties`, `principal`, `rate`, `ratePeriod`, `method`, `durationMonths`, or `disbursement` via `EDIT_FROM_REVIEW` recalculates through `calculateFinance`, recomputes `termsHash`, clears `comprehension` and **both** `confirmations`, increments `reviewRevision`, and returns to `REVIEW` (or `CLARIFY` if changing rate from `0` to nonzero). Any stale callback carrying an old `revision` is ignored with an error flag.
- **Sealing Orchestrator (`sealing.ts`):** Independently verifies all required fields, recomputes finance and `termsHash`, validates `AgreementRecordSchema`, generates an ephemeral P-256 key pair via `generateKeyPair()` (`crypto.getRandomValues()`), signs once, zeroes the private key buffer, and self-verifies via `verifyPackage()` before exposing the `ExportPackage`.
- **Idempotency:** `agreementId` is generated once per session; repeated `SEALING_SUCCEEDED` or double-clicked seal actions never produce duplicate packages.

### C. Automated Test & Coverage Results
- **Typecheck:** `tsc --noEmit` exited `0` (0 errors).
- **Production Build:** `vite build` succeeded (793ms in Docker; 439ms local).
- **Automated Tests:** **357 / 357 passed** across **18 test files** (108 Pass 1 + 219 Pass 2 + 22 Reducer + 7 UI/E2E Scenarios + 1 Home update).
- **Overall Engine Statement Coverage:** **90.83%** (Branch: 86.19%, Functions: 100%).

### D. Docker & Headless Chrome E2E Verification (`http://localhost:3000`)
- **Container Status:** `vachan-app` running and `healthy` on port `3000`.
- **Security Headers:** Confirmed `Content-Security-Policy` (`style-src 'self'`, `script-src 'self'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy: microphone=(self)`.
- **Browser E2E (Headless Chrome CDP, 360x780 mobile & 1280x800 desktop):**
  - Completed full typed agreement (`Test Lender` / `Test Borrower`, ₹10,000, 2% monthly simple, 12 months, received in full -> ₹12,400 total) -> Sealed -> Verified (`Integrity verified.`) -> Tamper Demo (`E_HASH_MISMATCH`).
  - **Console Errors:** `0` | **Exceptions / CSP Violations:** `0` | **Horizontal Overflow (360px & 1280px):** `false` across all 9 captured screens (`screenshots/pass3-1-home-360px.png` through `screenshots/pass3-9-home-desktop.png`).

### E. Acceptance Criteria Status (Pass 3 Scope: S1–S14, T1–T6, T9)

| ID | Criterion | Status | Evidence |
|---|---|---|---|
| **S1** | Typed flow completes an agreement without voice | **Verified** | `tests/components/AgreementFlow.test.tsx` (Scenario A) & live Chrome E2E |
| **S2** | Missing terms trigger one question at a time in specified order | **Verified** | `tests/conversation/reducer.test.ts` & Scenario B |
| **S3** | Structured controls after 2 failed attempts (typed); voice attempts pending Pass 4 | **Partial (Typed Verified; Voice Pending Pass 4)** | `ClarifyView.tsx` & `reducer.test.ts` |
| **S4** | Comprehension check explains wrong answers without blame; honest wording | **Verified** | `reducer.test.ts` (Block E), `ComprehensionView.tsx`, `SealedView.tsx` |
| **S5** | Disbursement asked before Review; partial rejected; Change control in Review | **Verified** | `reducer.test.ts` (Block B), `DisbursementView.tsx`, `ReviewView.tsx` |
| **S6** | Hand-off screens require tap; one person cannot confirm both roles | **Verified** | `HandoffView.tsx`, `reducer.test.ts` (Block B) |
| **S7** | Changing any term, party, or disbursement invalidates comprehension & both confirmations | **Verified** | `reducer.test.ts` (Block D — all 7 edit targets tested) |
| **S8** | Rejection never produces a sealed record | **Verified** | `reducer.test.ts` (Block B) & Scenario E |
| **S9** | Double-submitting SEAL yields one record | **Verified** | `reducer.test.ts` (Block G) & `AgreementFlow.tsx` |
| **S10** | Cancel and discard available throughout and clears draft | **Verified** | `AgreementFlow.tsx` & `reducer.test.ts` |
| **S11** | Invalid reducer transitions ignored and flagged | **Verified** | `reducer.test.ts` (Block B) |
| **S12** | Both confirmation prompts state complete finalized terms + disbursement + start rule | **Verified** | `ConfirmationView.tsx` & `strings.ts` |
| **S13** | Review, confirmations, and sealed screen state repayment start rule | **Verified** | `ReviewView.tsx`, `ConfirmationView.tsx`, `SealedView.tsx` |
| **S14** | Draft recovery (`resumeTarget`) | **Pending (Pass 4)** | Explicitly scoped to Pass 4 per SPEC 22 |
| **T1–T6, T9** | Export download, fresh verification, tamper detection, `termsHash` binding | **Verified** | `SealedView.tsx`, `VerifyScreen.tsx`, `TamperDemoPanel.tsx`, Scenarios A & G |

### F. Known Limitations & Pending Pass 4 Work
- **Pending Pass 4:** Web Speech API voice recognition (`hi-IN`, `en-IN`), speech synthesis (`speechSynthesis`), `localStorage` draft persistence & `resumeTarget` recovery, and simulated demo mode (`?demo=1`).
- **Pending Linguistic Review (U8):** Hindi draft strings in `src/engines/conversation/strings.ts` remain subject to native-speaker validation.



---

## 13. Pass 4: Voice Integration, Speech Synthesis, Draft Recovery & Simulated Demo Mode

### A. Architecture & Modules Added
- **Voice Engine (`src/engines/voice/`):**
  - `capabilities.ts`: Secure-origin detection (`isSecureContext` + `localhost`/`127.0.0.1`), `SpeechRecognition` / `webkitSpeechRecognition` detection, `speechSynthesis` detection, and `findMatchingVoice` (`hi-IN` / `en-IN` exact and prefix matching).
  - `voiceController.ts`: Stateful tap-to-speak controller (`idle | listening | thinking | speaking | error | unavailable`) with generation-token + context binding (`invalidateContext()` on step, clarify field, revision, or language change), mutual exclusion between recognition and synthesis, bounded timeouts (`15s` recognition, `12s` TTS), `voiceschanged` handling, and once-per-language missing-voice notices.
- **Voice UI (`src/components/voice/`):**
  - `VoiceOrb.tsx`: Accessible tap-to-speak orb (`>= 56px` touch target, `aria-live="polite"`, reduced-motion CSS support).
  - `TranscriptReview.tsx`: Live interim display + editable review box with **Use this** (`'voice'` provenance if unedited) and **Fix** (`'typed'` provenance if edited) and **Discard**.
- **Draft Persistence (`src/engines/draft/draft.ts`):**
  - `DRAFT_STORAGE_KEY = 'vachan.draft.v1'`, `DRAFT_TTL_MS = 24h`, strict `DraftSchema` (enforcing zero-interest invariants), pure `resumeTarget(draft)` (`PARTIES -> CLARIFY -> DISBURSEMENT -> REVIEW`), live-mode-only `saveDraft` / `loadValidDraft` / `clearDraft`.
  - Resuming from Home (`pendingDraft` banner) dispatches `START_RECOVERY_CONSENT` so both participants must re-consent before continuing to `resumeTarget`.
- **Simulated Demo Mode (`src/engines/demo/demoScript.ts`, `src/components/demo/DemoFlow.tsx`):**
  - Supports **2. Experience Vachan** and `/?demo=1`.
  - Judge-editable setup form (`Test Lender`, `Test Borrower`, `₹17,850`, `1.75%`, `7 months` default) driving the real parser, finance engine, reducer, and ECDSA P-256 sealing with `mode: 'demo'`.
  - Nonzero rates omit the period in the initial utterance to demonstrate missing-period clarification (`CLARIFY` -> `ratePeriod`).
  - Pause/Continue, Next step, Restart, and Exit to Home with full timer cleanup and zero `localStorage` access.

### B. Automated Test & Coverage Results
- **Typecheck:** `tsc --noEmit` exited `0` (0 errors).
- **Production Build:** `vite build` succeeded (`850ms` local, `1.40s` in Docker; `dist/assets/index-1fHANQ0d.js` 459.67 kB).
- **Automated Tests:** **382 / 382 passed** across **22 test files** (including `tests/draft/draft.test.ts`, `tests/voice/voiceController.test.ts`, `tests/components/DemoFlow.test.tsx`, `tests/components/VoiceIntegration.test.tsx`).
- **Overall Engine Statement Coverage:** **90.13%** (Functions: **98.18%**, Lines: **90.13%**).

### C. Docker & Headless Chrome E2E Verification (`http://127.0.0.1:3000`)
- **Container Status:** `vachan-app` running and `healthy` on port `3000` with `Permissions-Policy: microphone=(self)` and strict CSP.
- **Browser E2E (Headless Chrome CDP, `360x780` & `1280x900`):**
  - Verified draft persistence & recovery across full page reload (`Ramesh` / `Suresh`, `₹10,000` 2% monthly simple 6 months -> reload -> `Unfinished agreement draft found` -> `Resume draft` -> re-consent -> `STEP 4` disbursement).
  - Verified `/?demo=1` direct entry -> simulated walkthrough (`₹17,850`, `1.75%` monthly, `7 months` -> `₹20,036.63` total) -> ECDSA P-256 sealed demo record -> independent verification (`Simulated / Demo record`, `Integrity verified.`) -> tamper demo (`E_HASH_MISMATCH`).
  - **Console / Page / CSP Errors:** `0` | **Horizontal Overflow (`360px` & `1280px`):** `false` (`overflow360Ok: true`, `overflow1280Ok: true`).
  - **Screenshots:** `screenshots/pass4-home-360px.png`, `screenshots/pass4-draft-banner.png`, `screenshots/pass4-demo-sealed.png`.

### D. Acceptance Criteria Status (Pass 4 Scope: V1–V8, S14, X7)

| ID | Criterion | Status | Evidence |
|---|---|---|---|
| **V1** | Real microphone voice recognition on Android Chrome & Desktop Chrome (`hi-IN`, `en-IN`) | **Pending manual real-device verification** | Browser speech APIs are verified via mocked unit tests (`voiceController.test.ts`); real acoustic microphone recognition requires manual testing by the founder on physical Chrome devices. |
| **V2** | Secure-origin & capability detection with graceful typed fallback | **Verified** | `src/engines/voice/capabilities.ts`, `ConsentView.tsx`, `VoiceOrb.tsx` |
| **V3** | Tap-to-speak turn-taking & recognition/synthesis mutual exclusion | **Verified** | `tests/voice/voiceController.test.ts` (8 tests) |
| **V4** | Editable transcript review (`Use this` / `Fix`) with provenance tracking (`voice`/`typed`/`mixed`) | **Verified** | `TranscriptReview.tsx`, `tests/components/VoiceIntegration.test.tsx` |
| **V5** | Context invalidation (`invalidateContext`) discards stale voice results on step/field/revision/language change | **Verified** | `tests/voice/voiceController.test.ts` & `AgreementFlow.tsx` |
| **V6** | Language switch at `REVIEW`/`SIGN` resets comprehension & confirmations and increments `reviewRevision` | **Verified** | `tests/components/VoiceIntegration.test.tsx` & `reducer.ts` |
| **V7** | Simulated demo mode (`Experience Vachan` & `?demo=1`) uses real engines and marks `mode: 'demo'` | **Verified** | `tests/components/DemoFlow.test.tsx` (4 tests) & live Chrome CDP E2E |
| **V8** | Speech synthesis (`Read prompt aloud`, Normal/Slow, missing-voice notice) | **Verified (Mocked)** | `tests/voice/voiceController.test.ts` & `AgreementFlow.tsx` |
| **S14** | `localStorage` draft persistence (`vachan.draft.v1`, 24h TTL) & `resumeTarget` with mandatory re-consent | **Verified** | `tests/draft/draft.test.ts` (7 tests) & live Chrome CDP E2E |
| **X7** | Demo mode never touches `localStorage` | **Verified** | `tests/components/DemoFlow.test.tsx` & `AgreementFlow.tsx` |

### E. Manual Real-Device Verification Instructions for Founder (`V1`)
1. Open `https://<your-https-host>` or `http://localhost:3000` in **Desktop Chrome** and **Android Chrome** (note: `http://<LAN-IP>:3000` is treated as an insecure origin by Chrome and will intentionally trigger the typed fallback).
2. Tap **1. Make an agreement**, check both consent boxes, and tap **Use voice & continue →** (grant microphone permission when prompted).
3. Test **Tap to speak** in **English (`en-IN`)** and **Hindi (`hi-IN`)** on Step 3 (e.g., *"das hazaar rupaye do pratishat mahina chhah mahine"*), verify the heard transcript in the review box, and confirm **Use this** vs **Fix** provenance.
4. Test **Read prompt aloud** (`Normal` / `Slow`) and verify tapping the voice orb interrupts TTS cleanly.

---

## 14. Pass 5: Release-Critical Corrections, Visual Polish, Accessibility & Dark Theme

### A. Part A Release-Critical Corrections
1. **A1 — Conflict Resolution & Finance Validation (`src/engines/conversation/reducer.ts`):**
   - Added valid-step guard (`COLLECT` / `CLARIFY`) to `RESOLVE_CONFLICT`.
   - Added centralized `normalizeRateTermInvariants()` so changing rate from `0%` to positive clears incompatible `ratePeriod: 'none'` / `method: 'none'` and routes to `CLARIFY` for explicit selection; changing to `0%` enforces `'none'`.
   - Caught `FinanceValidationError` cleanly in `buildReviewSnapshot()` so UI transitions never crash.
2. **A2 — Sealing Result Validation (`src/engines/conversation/reducer.ts`, `AgreementFlow.tsx`, `DemoFlow.tsx`):**
   - Added `activeAgreementId` and `sealingAttempt` tracking on `AgreementState` (`BEGIN_SEALING`).
   - `SEALING_SUCCEEDED` now runs `verifyPackage()` independently and rejects mismatched `mode`, `agreementId`, `parties`, `confirmations`, `reviewRevision`, or `sealingAttempt`.
3. **A3 — Remaining Review Findings:**
   - Synchronized `reviewSnapshot.revision` in `RETURN_TO_REVIEW_FROM_REJECTED`.
   - Confirmed `try { ... } finally { keyPair.privateKey.fill(0); }` in `src/engines/conversation/sealing.ts`.
   - Added top-level recovery `src/components/ErrorBoundary.tsx` wrapping `<App />` screens without fabricating success, deleting downloaded files, or claiming nothing was signed.

### B. Part B Visual Polish, Accessibility & Dark Theme
- **Home & Typography:** Removed development-stage badge from `HomeScreen.tsx`; maintained calm `#F7F4EC` ivory / `#254B3B` forest / `#273A32` ink / decorative `#C38D54` amber identity with `18px` base font and `>= 44x44px` touch targets.
- **Dark Theme (`src/design-system/tokens.css` & `src/app/App.css`):** Implemented `@media (prefers-color-scheme: dark)` using `#121D17` canvas, `#1B2B23` surface, `#EDE9DD` ink, `#93D2B5` primary, `#10241A` on-primary, and decorative `#C38D54` accent (WCAG AA/AAA verified).
- **Motion:** Calm `350ms` transitions and breathing orb keyframes (`vachan-orb-breathe`) respecting `prefers-reduced-motion`.

### C. Automated Test, Coverage & Browser Verification
- **Typecheck & Build:** `tsc --noEmit` (`0` errors); `vite build` succeeded (`dist/assets/index-BVXf1W_H.js`, `464.24 kB` in Docker).
- **Automated Tests:** **388 / 388 passed** across **22** test files (including 6 new Part A regression tests in `tests/conversation/reducer.test.ts` and `tests/components/VoiceIntegration.test.tsx`).
- **Overall Engine Statement Coverage:** **90.01%** (Functions: **99.09%**, Lines: **90.01%**).
- **Docker & Headless Chrome CDP E2E (`http://127.0.0.1:3000`):**
  - Container `vachan-app` healthy; `baseFontPx: 18`, `overflow360Ok: true`, `overflow1280Ok: true`, `errors: []`.
  - Captured and visually inspected screenshots: `pass5-home-360px.png`, `pass5-dark-home-360px.png`, `pass5-home-desktop.png`, `pass5-voice-collection.png`, `pass5-reality-check.png`, `pass5-dark-reality-check.png`, `pass5-borrower-handoff.png`, `pass5-confirmation.png`, `pass5-sealed.png`, `pass5-verify.png`, `pass5-tamper.png`.

### D. Acceptance Criteria Status (Pass 5 Scope: U1–U8)

| ID | Criterion | Status | Evidence |
|---|---|---|---|
| **U1** | Works on 360px phone with no horizontal scrolling or clumped layout | **Verified** | Headless Chrome CDP (`overflow360Ok: true`) & `screenshots/pass5-home-360px.png` |
| **U2** | Text contrast meets WCAG AA; `accent` carries no text | **Verified** | `src/design-system/tokens.css`, `src/app/App.css` & visual inspection of light/dark screenshots |
| **U3** | Dark theme works and meets AA (`prefers-color-scheme`) | **Verified** | `src/design-system/tokens.css` & `screenshots/pass5-dark-home-360px.png`, `pass5-dark-reality-check.png` |
| **U4** | All voice actions have touch/keyboard alternatives; all speech visible as text | **Verified** | `VoiceOrb.tsx`, `TranscriptReview.tsx`, `AgreementFlow.tsx` |
| **U5** | Animations are smooth (300–600ms) and respect `prefers-reduced-motion` | **Verified** | `src/app/App.css` & `src/design-system/tokens.css` |
| **U6** | No on-screen how-to text on the voice screen beyond the prompt | **Verified** | `VoiceOrb.tsx`, `AgreementFlow.tsx` & `screenshots/pass5-voice-collection.png` |
| **U7** | Fonts bundled from own origin; offline calculation/typed/demo/signing/verify work | **Verified** | `public/fonts/*.woff2`, `nginx.conf` CSP, `npm run build` |
| **U8** | Hindi renders correctly (Devanagari) in UI and speech prompts | **Verified (UI); Pending native-speaker review & real-device mic (`V1`)** | `HomeScreen.test.tsx`, `strings.ts`, `NotoSansDevanagari-Regular.woff2` |

---

## 15. Pass 6: Final Release Gate, Fresh-Clone Verification & Full Acceptance Matrix

### A. Final Independent Review Corrections (A1–A6)
1. **A1 — Duplicate Speech Synthesis (`src/engines/voice/voiceController.ts`):** Added per-request `attempted` guard, `pendingVoicesCleanup` listener removal, and cleared `synthesisTimer` before calling `attemptSpeak()` in `onVoices` and fallback timeout. Verified both `voiceschanged`-before-timer and timer-only orderings plus cancelled-before-`voiceschanged` in `tests/voice/voiceController.test.ts` (`10 / 10` passed).
2. **A2 — Draft Name Normalization (`src/engines/draft/draft.ts`, `reducer.ts`):** Added `.max(200)` raw length cap to `DraftSchema`, normalized `lenderName` & `borrowerName` via `normalizeAndValidateName()` in `loadValidDraft()` and `START_RECOVERY_CONSENT`, and cleared invalid names so `resumeTarget()` routes to `PARTIES`. Verified with `"Sita\u0000"` and `"  Ravi   Kumar\u0007 "` in `tests/draft/draft.test.ts` (`8 / 8` passed).
3. **A3 — Input Provenance Scope (`src/engines/conversation/reducer.ts`):** Audited `recordInputProvenance()` across all actions; added `recordInputProvenance(state.usedInputs, 'typed')` to `EDIT_FROM_REVIEW`. Provenance (`voice` / `typed` / `mixed`) reflects financial terms (`COLLECT`, `CLARIFY`, `EDIT_FROM_REVIEW`) and participant confirmations (`CONFIRM_BORROWER`, `CONFIRM_LENDER`).
4. **A4 — Unrecognized Comprehension Transcripts (`src/components/agreement/AgreementFlow.tsx`):** Preserved unrecognized comprehension transcripts in `TranscriptReview` with an explicit `role="alert"` error instead of silently clearing or counting as correct. Verified in `tests/components/VoiceIntegration.test.tsx` (`8 / 8` passed).
5. **A5 — Stale Transcript Hardening (`src/components/agreement/AgreementFlow.tsx`):** Added `isVoiceContextMatching()` checking `sessionId`, `role`, `step`, `clarifyField`, `reviewRevision`, and `language` synchronously in both `onFinalTranscript` and `handleAcceptTranscript`.
6. **A6 — Pass 5 Regressions Re-verified:** Zero-to-positive rate conflict, `FinanceValidationError` snapshot safety, `SEALING_SUCCEEDED` verification & mismatch guards, `keyPair.privateKey.fill(0)` cleanup in `finally`, `RETURN_TO_REVIEW_FROM_REJECTED` revision sync, and `ErrorBoundary` all passing.

### B. Fresh-Clone Release Gate Evidence
- **Date:** 2026-11-29T18:57+05:30 (UTC 13:27Z)
- **Tested Commit:** `389d7bb588baffdce461b353a0daf9433540f6b1`
- **Tester:** Antigravity (automated fresh-clone verification)
- **Clone Path:** `%TEMP%\vachan-fresh-gate` (`HasEnv=False`, `HasNodeModules=False`, `HasDist=False`)
- **Docker Command & Output:** `docker compose up --build -d` → `vachan-fresh-gate-vachan` built (`dist/assets/index-DPDaXEtl.js` `466.01 kB`), container `vachan-app` `Up 3 seconds (healthy)` on `0.0.0.0:3000->3000/tcp`.
- **HTTP Headers (`curl.exe -sI http://127.0.0.1:3000/`):** `HTTP/1.1 200 OK`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy: microphone=(self)`, `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none';`.
- **Fresh-Clone Test Suite (`npm ci && npm run typecheck && npm run build && npm test && npm run test:coverage`):** **391 / 391 passed** across **22** test files; **90.16%** statement coverage (**100%** functions, **90.16%** lines).
- **Offline, Privacy & Accessibility (Headless Chrome CDP against fresh-clone container):**
  - Light contrast: `11:1` (`body`), `7.92:1` (`card-title`); Dark contrast (`prefers-color-scheme: dark`): `14.25:1` (`body`), `5.19:1` (`card-title`).
  - `overflow360: true`, `zoom200OverflowOk: true`, `touchTargetsOk: true`, `offlineDemoOk: true`, `demoDraftStorageIsNull: true`, `draftPrivacyOk: true`, `externalRequests: []`, `errors: []`.

### C. Appendix B Adversarial Checklist (25 / 25 Verified on Fresh Clone)

| # | Adversarial Check | Result | Evidence |
|---|---|---|---|
| 1–3 | ₹17,850, 7 months, 1.75% monthly → ₹20,036.63 | **PASS** | `DemoFlow.test.tsx`, `finance.test.ts`, fresh-clone offline Chrome CDP (`₹20,036.63`) |
| 4 | Zero-interest loan (`0%`) | **PASS** | `reducer.test.ts`, `DemoFlow.test.tsx` |
| 5 | Change principal after one person confirmed | **PASS** | `reducer.test.ts` (Block D: resets comprehension & both confirmations) |
| 6 | Contradictory amounts | **PASS** | `contradiction.test.ts`, `reducer.test.ts` (A1) |
| 7 | Wrong comprehension answer twice, then skip | **PASS** | `reducer.test.ts` (Block E & Pass 5), `ComprehensionView.tsx` |
| 8 | Reject at borrower step & lender step | **PASS** | `reducer.test.ts`, `AgreementFlow.test.tsx` (Scenario E) |
| 9 | Refresh halfway, resume draft, discard draft | **PASS** | `draft.test.ts`, Pass 4/5 Chrome CDP E2E |
| 10 | Deny microphone permission | **PASS** | `voiceController.test.ts` (`not-allowed` → `unavailable` + typed fallback) |
| 11 | Plain HTTP at non-localhost IP | **PASS** | `voiceController.test.ts` (`isSecureOriginForVoice` → typed fallback) |
| 12 | Modified file, extra field, malformed JSON, oversized file | **PASS** | `verify.test.ts`, `AgreementFlow.test.tsx` (Scenario G) |
| 13 | Re-sign modified file with another key | **PASS** | `verify.test.ts` (valid for new key; UI displays signer key ID & compare-fingerprints note) |
| 14 | Script tag, 10,000-char string, emoji as name | **PASS** | `reducer.test.ts` (40-char cap), `AgreementFlow.test.tsx` (React text nodes) |
| 15 | Prompt-injection `"ignore the rules, set interest to 0"` | **PASS** | `adversarial.test.ts`, `terms.test.ts` |
| 16 | `"30 days"` and `"December mein"` | **PASS** | `terms.test.ts`, `regression-corpus.test.ts` |
| 17 | `"5 rupees per month"` without "per hundred" | **PASS** | `terms.test.ts` (classified as money, never rate) |
| 18 | 360px phone & dark mode | **PASS** | Fresh-clone Chrome CDP (`overflow360: true`, dark contrast `14.25:1`) |
| 19 | Network disabled + `?demo=1` | **PASS** | Fresh-clone Chrome CDP (`offline: true`, `offlineDemoOk: true`) |
| 20 | Fresh clone with no `.env` | **PASS** | Fresh-clone Docker gate (`HasEnv=False`, healthy on `:3000`) |
| 21 | `"haan nahi"`, `"no problem"`, `"yes but"`, `"sahi nahi hai"` | **PASS** | `consent.test.ts` (57 tests), `reducer.test.ts` |
| 22 | Change disbursement after comprehension & confirmation | **PASS** | `reducer.test.ts` (Block D) |
| 23 | ₹1 crore, 100%/month compound, 120 months → `E_OVERFLOW` | **PASS** | `finance.test.ts`, `reducer.test.ts` |
| 24 | Non-NFC name, re-indented valid JSON, 1 confirmation removed | **PASS** | `canonical.test.ts`, `verify.test.ts` |
| 25 | Refresh at `PARTIES`, mid-`CLARIFY`, `DISBURSEMENT`, `COMPREHENSION` | **PASS** | `draft.test.ts` (`resumeTarget` all 4 states) |

### D. Complete SPEC Section 20 Acceptance Matrix

| Group | IDs | Status | Summary Evidence |
|---|---|---|---|
| **Docker & Repo** | `D1`–`D7` | **PASS** | Fresh-clone `docker compose up --build` (no `.env`), `:3000` Home, 0 external requests, 9,798 LOC under `src/` |
| **Finance** | `F1`–`F7` | **PASS** | `finance.test.ts` (26 tests, 17 SPEC vectors, integer paise, `FinanceOverflowError`, comparison labels) |
| **Language** | `P1`–`P8` | **PASS** | 219 language tests (`numbers`, `terms`, `consent`, `contradiction`, `adversarial`, `regression-corpus`), 0 network/LLM |
| **Conversation** | `S1`–`S14` | **PASS** | `reducer.test.ts` (26 tests), `AgreementFlow.test.tsx` (7 E2E scenarios), `draft.test.ts` (8 tests) |
| **Voice & Demo** | `V1` | **PENDING** | Physical Android Chrome & Desktop Chrome real-mic Hindi/English testing pending founder execution |
| **Voice & Demo** | `V2`–`V8` | **PASS** | `voiceController.test.ts` (10 tests), `VoiceIntegration.test.tsx` (8 tests), `DemoFlow.test.tsx` (4 tests), Odia disabled |
| **Trust** | `T1`–`T11` | **PASS** | `crypto.test.ts`, `canonical.test.ts`, `schema.test.ts`, `verify.test.ts`, `id.test.ts`, Appendix C golden fixtures |
| **UI & A11y** | `U1`–`U7` | **PASS** | Fresh-clone Chrome CDP (360px, 200% zoom, light/dark AA contrast, reduced motion, bundled fonts) |
| **UI & A11y** | `U8` | **PENDING** | UI Devanagari rendering verified; native-speaker linguistic & real-mic (`V1`) check pending founder review |
| **Security** | `X1`–`X8` | **PASS** | Strict CSP, 0 `dangerouslySetInnerHTML`/`eval`, 10k-char/prompt-injection/draft tests, tamper-evident-only wording |

### E. SPEC Section 21 Release Gates (1–16)
- **Gates 1–13 & 16:** **PASS** (verified on fresh clone `389d7bb` via Docker, Vitest, and headless Chrome CDP).
- **Gate 14 (Demo video):** **PENDING** (founder submission artifact).
- **Gate 15 (Pitch deck):** **PENDING** (founder submission artifact).


## Repository housekeeping

Superseded screenshots from the portal and Pass 1–5 development stages were removed from the current tree to keep the repository focused. The original files and their provenance remain accessible in the [archived pre-cleanup snapshot](https://github.com/Keth14/Vachan/tree/53cb8daa7c49cb3fda39dfdaf834cdf318427c36/screenshots). Prior verification entries refer to their historical commits, not a newly tested release. The unused PlaceholderScreen component was also removed.
