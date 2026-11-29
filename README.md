# वचन · Vachan v0.1

> **Every promise deserves a record.**

Vachan (वचन) is a voice-first application designed for the *India Runs on Voice* hackathon (by Scaler and Wispr) that helps two people understand, confirm, preserve, and independently verify a spoken personal-loan agreement.

---

## 1. Quick Start

### Docker (One-Command Startup)

Vachan runs as a self-contained container with zero external configuration or backend requirements:

```bash
docker compose up --build
```

Open your browser to:

```text
http://localhost:3000
```

*Note: No environment variables or `.env` files are required. The application starts immediately on port 3000.*

---

## 2. Local Development

### Prerequisites

- Node.js 18+ (tested on Node.js 20 and 22)
- npm 9+

### Commands

```bash
# Install dependencies (pinned lockfile)
npm ci

# Start development server
npm run dev

# Run TypeScript typecheck
npm run typecheck

# Run unit tests (non-interactive Vitest)
npm test

# Run unit test coverage report
npm run test:coverage

# Build production bundle
npm run build

# Preview production build locally on port 3000
npm run preview
```

---

## 3. Technology & Dependencies

Vachan adheres to a strictly audited, minimal dependency allowlist with zero backend, zero database, zero external APIs, and zero CDN dependencies.

### Runtime Dependencies

| Package | Version | Purpose |
|---|---|---|
| `react` | `18.3.1` | Declarative user interface |
| `react-dom` | `18.3.1` | DOM renderer for React |
| `zod` | `3.24.2` | Strict schema validation for records and envelopes |
| `decimal.js` | `10.6.0` | 50-digit deterministic financial arithmetic |
| `@noble/curves` | `1.9.7` | Bundled, standalone ECDSA P-256 curve cryptography |
| `@noble/hashes` | `1.8.0` | Bundled, standalone SHA-256 hashing |

### Runtime Capability Matrix

| Function | Depends on | Runtime Requirement |
|---|---|---|
| Financial calculations | Local deterministic code | Fully offline |
| Canonicalization & schema validation | Local deterministic code | Fully offline |
| Cryptographic signing & verification | Bundled `@noble/*` libraries | Fully offline, works on plain HTTP |
| Agreement ID (UUID v4) generation | `crypto.getRandomValues()` | Fully offline, works on plain HTTP |
| Typed interaction | Local React application | Fully offline |
| Draft recovery *(planned)* | Browser `localStorage` | Fully offline |
| Speech recognition *(planned)* | Browser Speech Recognition API | Requires Chromium browser, vendor speech service may require network |
| Speech synthesis *(planned)* | Browser Speech Synthesis API | Depends on voices installed on device |

*Offline qualification:* Once loaded, all financial calculations, canonicalization, digital signing, and independent verification operate completely offline with no network connectivity. Natural voice recognition, when enabled in later passes, relies on the browser's native Web Speech API which may connect to browser vendor services.

---

## 4. Implementation Status (Passes 1–3 Implemented vs Planned)

### Completed in Pass 1 (Trust & Finance Foundation)

- [x] **Repository Scaffold:** React 18, TypeScript strict mode, Vite, Vitest.
- [x] **Deterministic Finance Engine:** Exact half-up rounding to nearest paise, 50-digit precision with `decimal.js`, overflow protection throwing `FinanceOverflowError` (`E_OVERFLOW`), comparison metrics, all 17 test vectors from SPEC 7.3 passing.
- [x] **Strict Canonical JSON & SHA-256:** RFC 8785 subset rejecting floats, NaN, negative zero, unescaped/control characters, decomposed Unicode (NFD), and non-plain objects. Known-answer SHA-256 vector verified.
- [x] **Record & Export Schemas:** Strict Zod schemas enforcing canonical strings, boundaries, and envelope integrity.
- [x] **Cryptographic Trust Foundation:** Fresh ECDSA P-256 session keypairs, SHA-256 single-pass digest, low-S signature enforcement, `termsHash`, `recordHash`, agreement fingerprint, and signer key ID. Verified against independently generated golden fixtures.
- [x] **9-Step Independent Verification Contract:** Zero-throw `verifyPackage(input: string | Uint8Array)` implementing strict structural and semantic checks in exact sequence.
- [x] **UUID v4 Generator & Hostile-Environment Compatibility:** Pure `crypto.getRandomValues()` implementation functioning in plain-HTTP contexts where `crypto.subtle` and `crypto.randomUUID` are undefined.
- [x] **Shell Home Screen & Design Tokens:** Human, calm, grounded aesthetic in ivory (`#F7F4EC`) and forest green (`#254B3B`), accessible touch targets (≥44px), mobile-responsive down to 360px without horizontal scroll, bilingual English/Hindi toggle.
- [x] **Bundled OFL Typography:** Bundled `Noto Sans` and `Noto Sans Devanagari` WOFF2 fonts with license files. Zero external CDN requests.
- [x] **Docker Architecture:** Multi-stage `Dockerfile`, non-root Nginx (`nginxinc/nginx-unprivileged:1.27.2-alpine`) serving port 3000, SPA fallback, strict CSP and security headers, and `docker-compose.yml`.

