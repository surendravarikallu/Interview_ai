import os
import sys
from pathlib import Path
import pytest

PYTHON_AI_ROOT = Path(__file__).resolve().parent.parent
if str(PYTHON_AI_ROOT) not in sys.path:
    sys.path.insert(0, str(PYTHON_AI_ROOT))

# Ensure test API key is present when importing FastAPI service
os.environ.setdefault("AI_SERVICE_API_KEY", "sk-skillnox-pytest-key-2026")
os.environ.setdefault("SKILLNOX_MOCK_MIN_MS", "5")
os.environ.setdefault("SKILLNOX_MOCK_MAX_MS", "15")


@pytest.fixture
def api_key() -> str:
    return os.environ["AI_SERVICE_API_KEY"]
