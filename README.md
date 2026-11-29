# वचन · Vachan

> Every promise deserves a record.

Vachan helps two people record a spoken personal-loan agreement without filling a form. Both consent to the discussion, speak naturally, and let Vachan extract provisional terms, ask for missing details, read the agreement, and obtain separate confirmations. The resulting signed JSON can be independently verified.

## Run from GitHub

Install Git and Docker Desktop (or Docker Engine + Compose).

```bash
git clone https://github.com/Keth14/Vachan.git
cd Vachan
docker compose up --build -d
```

Open **http://localhost:3000** in Chrome (localhost or HTTPS is required for microphone access). No API key is required by default. The first launch downloads a local Qwen3 4B Instruct model (about 2.5 GB) and multilingual Whisper small model (several hundred MB), plus Docker images. It needs internet for these initial downloads and adequate RAM/CPU (recommend at least 8 GB available to Docker). The interface and demo become available separately from model readiness. CPU inference is slower than a hosted model; first use may take several minutes to prepare.

```bash
docker compose ps
docker compose logs -f model-init speech
docker compose down
```

Cached model files remain in named Docker volumes unless removed explicitly. Run `git pull --ff-only origin main` and rebuild for updates. Open `http://localhost:3000/?demo=1` for the clearly simulated offline example.

## The actual conversation

1. Select Hindi or English and **Start a conversation**. Both participants consent to speech processing.
2. Put the phone between you and talk normally. The initial recording does not stop on a natural pause. Pause or finish explicitly.
3. Vachan transcribes and interprets the whole discussion. It asks for unresolved terms and listens to replies. It never silently fills a missing interest rate, guesses who a voice belongs to, or treats silence as agreement.
4. It reads the proposed terms. Either person can correct them. The borrower takes the phone for a comprehension check and explicit confirmation, then hands it to the lender for their confirmation.
5. Save the signed record, and compare fingerprints. Import a record through Verify to check integrity.

Use **Mute voice** or **Stop speaking** independently of the microphone. A limited browser-speech or typed fallback remains available; it is not the same as model-backed conversation understanding.

## Local and configured AI providers

The default server uses Ollama with `qwen3:4b-instruct` and faster-whisper `small`, on CPU, with no mandatory key. To use a separately configured OpenAI-compatible text or transcription provider, copy `.env.example` to `.env` and set its provider URL, model and credentials. Never commit keys. The browser receives no provider keys. Remote-mode processing is disclosed before consent. The service's provider may retain inputs under its own terms. Do not expose a paid-key backend publicly without appropriate access control and cost limits.

The model receives only the discussion and clarification context, proposes structured terms with supporting transcript quotes, and cannot consent, sign or compute agreement totals. The browser validates the proposal; exact money calculation, schema validation, term binding, confirmation, ECDSA signing and independent verification remain deterministic.

Native device speech synthesis is preferred, with local eSpeak fallback when matching voices are missing.

## Financial scope and limitations

- Single-repayment personal loans after 1–120 whole months from full receipt, ₹100–₹1 crore principal. Fixed total or extra amount, no interest, or explicit simple/monthly compounding percentage arrangements. No instalments, partial disbursements, collateral, late fees or arbitrary dates. Unsupported material terms must not be silently changed into supported ones.
- Hindi, English and mixed-language input are intended; names, accents, noise and code-switching can still be transcribed or interpreted incorrectly. Model output is provisional, not a guarantee of correctness. Participants must hear and confirm the actual terms.
- Names are self-declared; the app does not distinguish or authenticate speakers. The signature verifies record integrity against an embedded key, not legal identity or a trusted clock. Compare copies. Vachan is not legal or financial advice.
- Audio and conversation text are processed in memory and not intentionally stored by Vachan. Browser-based fallback may use the browser vendor's speech service. The legacy draft path saves an unencrypted limited draft in browser local storage for up to 24 hours. No mandatory accounts or analytics.

## Validation and development

```bash
npm ci
npm run typecheck
npm run build
npm test
npm run test:coverage
```

GitHub Actions runs the test suite and a separate Docker/model/browser acceptance workflow on synthetic fictional conversations. Physical-device acoustic validation and testing with the intended users remain necessary before claiming real-world accessibility. The simulated demo is not evidence of live speech recognition.

- Source: `src/engines/conversation`, `src/engines/voice`, `src/engines/finance`, `src/engines/trust`.
- Server: `server/semantic.mjs`, `asr/transcribe.py`.
- Record schema 0.1 remains verifiable; 0.2 adds an authoritative fixed repayment total. No invented percentage is used for a fixed repayment.
- [PRODUCT_REVISION.md](PRODUCT_REVISION.md) supersedes earlier conflicting interaction requirements. [SPEC.md](SPEC.md) and [REVIEW.md](REVIEW.md) preserve the engineering history; they are not evidence that later voice changes passed physical-device tests.
- [Earlier UI evidence](https://github.com/Keth14/Vachan/tree/53cb8daa7c49cb3fda39dfdaf834cdf318427c36/screenshots) is historical, not current live validation.

## Development disclosure

Original concept and final product decisions: founder. Initial implementation and engineering: Antigravity. Architecture, review and subsequent fixed-repayment, conversation-model and speech implementation: ChatGPT. Independent technical review: Claude. Research and multilingual evaluation: Gemini. Application source is proprietary to the Vachan team for the India Runs on Voice competition. Bundled Noto fonts use the SIL Open Font License 1.1; see LICENSE-FONTS. Local Qwen3 model is Apache 2.0; Whisper model and runtime dependencies retain their respective upstream licenses.