### Completed in Pass 2 (Deterministic Language Engine)

- [x] **Input Normalization & Lexicons:** NFC normalization, Devanagari digit conversion (`०–९`), Indian/international digit grouping validation, complete 0–100 English, Devanagari, and Romanized Hindi number lexicons (`dedh`, `dhai`, `sawa`, `sadhe`, `sau`, `hazaar`, `lakh`, `crore`).
- [x] **Semantic Term Extraction & Safety Guards:** Exact `Decimal.js` number grammar, span-separated rate/saikda/duration/money extraction, missing rate period detection, unsupported unit refusal (`days`, `weeks`, calendar dates, unsupported rate intervals), and shared Unicode-aware negation safeguard (`NEGATED_VALUE`).
- [x] **Strict Consent & Contradictions:** Whole-utterance yes/no/unclear classifier and explicit contradiction detection against existing terms.

### Completed in Pass 3 (Typed Agreement Flow, Signing, Export & Verification UI)

- [x] **Pure Conversation Reducer (`src/engines/conversation/`):** All 16 frozen SPEC states with revision-guarded transitions, reset invariants (clearing comprehension and both confirmations on any term/party/disbursement edit), and isolated pre-seal verification/signing.
- [x] **Complete Typed Agreement Flow:** Dual consent taps, normalized self-declared party names, free-form collection, ordered step-by-step clarification with structured fallbacks, disbursement status before Review, Review & Reality Check (`Comparison, not agreed`), borrower & lender handoffs, borrower comprehension check (with honest outcome wording), separate confirmations, and sealing.
- [x] **Export, Independent Verification & Tamper Demo:** Blob JSON download (`vachan-<id>.json`), fresh-session file-byte verification (`verifyPackage`), and real in-memory tamper demonstration (`E_HASH_MISMATCH`).

### Planned for Subsequent Passes

- **Pass 4:** Speech recognition (push-to-talk orb) & synthesis wrappers, typed fallback flow, unencrypted `localStorage` draft recovery (`resumeTarget`), simulated demo mode (`?demo=1`).
- **Pass 5:** Dark theme, accessibility refinements, real Android device validation.
- **Pass 6:** Adversarial testing, end-to-end suite, final presentation materials.

---

## 5. Security Architecture

Vachan enforces defense-in-depth through architectural constraints:

1. **Zero Runtime Network Calls:** The application makes no `fetch`, `XMLHttpRequest`, `WebSocket`, or beacon calls.
2. **Strict Content Security Policy (CSP):**
   ```text
   default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none';
   ```
   *Note: Zero inline styles or eval are used in production; all assets and fonts are self-hosted.*
3. **No Dynamic Code Execution:** Prohibits `eval`, `new Function`, `dangerouslySetInnerHTML`, and inline event attributes.
4. **Ephemerality of Private Keys:** Private signing keys are generated in session memory using `crypto.getRandomValues()` and are never stored in `localStorage`, cookies, or exported packages.
5. **No Secrets or Tracking:** No analytics, trackers, telemetry, or third-party SDKs.

---

## 6. Known Limitations

In compliance with SPEC Section 24, Vachan states its limitations transparently:

- **Self-Declared Identity:** Participant names are entered or spoken as self-declarations. Vachan does not perform KYC or verify government identities.
- **Key-Bound Integrity:** A verified signature proves the package has not been altered since being signed by the embedded key. Parties should compare the agreement fingerprint (`XXXX · XXXX · XXXX`) with each other.
- **Device Timestamps:** Timestamps reflect device-reported clocks and do not represent trusted cryptographic time-stamping authority (TSA).
- **Voice Recognition Dependency:** Browser-based speech recognition requires Chromium browsers and active speech service support. Accents and noisy environments may require using the built-in typed fallback.
- **Draft Storage:** Saved drafts in `localStorage` are stored unencrypted in the user's browser.
- **Legal Standing:** Vachan records spoken intentions. It is not a licensed financial institution, escrow agent, or legal counsel.
- **Loan Scope:** v0.1 supports single-payment personal loans with duration measured in whole months starting from receipt of funds. Instalments, collateral, and late fees are out of scope.

---

## 7. AI-Assisted Development Disclosure

Vachan v0.1 has been built with transparent AI collaboration:

