FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=7860

WORKDIR /app

# Install Python dependencies first for layer caching
COPY backend/requirements.txt /app/backend/requirements.txt
RUN pip install --no-cache-dir -r /app/backend/requirements.txt

# Copy SQL schemas, analytics queries, and FastAPI app preserving REPO_ROOT layout
COPY db /app/db
COPY analytics /app/analytics
COPY backend/app /app/backend/app

# Writable data directory for non-root runtimes (Hugging Face Spaces UID 1000 & Render)
RUN mkdir -p /app/backend/data/duckdb_sessions && chmod -R 777 /app/backend/data

WORKDIR /app/backend
EXPOSE 7860 8000

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-7860}"]
