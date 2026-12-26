"""Turns speech into text on this machine, behind the same HTTP request as OpenAI's. One piece of sound at a time.

The API sends the two sides of a call apart, at a corrected level, in pieces of a few minutes.
"""

import io
import math
import os
import threading

import sherpa_onnx
import soundfile
from fastapi import FastAPI, File, Form, HTTPException, UploadFile

RATE = 16000
# Voice detection cuts the first consonants: keep a little sound around each sentence.
PAD = RATE // 5
# Below this probability, a word is marked as unsure.
UNSURE = math.log(0.5)
MODELS = "/models"

recognizer = sherpa_onnx.OfflineRecognizer.from_transducer(
    f"{MODELS}/encoder.int8.onnx",
    f"{MODELS}/decoder.int8.onnx",
    f"{MODELS}/joiner.int8.onnx",
    f"{MODELS}/tokens.txt",
    num_threads=int(os.environ.get("STT_THREADS") or 2),
    model_type="nemo_transducer",
)
vad_config = sherpa_onnx.VadModelConfig(sample_rate=RATE)
vad_config.silero_vad.model = f"{MODELS}/silero_vad.onnx"
vad_config.silero_vad.min_silence_duration = 0.6
vad_config.silero_vad.max_speech_duration = 25
busy = threading.Lock()
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


def words_of(samples, offset):
    stream = recognizer.create_stream()
    stream.accept_waveform(RATE, samples)
    recognizer.decode_stream(stream)
    result = stream.result
    words = []
    for i, (token, at) in enumerate(zip(result.tokens, result.timestamps)):
        start = offset + at
        end = start + (result.durations[i] if i < len(result.durations) else 0.08)
        sure = i >= len(result.ys_log_probs) or result.ys_log_probs[i] > UNSURE
        if token.startswith((" ", "▁")) or not words:
            words.append({"word": token.strip(" ▁"), "start": start, "end": end, "unsure": not sure})
        else:
            word = words[-1]
            word["word"] += token
            word["end"] = end
            word["unsure"] |= not sure
    return [{**w, "start": round(w["start"], 2), "end": round(w["end"], 2)} for w in words if w["word"]]


def segments_of(sound):
    vad = sherpa_onnx.VoiceActivityDetector(vad_config, buffer_size_in_seconds=60)
    size = vad_config.silero_vad.window_size

    def heard():
        while not vad.empty():
            start = max(0, vad.front.start - PAD)
            end = min(len(sound), vad.front.start + len(vad.front.samples) + PAD)
            vad.pop()
            words = words_of(sound[start:end], start / RATE)
            if words:
                text = " ".join(w["word"] for w in words)
                yield {"start": words[0]["start"], "end": words[-1]["end"], "text": text, "words": words}

    for i in range(0, len(sound) - size + 1, size):
        vad.accept_waveform(sound[i : i + size])
        yield from heard()
    vad.flush()
    yield from heard()


@app.get("/health")
def health():
    return {"ok": True}


# Not `async`: the work runs in a thread, so the health check always answers.
@app.post("/v1/audio/transcriptions")
def transcribe(file: UploadFile = File(), response_format: str = Form("json")):
    try:
        sound, rate = soundfile.read(io.BytesIO(file.file.read()), dtype="float32", always_2d=True)
    except soundfile.LibsndfileError as error:
        raise HTTPException(400, "This is not audio we can read") from error
    if rate != RATE:
        raise HTTPException(400, f"Send {RATE} Hz audio")
    with busy:
        segments = [{"id": i, **s} for i, s in enumerate(segments_of(sound.mean(axis=1)))]
    text = " ".join(s["text"] for s in segments)
    if response_format != "verbose_json":
        return {"text": text}
    return {"task": "transcribe", "duration": len(sound) / RATE, "text": text, "segments": segments}