- **Antigravity (Google DeepMind):** Lead developer and exclusive codebase author — implementation, integration, testing, and debugging.
- **ChatGPT (OpenAI):** Project coordinator, product architect, creative director, and independent architecture reviewer.
- **Claude (Anthropic):** Independent technical, mathematical, and cryptographic reviewer; author of test vectors and verification fixtures.
- **Gemini (Google):** Multilingual Hindi evaluation, market research, and simulated judging.
- **Saketh (Founder):** Final decision-making authority, vision, and competition submission ownership.

---

## 8. License

Application source code is proprietary to the Vachan team for the *India Runs on Voice* competition.
Bundled fonts (`Noto Sans`, `Noto Sans Devanagari`) are licensed under the SIL Open Font License 1.1 (see [`LICENSE-FONTS`](./LICENSE-FONTS)).

---

## 9. Pass 4: Voice Recognition, Speech Synthesis, Draft Recovery & Simulated Demo Mode

### Voice Capabilities & Browser Requirements
- **Speech Recognition (`SpeechRecognition` / `webkitSpeechRecognition`)** and **Speech Synthesis (`speechSynthesis`)** are integrated in [`src/engines/voice/`](./src/engines/voice/) (`capabilities.ts`, `voiceController.ts`).
- **Secure-context gating:** Voice input requires HTTPS or `localhost`/`127.0.0.1` (`isSecureContext`) plus `SpeechRecognition`/`webkitSpeechRecognition`. On HTTP LAN IPs, unsupported browsers (e.g., Firefox/Safari without recognition), or denied microphone permissions, Vachan displays a clear fallback notice and routes seamlessly to typed input.
- **Tap-to-speak & Turn-taking:** Recognition and synthesis are mutually exclusive (tapping the orb cancels active TTS before listening; starting TTS stops recognition).
- **Editable Transcript Review:** Voice transcripts are never silently auto-submitted for financial terms or yes/no consent; users review what was heard and explicitly tap **Use this** (preserving `'voice'` provenance) or **Fix** (preserving `'typed'` provenance, combining to `'mixed'` if both are used).

### Draft Persistence & Recovery (`vachan.draft.v1`)
- Live-mode progress is persisted unencrypted in `localStorage` under `vachan.draft.v1` with a 24-hour TTL (`DRAFT_TTL_MS`), validated strictly by Zod (`DraftSchema`) in [`src/engines/draft/draft.ts`](./src/engines/draft/draft.ts).
- Resuming a draft always requires **fresh participant consent** (`START_RECOVERY_CONSENT`) before routing to `resumeTarget(draft)` (`PARTIES`, `CLARIFY`, `DISBURSEMENT`, or `REVIEW`).
- Demo mode (`mode: 'demo'`) never reads, writes, or clears `localStorage`.

### Simulated Demo Mode (`Experience Vachan` / `?demo=1`)
- Accessible from **2. Experience Vachan** on the Home screen or directly via `/?demo=1`.
- Allows customizing Lender, Borrower, Principal, Rate (including `0%` zero-interest), and Duration, then drives the **real** `conversationReducer`, `extractTerms`, `calculateFinance`, and ECDSA P-256 `sealAgreement` pipeline (`mode: 'demo'`).
- Sealed demo records carry `mode: 'demo'` and display **Simulated / Demo record** in both the sealed view and the independent verifier.

---

## 10. Pass 5: Integration Hardening, Visual Polish, Accessibility & Dark Theme

- **Part A Hardening:**
  - Centralized rate/period/method invariant normalization (`normalizeRateTermInvariants`) in `src/engines/conversation/reducer.ts` so resolving a `0%` → positive rate conflict clears incompatible `'none'` values and routes to `CLARIFY` instead of throwing `FinanceValidationError`.
  - Hardened `SEALING_SUCCEEDED` to independently run `verifyPackage()`, verify `mode`, `activeAgreementId`, `parties`, finalized `confirmations`, and `sealingAttempt`.
  - Synchronized `reviewSnapshot.revision` on `RETURN_TO_REVIEW_FROM_REJECTED` and added a top-level recovery [`ErrorBoundary`](file:///C:/Users/vaans/Downloads/Vachan%20Prop/src/components/ErrorBoundary.tsx) that preserves downloaded files and never fabricates sealing status.
- **Visual Design & Dark Theme (SPEC 14 & 15):**
  - Removed development-stage badges from the public Home screen.
  - Added automatic `prefers-color-scheme: dark` theme in [`src/design-system/tokens.css`](./src/design-system/tokens.css) (`#121D17` canvas, `#1B2B23` surface, `#EDE9DD` ink, `#93D2B5` primary, decorative `#C38D54` accent).
  - Calm `350ms` transitions, breathing voice orb states, `>= 18px` base typography, `>= 44x44px` touch targets, and `prefers-reduced-motion` support.
