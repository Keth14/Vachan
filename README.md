# वचन · Vachan

> **Every promise deserves a record.**

Vachan (वचन) is a voice-first app for the *India Runs on Voice* hackathon (Scaler x Wispr). Two people talk about a personal loan out loud. Vachan listens, builds the agreement, points out missing or unclear terms, reads it back, collects separate confirmations from both people, and produces a signed record anyone can verify later. No reading or typing is required (a typed fallback exists).

## The idea

Most informal money in India is agreed by word of mouth: a farmer lends seed money to a neighbour, a shopkeeper gives goods on credit. Nothing is written down, and months later the two people remember different amounts, dates and conditions. Writing it down is not an option when one or both cannot read, and an app with forms is useless to them.

**Vachan's idea: nobody fills anything in. Two people just talk, the way they already do, in their own language, on a basic phone.**

1. Vachan **listens to the conversation between the two people**, not to commands.
2. It **works out the agreement itself**: who lends, who borrows, how much, what comes back, by when.
3. It **notices what was not said**: no repayment date, unclear interest, money not yet received, two different versions of the same amount. Then it asks aloud, in plain words, until both people have heard and agreed to the same thing.
4. It **reads the final agreement back** and each person confirms by voice, separately.
5. Both keep a **tamper-evident signed record** that either of them, or anyone they trust, can check later without Vachan.

## What exists today vs. the full vision

| | Built in this repo | Not yet built |
|---|---|---|
| Listen to a two-person conversation and extract terms | Yes: continuous listening, whole-conversation interpretation (local model), rule-based fallback | Reliable natural Hindi/Hinglish and regional languages; works on very low-end phones |
| Detect missing or conflicting details and ask aloud | Yes: principal, repayment, period, receipt of money, conflicts | Wider term coverage (instalments, collateral, in-kind loans, witnesses) |
| Spoken read-back and separate voice confirmation | Yes | Confirmation tied to who actually spoke (speaker separation is experimental) |
| Signed, independently verifiable record | Yes: SHA-256 + ECDSA P-256, offline verifier | Sharing the record by WhatsApp/SMS, key custody for non-technical users |
| Works for people who cannot read | Voice-first flow; typed fallback; one text correction for names | Fully voice-only operation end to end, tested with real farmers |

This repository is a **working prototype of the core loop**, not the finished product. It has not been tested with real farmers or on basic phones, and microphone accuracy varies.

## 1. Quick start (Docker, no API keys)

Install Git and Docker Desktop (or Docker Engine with Compose), then:

```bash
git clone https://github.com/Keth14/Vachan.git
cd Vachan
docker compose up --build -d
```

Open **http://localhost:3000** in Chrome and allow the microphone.

**First run:** the app starts in seconds and does **not** wait for model downloads (about 2.5 GB language model plus speech model). Until they are ready the app shows limited *basic mode* (browser speech recognition and a rule-based parser). It switches to the full local conversation AI by itself when the models respond. Watch progress with `docker compose logs -f model-init speech-init`. Allow several GB of disk and RAM. CPU inference is slow (tens of seconds per interpretation).

Stop with `docker compose down` (keeps downloaded models). Use `docker compose down -v` to also delete them.

**Try it:** choose **Start a conversation** (voice flow), or open `http://localhost:3000/?demo=1` for a simulated walkthrough that needs no microphone.

### Modes

| Mode | What runs | When |
|---|---|---|
| Local AI (default stack) | Ollama Qwen3-4B-Instruct-2507 + faster-whisper-small (Speaches), eSpeak NG fallback voice | After first-run downloads finish |
| Basic | Browser SpeechRecognition + rule-based parser | While warming, or when no model is configured |
| Hosted | Any OpenAI-compatible chat/transcription endpoint | `docker compose -f compose.hosted.yml up --build -d --wait` after copying `.env.example` to `.env` and setting `VACHAN_AI_URL`, `VACHAN_AI_MODEL` (and `VACHAN_AI_KEY` if needed); optional `VACHAN_STT_URL`, `VACHAN_STT_MODEL`, `VACHAN_STT_KEY` |

The model proposes only terms it finds evidence for. Arithmetic, mandatory review, separate confirmations, signing and verification are deterministic. Model output is provisional and must be confirmed by both people. The API key stays in the server gateway, never in browser assets.

Optional speaker separation (experimental): `docker compose --profile speakers up --build -d` and set `VACHAN_DIARIZER_URL=http://diarizer:3002/diarize` for the interpreter. Labels are estimates, not identity verification.

## 2. How it works

1. Both people consent (spoken disclosure), then talk naturally. Press **Done talking** when finished.
2. Vachan extracts principal, repayment (fixed total, extra amount, or percentage interest), period, method and receipt of money. It asks about anything missing or conflicting.
3. It reads the proposed agreement back. The borrower, then the lender, confirm separately. Neither silence nor the model can confirm. Mis-heard names can be corrected by typing before confirmation.
4. The agreement is sealed (SHA-256 hash, ECDSA P-256 signature) and can be downloaded as `vachan-<id>.json`.
5. Open **Verify an agreement** in a fresh session and import the file to check integrity. Changing any amount produces `Tampering detected: E_HASH_MISMATCH`.

