FROM python:3.13-slim
RUN pip install --no-cache-dir 'kokoro-onnx==0.6.1' soundfile
WORKDIR /app
COPY scripts/kokoro_server.py /app/kokoro_server.py
ENV EUNLOR_KOKORO_ONNX=/models/kokoro-v1.0.int8.onnx \
    EUNLOR_KOKORO_VOICES=/models/voices-v1.0.bin \
    KOKORO_HOST=0.0.0.0 \
    KOKORO_PORT=8880
EXPOSE 8880
CMD ["python", "/app/kokoro_server.py"]
