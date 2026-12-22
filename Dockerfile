# Bake dependencies and build the assets, then serve.
FROM python:3.13-slim AS build

RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates \
    && curl -LsSf https://astral.sh/uv/install.sh | sh \
    && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && rm -rf /var/lib/apt/lists/*
ENV PATH="/root/.local/bin:${PATH}"

WORKDIR /app
COPY pyproject.toml README.md ./
COPY app ./app
COPY editor ./editor
COPY static ./static
COPY scripts ./scripts

RUN uv sync --no-dev && ./scripts/setup.sh

ENV FOLIO_HOST=0.0.0.0 FOLIO_PORT=8765 FOLIO_VAULT=/data/vault FOLIO_DATA=/data/index
VOLUME ["/data"]
EXPOSE 8765
CMD ["uv", "run", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8765"]
