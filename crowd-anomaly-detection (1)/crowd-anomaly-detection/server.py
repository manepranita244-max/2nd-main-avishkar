"""Root-level server entry point for the SENTRY dashboard backend.

This script ensures the FastAPI app starts consistently when the project is
launched from the repository root. It exposes the same application as
backend.server:app and uses uvicorn to run it.
"""

import os
import sys
from pathlib import Path

if __package__ in (None, ""):
    root_dir = Path(__file__).resolve().parent
    if str(root_dir) not in sys.path:
        sys.path.insert(0, str(root_dir))

import uvicorn


if __name__ == "__main__":
    host = os.getenv("HOST", "127.0.0.1")
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run("backend.server:app", host=host, port=port, reload=False)
