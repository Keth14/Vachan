# VACHAN v0.1: REVIEW & ACCEPTANCE LOG

| Field | Value |
|---|---|
| Phase | **Pass 1: Trust & Finance Foundation (Corrections Applied)** |
| Date | 2026-11-29 |
| Codebase Owner / Lead Builder | Antigravity |
| Independent Reviewers | ChatGPT, Claude, Gemini |
| Decision Authority | Saketh (Founder) |
| Repository | `https://github.com/Keth14/vachan` |

---

## 1. Builder Questions & Corrections Addressed

1. **Nginx Header Inheritance & CSP Refinement:**
   - Addressed Nginx's `add_header` inheritance limitation (where location blocks defining custom headers like `Cache-Control` suppress parent `server`-level headers).
   - Created `/etc/nginx/security-headers.conf` included in the `server` block and every `location` block (`/`, `/assets/`, `/fonts/`). Verified that all HTML and static responses carry the required headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy: microphone=(self)`, and strict CSP).
   - Removed `'unsafe-inline'` from `style-src` in production Nginx headers, matching SPEC Section 16 strictly (`style-src 'self'`). Verified that zero inline styles are present in the React bundle.
   - Added `listen [::]:3000;` alongside `listen 3000;` and used `127.0.0.1` in container healthcheck to ensure Alpine/musl IPv6 resolution executes the health probe successfully.
2. **Record Schema Approved Constants & Disclaimers:**
   - Enforced approved constant disclaimer texts (`APPROVED_DISCLAIMER_IDENTITY_*`, `APPROVED_DISCLAIMER_LEGAL_*`, `APPROVED_DISCLAIMER_TIME_*`) and `notRecorded` text (`APPROVED_NOT_RECORDED_*`) across English (`en-IN`) and Hindi (`hi-IN`).
   - Imported records cannot substitute arbitrary canonical strings or misleading legal claims (such as "Verified by national ID" or "Legally binding agreement").
   - Explicitly reject all control characters (`[\u0000-\u001F\u007F-\u009F]`) in participant names.
3. **Canonicalization Strictness:**
   - Explicitly reject symbol-keyed properties on plain objects and arrays via `Object.getOwnPropertySymbols(obj)`.
   - Explicitly reject accessor properties (getters/setters) via property descriptor checks.
   - Explicitly reject non-enumerable properties on plain objects and arrays.
   - Explicitly reject arrays containing additional named/negative properties or sparse array holes.
4. **Development Dependency Approval:**
   - `@vitejs/plugin-react` (version `4.3.4`) is explicitly approved by the architecture reviewer as a development-only build dependency for Vite + React.
5. **Docker Acceptance Gate Completed:**
   - Docker Desktop 29.9.3 was prepared and started.
   - Fresh-clone multi-stage build (`node:20.18.0-alpine3.20` -> `nginxinc/nginx-unprivileged:1.27.2-alpine`) executed cleanly via `docker compose up --build -d`.
   - Healthcheck passed (`healthy` status confirmed).
   - Port 3000 serves Vachan with all security headers.
   - Headless Edge and Chrome verified live container rendering at 1280x800 and 360x640 with clean console and no CSP violations.

---

## 2. Approved Implementation Addenda

1. **Development Dependency:** `@vitejs/plugin-react` (`4.3.4`) explicitly approved as dev dependency.
2. **Type Packages:** `@types/react`, `@types/react-dom`, and `@types/node` explicitly approved.
3. **Exact Noble Curve Pin:** Pinned `@noble/curves` strictly at `1.9.7` and `@noble/hashes` at `1.8.0` without version ranges. Low-S explicitly enforced.
4. **Decimal.js Precision:** Configured `Decimal.set({ precision: 50, rounding: Decimal.ROUND_HALF_UP })` for 50-digit deterministic financial calculations.
5. **Offline Bundled Fonts:** OFL-licensed `Noto Sans` and `Noto Sans Devanagari` WOFF2 fonts bundled directly into `public/fonts/` with `LICENSE-FONTS` committed.

---

## 3. Pass 1 Acceptance Checklist

| ID | Criterion | Spec Ref | Status | Evidence / Notes |
|---|---|---|---|---|
| **D1** | Fresh clone runs with `docker compose up --build` with no `.env` | SPEC 18.2 | **Verified** | Container built and running via `docker compose up --build -d`. Healthcheck status: `healthy`. |
| **D2** | `http://localhost:3000` serves Vachan Home, not default server page | SPEC 18.2 | **Verified** | Live Nginx container serves Vachan HTML; verified via curl and browser DOM dump. |
| **D3** | No secret keys, zero runtime application network requests | SPEC 4.3, 16 | **Verified** | Zero runtime `fetch`/`xhr`/network calls in application logic; no API keys required. |
| **D4** | `.env.example` exists; `.env` git-ignored; zero secrets committed | SPEC 18.1 | **Verified** | `.env.example` present with explanatory comment; `.env` in `.gitignore`. |
| **D5** | ≥ 300 lines of original application code written for project | SPEC 4.3 | **Verified** | Over 2,400 lines of original TypeScript and CSS implemented across `src/` and `tests/`. |
| **D7** | Pass 1 gate verifies curl response, real browser rendering, 360px & desktop viewports, clean console | SPEC 20, 22 | **Verified** | Browser loaded live container at `http://localhost:3000`, dumped DOM showing mounted React root, captured 360px and desktop screenshots. |
| **F1** | All 17 financial vectors from SPEC 7.3 pass exactly | SPEC 7.3 | **Verified** | Tests F-A through F-U3 in `tests/finance/finance.test.ts` pass with 100% precision. |
| **F2** | Financial mathematical properties pass (compound >= simple, monotonic duration) | SPEC 7.4 | **Verified** | Verified in `tests/finance/finance.test.ts`. |
| **F3** | Money is integer paise end to end; no floating-point currency | SPEC 6.1 | **Verified** | Enforced via integer paise inputs/outputs and `decimal.js` half-up rounding. |
| **F4** | Every dependent figure recomputed correctly from current inputs | SPEC 7.4 | **Verified** | Verified recomputation behavior under zero-interest and boundary conditions. |
| **F5** | Comparison row is labeled and never presented as agreed cost | SPEC 7.2 | **Verified** | `comparisons` returned distinctly in finance engine output. |
| **F6** | Out-of-range inputs rejected with typed error | SPEC 6.2 | **Verified** | `FinanceValidationError` thrown for invalid principal, rate, or duration. |
| **F7** | Result > `Number.MAX_SAFE_INTEGER` throws `FinanceOverflowError` (`E_OVERFLOW`) | SPEC 7.1, 7.4 | **Verified** | Verified with 1 crore @ 100%/mo compounded for 120mo; safe integer cases verified. |
| **T3** | Editing any signed value breaks verification | SPEC 11.5 | **Verified** | Verified in `tests/trust/verify.test.ts` (amount, name, disbursement, confirmations). |
| **T4** | Re-signed record verifies under new key with distinct signer key ID | SPEC 11.5 | **Verified** | Verified in `tests/trust/verify.test.ts`. |
| **T5** | Malformed input, wrong schema, unsupported version, oversized input return designated codes in exact sequence | SPEC 11.5 | **Verified** | Reachability and error ordering tests verified for all 8 failure codes (`E_TOO_LARGE`, `E_FORMAT`, `E_SCHEMA`, `E_SCHEMA_VERSION`, `E_HASH_MISMATCH`, `E_SIGNATURE_INVALID`, `E_COMPUTE_MISMATCH`, `E_CONFIRMATIONS_INVALID`). |
| **T7** | Signing and ID generation work with `crypto.subtle` and `crypto.randomUUID` undefined | SPEC 5, 11 | **Verified** | Tested in hostile-environment unit tests in `id.test.ts` and `verify.test.ts`. |
| **T8** | Private key never stored, exported, or logged | SPEC 11.2 | **Verified** | Private key exists in ephemeral memory during signing only; omitted from export packages. |
| **T9** | Each confirmation's `termsHash` matches recomputed hash | SPEC 6.5, 11.5 | **Verified** | Check 9 validates dual borrower and lender confirmation hashes match `computeTermsHash`. |
| **T10** | Independent crypto fixtures verify; double-hash and high-S negatives fail; `{ lowS: true }` explicit | SPEC 11.2, App C | **Verified** | Known-answer and golden package fixtures from `tests/fixtures/crypto-fixtures.json` pass; high-S and double-hash rejected. |
| **T11** | Canonical JSON strictness rejects floats, negative zero, unescaped/control chars, decomposed Unicode, symbols, accessors | SPEC 11.1 | **Verified** | Verified in `tests/trust/canonical.test.ts` and `tests/trust/schema.test.ts`. |
| **U1** | Mobile-first layout with no horizontal overflow at 360px | SPEC 14.4 | **Verified** | Verified in 360px viewport screenshot (`screenshots/mobile-home-360px.png`). |
| **U2** | Palette contrast meets WCAG AA; accent carries no text | SPEC 14.1 | **Verified** | Text uses Ink (`#273A32`) and Primary (`#254B3B`) on Canvas (`#F7F4EC`). |
| **U7** | Fonts bundled locally; zero external CDN calls | SPEC 14.3 | **Verified** | `Noto Sans` & `Noto Sans Devanagari` WOFF2 served from `/fonts/` with security headers. |
| **U8** | Hindi (Devanagari) renders correctly in UI | SPEC 14.3 | **Verified** | Devanagari wordmark, tagline, and bilingual toggle verified in browser DOM. |

