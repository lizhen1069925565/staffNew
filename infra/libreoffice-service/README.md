# Quill LibreOffice Converter

Tiny HTTP service that wraps headless LibreOffice and is called by the
`convert-doc` Lovable Cloud Edge Function to provide high-fidelity
`.doc` / `.docx` ↔ `.html` / `.pdf` conversion.

## Endpoints

- `GET /health` → `ok`
- `POST /convert` (multipart):
  - `file`: the input file (`.doc` / `.docx` / `.html` / `.pdf`)
  - `format`: target format — `docx`, `html`, or `pdf`
  - returns: converted file bytes with the correct `Content-Type`

If `LIBREOFFICE_TOKEN` is set in the container env, requests must include
`Authorization: Bearer <token>`.

## Run locally

```bash
docker build -t quill-libreoffice .
docker run --rm -p 8080:8080 -e LIBREOFFICE_TOKEN=dev quill-libreoffice
# in another terminal:
curl -F file=@sample.docx -F format=html -H "Authorization: Bearer dev" \
     http://localhost:8080/convert -o sample.html
```

## Deploy

Any container host works. Suggested: **Cloud Run**, **Render**, **Fly.io**.

### Google Cloud Run

```bash
gcloud run deploy quill-libreoffice \
  --source . \
  --region asia-east1 \
  --memory 1Gi --cpu 1 --timeout 120 \
  --allow-unauthenticated \
  --set-env-vars LIBREOFFICE_TOKEN=<your-token>
```

### Render / Fly.io

Use the included `Dockerfile`. Expose port `8080`. Set env `LIBREOFFICE_TOKEN`.

## Wire up to Quill

In Lovable Cloud → Project Secrets:

- `LIBREOFFICE_URL` = `https://your-deployed-host`  (no trailing slash)
- `LIBREOFFICE_TOKEN` = `<your-token>`  (leave blank if not using auth)

The `convert-doc` Edge Function will then proxy requests from the browser.