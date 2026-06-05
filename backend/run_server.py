"""PyInstaller/Windows release entrypoint for V-Staff backend."""
from __future__ import annotations

import os

import uvicorn

from main import app


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "8600"))
    uvicorn.run(app, host="0.0.0.0", port=port, reload=False)
