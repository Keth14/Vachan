# वचन · Vachan v0.1

> **Every promise deserves a record.**

Vachan (वचन) is a voice-first application designed for the *India Runs on Voice* hackathon (by Scaler and Wispr) that helps two people understand, confirm, preserve, and independently verify a spoken personal-loan agreement.

---

## 1. Quick Start

### Docker (One-Command Startup)

Vachan starts with local conversation AI and multilingual transcription without credentials. The first startup downloads model weights and images; use a computer with enough RAM and disk space. Install Git and Docker Desktop (or Docker Engine with Compose), then clone and start:

```bash
git clone https://github.com/Keth14/Vachan.git
cd Vachan
docker compose up --build -d
```

If you already have a local checkout, run `git pull --ff-only origin main` and `docker compose up --build -d` from that directory.

Open your browser to:

```text
http://localhost:3000
```

*No API keys or `.env` file are required for the default local AI stack. Start Docker Desktop first. Initial downloads include a 2.5 GB language model and speech model weights. Use Chrome at http://localhost:3000, grant microphone permission, and wait until the containers are healthy. Local CPU interpretation can take tens of seconds. Use `docker compose down` to stop the stack without deleting models.*

**Try the application:** choose **Start a conversation** for the primary voice experience, or open `http://localhost:3000/?demo=1` for a simulated conversation. In the voice flow, both participants provide consent, speak naturally, and select **Done talking** when finished. Vachan asks for missing information, reads the proposed agreement, and obtains separate confirmations. Physical microphone recognition and unrestricted conversation understanding are not guaranteed.