Demo (`?demo=1`) runs the real parser, finance and signing engines on scripted input; its records carry `mode: 'demo'` and display **Simulated / Demo record**. Demo mode never touches `localStorage`.

Record versions: `vachan.agreement/0.1` (percentage interest, whole months), `/0.2` (fixed repayment amount), `/0.3` (exact day-based periods, zero-interest). Older records stay verifiable.

## 3. Privacy: read before using real data

- **Browser speech recognition (basic mode) sends audio to the browser vendor's speech service** (Google for Chrome). In the default local AI mode, audio and transcripts stay on your machine.
- In hosted mode, transcripts (and audio, if a transcription provider is configured) go to the configured provider after consent; its retention policy applies. Vachan's gateway stores neither.
- In-progress drafts (names, terms) are saved **unencrypted in browser `localStorage`** for 24 hours (`vachan.draft.v1`). Resuming requires fresh consent.
- Private signing keys exist only in session memory and are never stored or exported.
- No analytics, trackers or third-party SDKs.

## 4. Local development

Node.js 18+ and npm 9+.

```bash
npm ci
npm run dev          # dev server
npm run typecheck
npm test             # Vitest, non-interactive
npm run test:server  # gateway tests
npm run build
npm run preview      # production build on port 3000
```

## 5. Architecture

Plain React 18 + TypeScript + Vite. No database, no CDN.

### Core Modules (`src/engines/`)
- **`finance/`**: Exact 50-digit `decimal.js` arithmetic in integer paise, overflow guard (`E_OVERFLOW`), comparison figures (`Comparison, not agreed`).
- **`language/`**: Deterministic English, Devanagari Hindi, and Romanized Hindi/Hinglish parser (no LLM, no network).
- **`conversation/`**: 16-state pure reducer, revision-guarded confirmation resets, isolated ECDSA P-256 sealing, and `inputMode` provenance (tracked across financial terms and confirmations).
- **`trust/`**: Strict canonical JSON, SHA-256, ECDSA P-256 (`{ lowS: true }`), and 9-step zero-throw `verifyPackage()`.
- **`draft/` & `voice/` & `demo/`**: Zod-validated `localStorage` draft recovery (`resumeTarget`), Web Speech controller with typed fallback, and `?demo=1` simulated walkthrough.

Voice: `src/engines/voice/`; voice flow UI: `src/components/voice/`; conversation understanding: `src/engines/conversation/`; gateway: `server/interpreter.mjs` (`/api/status`, `/api/interpret`, `/api/transcribe`, `/api/speak`).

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

## 6. Security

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

## 7. Known limitations

- **Self-Declared Identity:** Participant names are entered or spoken as self-declarations. Vachan does not perform KYC or verify government identities.
- **Key-Bound Integrity:** A verified signature proves the package has not been altered since being signed by the embedded key. Parties should compare the agreement fingerprint (`XXXX · XXXX · XXXX`) with each other.
- **Device Timestamps:** Timestamps reflect device-reported clocks and do not represent trusted cryptographic time-stamping authority (TSA).
- **Voice Recognition Dependency:** Browser-based speech recognition requires Chromium browsers and active speech service support. Accents and noisy environments may require using the built-in typed fallback.
- **Draft Storage:** Saved drafts in `localStorage` are stored unencrypted in the user's browser.
- **Legal Standing:** Vachan records spoken intentions. It is not a licensed financial institution, escrow agent, or legal counsel.
- **Loan Scope:** Single-repayment personal loans only (percentage interest in whole months, or a fixed total, or an exact day count). Instalments, collateral and late fees are out of scope.
- **Accuracy:** Real microphone accuracy, especially for natural Hindi/Hinglish, names and numbers, varies by device and room and has not been established across devices. The CPU local model is slow. Speak one fact per sentence and confirm every term on the read-back.
- **Basic mode** is a limited phrase-based interpreter, not unrestricted understanding.
- **Speaker labels** (optional diarizer) are estimates.

## 8. AI-assisted development disclosure

- **Antigravity (Google DeepMind):** initial lead developer.
- **ChatGPT (OpenAI):** coordinator, product architecture, reviewer, fixed-repayment and confirmation changes.
- **Claude (Anthropic):** independent technical, mathematical and cryptographic review; later startup, name-correction and repository fixes.
- **Gemini (Google):** multilingual Hindi evaluation and research.
- **Saketh (Founder):** vision, decisions and submission ownership.

## 9. Further documents

- [`docs/PRODUCT_REVISION.md`](./docs/PRODUCT_REVISION.md): the voice-first product revision.
- [`docs/SPEC.md`](./docs/SPEC.md): original specification (historical baseline).
- [`docs/REVIEW.md`](./docs/REVIEW.md): review and acceptance log.

## 10. License

Application source code is proprietary to the Vachan team for the *India Runs on Voice* competition. Bundled fonts (Noto Sans, Noto Sans Devanagari) are under the SIL Open Font License 1.1 (see [`LICENSE-FONTS`](./LICENSE-FONTS)).
