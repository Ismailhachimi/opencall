# syntax=docker/dockerfile:1
# Writes down recorded calls and voicemails, on this machine. Credits: /NOTICE.md
FROM python:3.13-slim
COPY requirements.txt /app/
RUN pip install --no-cache-dir --no-deps -r /app/requirements.txt && mkdir /models

# Parakeet Ultra, 650 MB. One layer per file: an interrupted download does not start again from nothing.
ARG MODEL=https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-ultra-int8/resolve/4b0343cafa24552cee726dedd0c36d7aaf97d87d
ADD --chmod=444 --checksum=sha256:11c856ea0e80397aeff33bdb14ff80e7adf67d331da1797626a9c57b16aa1250 ${MODEL}/encoder.int8.onnx /models/
ADD --chmod=444 --checksum=sha256:1fab98fe6c12aded87d2da66272cc9e148d0a0044ce3850a12fe56302ec4a922 ${MODEL}/decoder.int8.onnx /models/
ADD --chmod=444 --checksum=sha256:8a71aaccfdba3d451775507a889afd2257d2e754463fd81095a8c8f290f924c2 ${MODEL}/joiner.int8.onnx /models/
ADD --chmod=444 --checksum=sha256:d58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d ${MODEL}/tokens.txt /models/
# Voice detection.
ADD --chmod=444 --checksum=sha256:9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6 https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx /models/

COPY server.py /app/
WORKDIR /app
USER nobody
EXPOSE 8000
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000", "--no-access-log"]
