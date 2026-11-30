FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg curl bzip2 libgomp1 && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir numpy==1.26.4 sherpa-onnx==1.12.40
WORKDIR /opt/models
RUN curl --fail --location --retry 3 https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2 | tar -xj && test -s sherpa-onnx-pyannote-segmentation-3-0/model.onnx
RUN curl --fail --location --retry 3 https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx -o embedding.onnx && test -s embedding.onnx
WORKDIR /app
COPY service.py .
RUN useradd -r -u 10001 diarizer
USER diarizer
EXPOSE 3002
CMD ["python","-u","service.py"]
