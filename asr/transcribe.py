"""Private, memory-only multilingual transcription. Never logs speech content."""
import io
import json
import os
import threading
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

model = None
ready = threading.Event()
busy = threading.Lock()
MAX_BYTES = 8 * 1024 * 1024
MAX_SECONDS = 180

def initialize():
    global model
    try:
        from faster_whisper import WhisperModel
        model = WhisperModel(os.getenv("VACHAN_WHISPER_MODEL", "small"), device="cpu",
                             compute_type="int8", cpu_threads=max(1, min(4, os.cpu_count() or 2)))
        ready.set()
        print("Speech model ready", flush=True)
    except Exception as exc:
        # Diagnostic only: no audio or participant data exists during model startup.
        import re
        detail = re.sub(r"https?://\S+", "[URL]", str(exc))[:300]
        print("Speech model initialization failed: " + type(exc).__name__ + ": " + detail, flush=True)

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def respond(self, status, data):
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        try:
            self.wfile.write(raw)
        except (BrokenPipeError, ConnectionResetError):
            pass
    def do_GET(self):
        if self.path == "/ready":
            self.respond(200, {"ready": ready.is_set()})
        else:
            self.respond(404, {"error": "not_found"})
    def speak(self):
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 8192:
                return self.respond(413, {"error": "text_size"})
            data = json.loads(self.rfile.read(size))
            text, language = data.get("text"), data.get("language")
            if not isinstance(text, str) or not 0 < len(text) <= 1800 or language not in ("hi-IN", "en-IN"):
                return self.respond(400, {"error": "invalid_text"})
            voice = "hi" if language == "hi-IN" else "en-in"
            speed = "125" if data.get("speed") == "slow" else "155"
            result = subprocess.run(["espeak-ng", "-v", voice, "-s", speed, "--stdout", "--stdin"],
                input=text.encode("utf-8"), stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                timeout=12, check=True)
            self.send_response(200)
            self.send_header("Content-Type", "audio/wav")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(result.stdout)))
            self.end_headers()
            self.wfile.write(result.stdout)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            self.respond(502, {"error": "speech_unavailable"})
    def do_POST(self):
        if self.path == "/speak":
            return self.speak()
        if self.path != "/transcribe":
            return self.respond(404, {"error": "not_found"})
        if not ready.is_set():
            return self.respond(503, {"error": "preparing"})
        try:
            n = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self.respond(400, {"error": "invalid_audio"})
        if n <= 0 or n > MAX_BYTES:
            return self.respond(413, {"error": "audio_size"})
        if not busy.acquire(blocking=False):
            return self.respond(429, {"error": "busy"})
        try:
            from faster_whisper.audio import decode_audio
            audio = decode_audio(io.BytesIO(self.rfile.read(n)), sampling_rate=16000)
            if len(audio) > MAX_SECONDS * 16000:
                return self.respond(413, {"error": "audio_duration"})
            if len(audio) < 3200:
                return self.respond(200, {"text": ""})
            # Detect spoken language rather than forcing the selected UI language.
            segments, _ = model.transcribe(audio, task="transcribe", language=None,
                beam_size=3, temperature=0, vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 500},
                condition_on_previous_text=False)
            text = " ".join(segment.text.strip() for segment in segments).strip()
            self.respond(200, {"text": text[:16000]})
        except Exception:
            self.respond(422, {"error": "could_not_transcribe"})
        finally:
            busy.release()

if __name__ == "__main__":
    if os.getenv("VACHAN_STT_PROVIDER", "local") == "local":
        threading.Thread(target=initialize, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", 3002), Handler).serve_forever()
