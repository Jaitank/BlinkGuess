FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_SYSTEM_PYTHON=1 \
    PORT=8080

WORKDIR /app

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

COPY pyproject.toml ./
COPY backend/requirements.txt ./backend/requirements.txt
RUN uv pip install --no-cache -r backend/requirements.txt

COPY backend/ ./backend/
COPY frontend/ ./frontend/

# Ensure database directory exists and is writable
RUN mkdir -p /app/backend/data

EXPOSE 8080

CMD ["sh", "-c", "gunicorn --chdir backend app:app --bind 0.0.0.0:${PORT} --workers 2 --threads 4 --timeout 60"]
