FROM docker:cli AS dockercli

FROM python:3.12-slim

# Docker-CLI und Compose-Plugin (statische Binärdateien aus dem offiziellen Image)
COPY --from=dockercli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=dockercli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Terminal-Bibliothek fest ins Image, damit zur Laufzeit kein CDN nötig ist
ADD https://cdn.jsdelivr.net/npm/@xterm/xterm@5.5.0/lib/xterm.js static/vendor/xterm.js
ADD https://cdn.jsdelivr.net/npm/@xterm/xterm@5.5.0/css/xterm.css static/vendor/xterm.css
ADD https://cdn.jsdelivr.net/npm/@xterm/addon-fit@0.10.0/lib/addon-fit.js static/vendor/addon-fit.js

COPY app ./app
COPY static ./static

ENV PYTHONUNBUFFERED=1
EXPOSE 8000
HEALTHCHECK --interval=60s --timeout=5s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/me', timeout=4)"
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
