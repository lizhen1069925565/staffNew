# Lightweight LibreOffice HTTP converter for Quill
# Endpoints:
#   GET  /health              -> "ok"
#   POST /convert             -> multipart: file=<binary>, format=docx|html|pdf
#                                returns the converted file bytes
# Auth (optional):
#   Set env LIBREOFFICE_TOKEN to require `Authorization: Bearer <token>`.

FROM debian:bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive \
    HOME=/tmp \
    LANG=C.UTF-8

RUN apt-get update && apt-get install -y --no-install-recommends \
    libreoffice \
    libreoffice-writer \
    fonts-noto-cjk fonts-noto-color-emoji \
    nodejs npm \
    ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json server.js /app/
RUN npm install --omit=dev

EXPOSE 8080
CMD ["node", "server.js"]