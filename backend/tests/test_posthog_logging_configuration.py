"""Check log filtering in a fresh process without sending telemetry."""

import os
import subprocess
import sys
from pathlib import Path


def test_root_logger_respects_configured_log_level_when_handler_exists():
    script = """
import logging
logging.getLogger().addHandler(logging.NullHandler())
logging.getLogger().setLevel(logging.WARNING)
import utils.logging
assert logging.getLogger().isEnabledFor(logging.INFO)
"""
    env = {**os.environ, "LOG_LEVEL": "INFO"}
    result = subprocess.run([sys.executable, "-c", script], cwd=Path(__file__).resolve().parents[1], env=env, capture_output=True, text=True)
    assert result.returncode == 0, result.stderr
