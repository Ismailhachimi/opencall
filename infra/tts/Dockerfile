# Reads typed greetings aloud, on this machine. Piper (GPL-3.0) runs as its own HTTP service.
FROM python:3.15-slim
RUN pip install --no-cache-dir "piper-tts[http]==1.3.0"
WORKDIR /voices
# French: siwis (CC-BY 4.0). English: ljspeech (public domain).
RUN python -m piper.download_voices fr_FR-siwis-medium en_US-ljspeech-medium
USER nobody
EXPOSE 5000
CMD ["python", "-m", "piper.http_server", "--host", "0.0.0.0", "--port", "5000", "--data-dir", "/voices", "-m", "fr_FR-siwis-medium"]