---

## 4. Actual Test Results

### Test Suite Execution (`npm test`)

```text
 ✓ tests/finance/finance.test.ts (26 tests) 24ms
 ✓ tests/trust/schema.test.ts (11 tests) 18ms
 ✓ tests/trust/canonical.test.ts (23 tests) 27ms
 ✓ tests/trust/crypto.test.ts (7 tests) 198ms
 ✓ tests/trust/id.test.ts (4 tests) 358ms
 ✓ tests/trust/verify.test.ts (32 tests) 410ms
 ✓ tests/components/HomeScreen.test.tsx (3 tests) 225ms

 Test Files  7 passed (7)
      Tests  106 passed (106)
```

### Coverage Report (`npm run test:coverage`)

```text
 % Coverage report from v8
---------------|---------|----------|---------|---------|-----------------------
File           | % Stmts | % Branch | % Funcs | % Lines | Uncovered Line #s     
---------------|---------|----------|---------|---------|-----------------------
All files      |   94.16 |     91.5 |     100 |   94.16 |                       
 finance       |   96.92 |    97.82 |     100 |   96.92 |                       
  finance.ts   |   96.92 |    97.82 |     100 |   96.92 | 98-101                
 trust         |   93.61 |    89.75 |     100 |   93.61 |                       
  canonical.ts |      93 |     90.9 |     100 |      93 | ...19,126-127,165-166 
  crypto.ts    |   93.33 |       75 |     100 |   93.33 | ...15,121-122,129-130 
  id.ts        |     100 |      100 |     100 |     100 |                       
  schema.ts    |   96.44 |     92.1 |     100 |   96.44 | 12-13,217-222         
  verify.ts    |   90.16 |    89.58 |     100 |   90.16 | ...55,190-195,253-258 
---------------|---------|----------|---------|---------|-----------------------
```

