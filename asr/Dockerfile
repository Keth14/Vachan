FROM python:3.11-slim-bookworm
RUN apt-get update && apt-get install -y --no-install-recommends espeak-ng libgomp1 libstdc++6 ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && python -c "from faster_whisper import WhisperModel; from faster_whisper.audio import decode_audio; print('Speech runtime imports OK')"
COPY transcribe.py .
ENV HF_HOME=/models PYTHONUNBUFFERED=1 HF_HUB_DISABLE_TELEMETRY=1 HF_HUB_DISABLE_XET=1
EXPOSE 3002
CMD ["python","/app/transcribe.py"]