Historical development screenshots are archived in [the pre-cleanup Git snapshot](https://github.com/Keth14/Vachan/tree/53cb8daa7c49cb3fda39dfdaf834cdf318427c36/screenshots). The remaining screenshots show the conversation-first UI during its development, not a new physical-device validation.

---

## Optional conversation AI (recommended for natural discussion)

Basic mode is a limited rule-based fallback; it is not the intended intelligent experience. Configure a multilingual instruction model via a local OpenAI-compatible server (e.g. Ollama) or a hosted provider. Copy `.env.example` to `.env` and set `VACHAN_AI_URL` (full chat-completions endpoint), `VACHAN_AI_MODEL`, and, if required, `VACHAN_AI_KEY`. Stop the local stack with `docker compose down`, then start with `docker compose -f compose.hosted.yml up --build -d --wait`. Without model configuration this alternate stack deliberately exposes only limited basic mode. The app displays the mode before consent. The API key stays in the gateway process, never in browser assets. For a local model, install it separately and ensure the server is reachable from Docker. No model weights are bundled. Do not expose a paid provider gateway to the public without external access controls; the built-in rate limit is only a basic safeguard.

The model reads the whole discussion and the actual clarification questions, proposing only evidence-backed terms. Financial arithmetic, mandatory review, participant confirmation, signing and verification remain deterministic. The app sends the transcript to the selected provider after disclosure and separate participant consent; the provider's processing/retention policies apply. No transcript is stored by Vachan's gateway. Model outputs are provisional, can be wrong, and must be confirmed.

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

The basic mode retains a minimal dependency allowlist and no database or CDN dependencies. The optional Node gateway contacts only the configured model endpoint.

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
| Draft recovery | Browser `localStorage` (`vachan.draft.v1`) | Fully offline, stored **unencrypted** (24h TTL) |
| Semantic conversation extraction (optional) | Local or configured hosted chat-completions model | Server/model availability; remote use requires consent and connectivity |
| Speech recognition | Faster Whisper (local by default); configured transcription provider or browser Speech Recognition fallback | Requires microphone permission and HTTPS or `localhost`; remote services require network |
| Speech synthesis | Browser Speech Synthesis API | Depends on voices installed on device |

*Offline qualification:* Once loaded, all financial calculations, canonicalization, digital signing, typed input, simulated demo mode (`?demo=1`), and independent verification operate completely offline with zero network connectivity or API cost. The default stack transcribes and interprets speech locally after the initial model downloads. Hosted and basic alternatives may use external services or browser speech recognition.

---

## 4. Architecture & How to Use Vachan

### Core Modules (`src/engines/`)
- **`finance/`**: Exact 50-digit `decimal.js` arithmetic in integer paise, overflow guard (`E_OVERFLOW`), comparison figures (`Comparison, not agreed`).
- **`language/`**: Deterministic English, Devanagari Hindi, and Romanized Hindi/Hinglish parser (no LLM, no network).
- **`conversation/`**: 16-state pure reducer, revision-guarded confirmation resets, isolated ECDSA P-256 sealing, and `inputMode` provenance (tracked across financial terms and confirmations).
- **`trust/`**: Strict canonical JSON, SHA-256, ECDSA P-256 (`{ lowS: true }`), and 9-step zero-throw `verifyPackage()`.
- **`draft/` & `voice/` & `demo/`**: Zod-validated `localStorage` draft recovery (`resumeTarget`), Web Speech controller with typed fallback, and `?demo=1` simulated walkthrough.

### Example Agreement & Verification Walkthrough
1. **Try the Demo:** Open `http://localhost:3000/?demo=1` (or click **2. Experience Vachan**) to run a customizable walkthrough (default: `₹17,850` at `1.75%` monthly simple interest for `7 months` → `₹20,036.63` total) driven by the real parser, finance, and signing engines.
2. **Download & Verify:** On the sealed screen, click **Download signed record** (`vachan-<id>.json`), then open **3. Verify an agreement** in a fresh tab/session and import the file to verify `Integrity verified.`
3. **Test Tampering:** On the sealed or verify screen, click **Try tampering**, change any amount (e.g. `25000`), and click **Verify again** to observe `Tampering detected: E_HASH_MISMATCH`.

---

## 5. Security Architecture

Vachan enforces defense-in-depth through architectural constraints:

1. **Controlled network access:** Browser requests are same-origin. The optional gateway calls the operator-configured model endpoint after participant consent; basic mode makes no model calls. Browser speech services may connect online.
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

- **Antigravity (Google DeepMind):** Initial lead developer — implementation, integration, testing, and debugging.
- **ChatGPT (OpenAI):** Project coordinator, product architect, creative director, architecture reviewer, and developer of the fixed-repayment and voice-confirmation corrections.
- **Claude (Anthropic):** Independent technical, mathematical, and cryptographic reviewer; author of test vectors and verification fixtures.
- **Gemini (Google):** Multilingual Hindi evaluation, market research, and simulated judging.
- **Saketh (Founder):** Final decision-making authority, vision, and competition submission ownership.

---

## 8. License

Application source code is proprietary to the Vachan team for the *India Runs on Voice* competition.
Bundled fonts (`Noto Sans`, `Noto Sans Devanagari`) are licensed under the SIL Open Font License 1.1 (see [`LICENSE-FONTS`](./LICENSE-FONTS)).

---

## 9. Voice, Draft Recovery & Simulated Demo Mode

### Voice Capabilities & Browser Requirements
- **Speech Recognition (`SpeechRecognition` / `webkitSpeechRecognition`)** and **Speech Synthesis (`speechSynthesis`)** are integrated in [`src/engines/voice/`](./src/engines/voice/) (`capabilities.ts`, `voiceController.ts`).
- **Secure-context gating:** Voice input requires HTTPS or `localhost`/`127.0.0.1` (`isSecureContext`) plus `SpeechRecognition`/`webkitSpeechRecognition`. On HTTP LAN IPs, unsupported browsers (e.g., Firefox/Safari without recognition), or denied microphone permissions, Vachan displays a clear fallback notice and routes seamlessly to typed input.
- **Conversation-first voice flow:** After explicit consent, the app listens during the conversation and gathers provisional terms across utterances. Recognition and synthesis are mutually exclusive. Participants can pause listening, finish talking, stop speech, or mute Vachan's voice. Missing or conflicting details require clarification; the final terms are reviewed and each participant confirms separately.
- **Typed fallback:** The separate agreement workflow retains editable transcript review and manual controls when needed.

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
  - Synchronized `reviewSnapshot.revision` on `RETURN_TO_REVIEW_FROM_REJECTED` and added a top-level recovery [`ErrorBoundary`](./src/components/ErrorBoundary.tsx) that preserves downloaded files and never fabricates sealing status.
- **Visual Design & Dark Theme (SPEC 14 & 15):**
  - Removed development-stage badges from the public Home screen.
  - Added automatic `prefers-color-scheme: dark` theme in [`src/design-system/tokens.css`](./src/design-system/tokens.css) (`#121D17` canvas, `#1B2B23` surface, `#EDE9DD` ink, `#93D2B5` primary, decorative `#C38D54` accent).
  - Calm `350ms` transitions, breathing voice orb states, `>= 18px` base typography, `>= 44x44px` touch targets, and `prefers-reduced-motion` support.

### Fixed repayment (conversation-first revision)

The voice conversation accepts an explicitly stated total, for example “I gave you 2,000, you give me back 2,200”, or a stated extra amount, such as “extra 500”. These create a fixed-repayment record (`vachan.agreement/0.2`), rather than inventing a percentage. The original `0.1` records remain verifiable. In 0.2 the `fixedRepaymentPaise` field is authoritative; the legacy rate/method fields are zero/none placeholders and do not mean the loan has no extra cost. The finance engine independently computes the difference, and the signed record binds the fixed amount. This is a bounded phrase-based interpreter, not unrestricted semantic understanding. Physical microphone performance still requires device testing.

### Optional dedicated speech transcription

Set `VACHAN_STT_URL`, `VACHAN_STT_MODEL` and (if needed) `VACHAN_STT_KEY` to an OpenAI-compatible audio transcription service alongside the conversation model. In this mode the microphone records the entire discussion in memory, without cutting people off for pauses. Press Done talking to transcribe, then interpret the whole conversation. Short answers end after a natural pause or when Done speaking is tapped. Recordings are limited to four minutes per segment; longer discussions may be resumed. Audio leaves the device for the configured provider only after consent, and Vachan does not store it. The service may retain data according to its own policy. Without these settings, browser speech recognition is used; without a configured conversation model, only the limited basic interpreter is available. This is not a guarantee of transcription accuracy.

## Startup behaviour (important for first run)

`docker compose up --build -d --wait` starts the app in seconds. It does **not** wait for the model downloads. While the local speech and conversation models are still downloading or loading, the app shows the limited basic mode (the interpreter reports `warming`), and it switches to the full conversation AI by itself as soon as the models respond (no reload needed before consent). Watch progress with `docker compose logs -f model-init speech-init`. Speaker-separation (the experimental `diarizer` service) is optional: `docker compose --profile speakers up --build -d` and set `VACHAN_DIARIZER_URL=http://diarizer:3002/diarize` for the interpreter.

## No API key: local AI stack

On a sufficiently capable desktop, run `docker compose up --build -d --wait`. The default stack uses Ollama Qwen3-4B-Instruct-2507 (approximately 2.5 GB model download; Apache 2.0 upstream) and multilingual faster-whisper-small via Speaches. First startup downloads model weights and container images; allow several GB of disk space and RAM. CPU inference can be slow: the initial test of the local 4B model took about 42 seconds for a text extraction on the GitHub CPU runner, excluding recording. A fast hosted provider is recommended for interactive demonstrations if available. The model services are reachable only on the private Compose network. Stop with `docker compose down` (keeps downloaded model volumes). The alternate `compose.hosted.yml` stack does not download local model weights; it requires explicit provider configuration for AI mode. A configured hosted model may be much faster. Model quality depends on the selected models and recording conditions; confirm every term. This local integration is not a claim that local model accuracy or microphone accessibility has been established on every device.

**Spoken prompts:** When no matching device voice exists, Docker includes an offline eSpeak NG voice for Hindi and English. This robotic fallback runs on the Vachan server, not a paid TTS provider. The normal device voice is preferred when available. Browser playback and physical microphone access remain device-dependent.

### Exact short-term fixed repayment

Voice conversation agreements can record exact day-based repayment periods for fixed-total or zero-interest arrangements (for example, one week = seven days). Version 0.3 records bind `durationDays` to both confirmations and the signature; `durationMonths: 0` is a reserved compatibility sentinel, not an approximate month count. Existing 0.1 and 0.2 records remain verifiable. Interest calculated from a percentage still requires whole months; unsupported conditions must not be silently altered. The model-backed flow preserves prior provisional details when a clarification response omits them, and asks about conflicts rather than silently replacing them.

### Short confirmation journey

In model-backed mode the spoken readback asks the borrower to confirm directly. The lender then receives a separate complete readback and confirms. Neither silence nor the model can confirm; the borrower may optionally check their repayment understanding before agreeing. If the check is not performed, the record reports it as skipped, not as proof of understanding. The basic and manual flows retain their existing step-by-step controls.

An entirely recognized, simple fixed-total exchange can be handled immediately without a model round trip; other discussions use the semantic model. Foreign-currency words or symbols in transcripts require explicit confirmation that the amounts are Indian rupees. This is an INR-only product, not a currency converter.

If semantic interpretation is slow, a short-question recovery option appears after eight seconds. It explicitly checks whether the participants have a simple fixed repayment without additional conditions, then collects fresh answers without assuming anything from an incompletely interpreted transcript. The original conversation remains in memory until sealing or exit. Relative calendar deadlines such as 'by the end of the week' require explicit clarification of the number of days after receipt.

For a noisy but recognizable fixed-total offer and response, Vachan may propose the two amounts immediately, including numbers spoken in words. The amounts are not accepted until a person explicitly confirms the readback and that no other conditions apply. Calendar-relative deadlines remain unresolved. Yes/no controls are available alongside voice for recovery and receipt questions.

### Audio-level speaker separation and interruption

The default local stack includes a Sherpa-ONNX diarization sidecar (Pyannote segmentation and 3D-Speaker embeddings). It clusters anonymous voices per discussion recording; word timestamps from Whisper are aligned to the estimated intervals. Overlapping or uncertain words stay unlabelled. These are estimates, not identity verification or proof that different people confirmed. No persistent voiceprints are saved. If diarization fails, transcription continues without labels. During non-confirmation questions, echo-cancelled microphone capture can stop the synthesized prompt after sustained voice activity without discarding the current recording. Privacy consent and final readbacks are deliberately not interrupt-to-agree. Physical-device echo cancellation and speaker accuracy require real-world validation. Exact duration units are mandatory for direct answers.