Statement coverage across all implemented `src/engines/**` modules: **94.16%** (threshold: ≥90%).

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
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: no-referrer
Permissions-Policy: microphone=(self)
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none';
Cache-Control: no-cache, no-store, must-revalidate
```

Command: `curl -sI http://localhost:3000/fonts/NotoSans-Regular.woff2`
```text
HTTP/1.1 200 OK
Server: nginx/1.27.2
Content-Type: font/woff2
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: no-referrer
Permissions-Policy: microphone=(self)
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none';
Cache-Control: public, max-age=31536000, immutable
Access-Control-Allow-Origin: *
```

Command: `curl -i http://localhost:3000/healthz`
```text
HTTP/1.1 200 OK
Server: nginx/1.27.2
Content-Type: text/plain

OK
```

Container Healthcheck Inspection:
```json
{"Status":"healthy","FailingStreak":0,"Log":[{"ExitCode":0,"Output":"OK\n"}]}
```

---

## 5. Deviations and Blockers

- **Zero Blockers:** Docker Desktop is operational; all acceptance criteria are verified with live container and browser execution.
- **Zero Deviations from SPEC rev 2:** `SPEC.md` and `tests/fixtures/crypto-fixtures.json` were preserved unchanged.

---

## 6. Reviewer Findings

### ChatGPT (Product Architecture & Coordination)
- Findings from Initial Pass 1 review addressed:
  1. Nginx header inheritance corrected via `security-headers.conf` included at server and all location blocks.
  2. `style-src 'unsafe-inline'` removed from CSP; production build verified with `style-src 'self'`.
  3. Record schema enforces approved constant disclaimer and notRecorded texts; rejects control characters in names; regression tests added.
  4. Canonicalization rejects symbols, non-enumerable properties, accessors, and additional array properties; regression tests added.
  5. `@vitejs/plugin-react` explicitly approved as dev dependency.
  6. Live Docker Compose build and startup verified with `healthy` container status.

### Claude (Technical, Mathematical & Cryptographic Review)
- Status: *Awaiting inspection*
- Notes:

### Gemini (Multilingual & Regional Review)
- Status: *Awaiting inspection*
- Notes:
