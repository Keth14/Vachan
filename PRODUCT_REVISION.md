# Vachan v0.1 — Founder-Authorized Product Revision (Voice-First)

This document records the founder-authorized interaction-model revision overriding the manual portal UX assumptions in `SPEC.md` (while preserving `SPEC.md` untouched as the frozen historical baseline and retaining all finance, language, cryptographic, and safety foundations).

## Core Product Correction
1. **Voice-First Entry:** The Home screen presents an unmistakable, large central microphone button (**Start a conversation** / **बातचीत शुरू करें**) as the primary action, alongside an accessible `हिन्दी / English` toggle.
2. **Spoken Privacy Disclosure & Explicit Fallback:** Tapping **Start a conversation** speaks the brief privacy disclosure and collects explicit dual consent (`Borrower agrees` / `Lender agrees`). If microphone recognition is unavailable or denied, Vachan explains the actual reason and offers **Retry microphone** or **Switch to typed agreement** without silently routing into typed mode.
3. **Continuous Conversation Listening (`LISTEN`):** Uses continuous browser recognition (`SpeechRecognition.continuous = true`) with bounded restart only while an active consented session is running, an unmistakable listening indicator, Pause/Resume/Done talking/Cancel controls, and mutual exclusion with `speechSynthesis`. Temporary transcripts remain in memory only.
4. **Conversation-Understanding Layer (`src/engines/conversation/understanding.ts`):** Accumulates multi-utterance, multi-speaker segments in any order (participant names, roles, principal, interest, period, method, duration, disbursement) and retains contradictions for explicit clarification instead of guessing.
5. **Spoken Clarification, Summary, Comprehension & Confirmations:** Automatically speaks missing-term questions, plain-language summary, comprehension check, and separate confirmation prompts after explicit physical role handoffs (`I am <Borrower>` / `I am <Lender>`), resuming listening automatically so two participants who cannot read or type can complete an agreement by speaking.
6. **Simulated Demo:** Uses the same conversation-understanding layer and speaks clarification questions aloud when speech synthesis is available, clearly labelled as simulated (`mode: 'demo'`).


## Model-backed conversation revision

The primary path now records audio through MediaRecorder (whole initial discussion, explicit finish), uses local multilingual Whisper by default, and sends the complete transcript and clarification history to a local Qwen3 model. Both can instead use configured OpenAI-compatible services. Native TTS with local eSpeak fallback, independent mute/stop controls, exact validated financial computation, separate human confirmations and signed verification are retained. Model outputs are provisional and are checked against transcript evidence. Do not use regex-only fallback as evidence of semantic understanding. A cold startup may require model downloads; no mandatory API key. Physical-device and intended-user accessibility tests remain outstanding until actually performed.
