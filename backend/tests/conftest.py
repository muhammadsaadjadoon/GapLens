"""Tests use their own empty storage folder, never the real one."""
import os
import tempfile

os.environ["GAPLENS_STORAGE"] = tempfile.mkdtemp(prefix="gaplens-test-")
