#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if [ ! -f .env ]; then
  cp .env.example .env
  echo "已生成 .env，请先修改 MANAGER_API_KEY、HERMES_PUBLIC_HOST、HERMES_IMAGE 等配置后再启动。"
  exit 1
fi

python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

set -a
source .env
set +a

uvicorn main:app --host "${MANAGER_HOST:-0.0.0.0}" --port "${MANAGER_PORT:-8643}"
