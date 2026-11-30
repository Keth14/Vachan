"""In-memory anonymous speaker clustering, private Compose network only."""
import json
import subprocess
from http.server import BaseHTTPRequestHandler, HTTPServer
import numpy as np
import sherpa_onnx

config = sherpa_onnx.OfflineSpeakerDiarizationConfig(
    segmentation=sherpa_onnx.OfflineSpeakerSegmentationModelConfig(
        pyannote=sherpa_onnx.OfflineSpeakerSegmentationPyannoteModelConfig(
            model="/opt/models/sherpa-onnx-pyannote-segmentation-3-0/model.onnx"
        ), num_threads=1,
    ),
    embedding=sherpa_onnx.SpeakerEmbeddingExtractorConfig(
        model="/opt/models/embedding.onnx", num_threads=1
    ),
    clustering=sherpa_onnx.FastClusteringConfig(num_clusters=-1, threshold=0.5),
    min_duration_on=0.3,
    min_duration_off=0.5,
)
if not config.validate():
    raise RuntimeError("Invalid diarization model configuration")
diarizer = sherpa_onnx.OfflineSpeakerDiarization(config)

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def send_json(self, status, obj):
        data = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self.send_json(200 if self.path == "/health" else 404, {"ready": True})

    def do_POST(self):
        if self.path != "/diarize":
            self.send_json(404, {"error": "not_found"})
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 8 * 1024 * 1024:
                self.send_json(413, {"error": "bad_size"})
                return
            audio = self.rfile.read(size)
            decoded = subprocess.run(
                ["ffmpeg", "-nostdin", "-v", "error", "-i", "pipe:0",
                 "-t", "240", "-ac", "1", "-ar", str(diarizer.sample_rate),
                 "-f", "f32le", "pipe:1"], input=audio,
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=25, check=True
            ).stdout
            samples = np.frombuffer(decoded, dtype=np.float32).copy()
            if len(samples) < diarizer.sample_rate // 2:
                self.send_json(200, {"segments": []})
                return
            result = diarizer.process(samples).sort_by_start_time()
            self.send_json(200, {"segments": [
                {"start": float(x.start), "end": float(x.end), "speaker": int(x.speaker)}
                for x in result
            ]})
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception:
            try:
                self.send_json(422, {"error": "diarization_unavailable"})
            except OSError:
                pass

HTTPServer(("0.0.0.0", 3002), Handler).serve_forever()
