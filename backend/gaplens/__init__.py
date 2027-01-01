"""GapLens: find out why values are missing, and fill them well."""
import os

# Leave one core free and let waiting threads sleep, so training never stalls a busy laptop.
# This has to run before scikit-learn is imported.
os.environ.setdefault("OMP_NUM_THREADS", str(max(1, (os.cpu_count() or 2) - 1)))
os.environ.setdefault("OMP_WAIT_POLICY", "PASSIVE")

__version__ = "1.0.0"
