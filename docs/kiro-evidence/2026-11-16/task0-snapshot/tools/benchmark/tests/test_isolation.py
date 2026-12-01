"""Test: models/ package must not import forbidden label or circuit modules.

Requirement: 2.2, 2.3 (design.md § Input isolation)

Forbidden imports for every .py file under tools/benchmark/models/:
  benchmark.labels              (any sub-module)
  benchmark.labels.truth
  benchmark.labels.annotations
  benchmark.circuit.matcher
  benchmark.circuit.netlist

Both absolute and relative imports are detected.

The relative-import checker resolves relative dots against the containing
package so that e.g. ``from ..labels import truth`` inside models/base.py
is correctly identified as forbidden.

A negative-control test verifies that the detector itself is working by
feeding it a synthetic source file that contains a forbidden import and
asserting the detector raises AssertionError.
"""

from __future__ import annotations

import ast
import sys
import tempfile
import textwrap
from pathlib import Path

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------

# tools/benchmark/ lives two levels above this test file (tests/test_isolation.py)
BENCHMARK_PKG = Path(__file__).resolve().parents[1]   # tools/benchmark/
TOOLS_DIR     = BENCHMARK_PKG.parent                  # tools/
MODELS_DIR    = BENCHMARK_PKG / "models"

# Absolute module prefixes that are forbidden inside models/
FORBIDDEN_ABSOLUTE: tuple[str, ...] = (
    "benchmark.labels",
    "benchmark.circuit.matcher",
    "benchmark.circuit.netlist",
)

# Package depths used to resolve relative imports.
# models/ is "benchmark.models" so its depth from the package root is 1.
# A single dot (from . import x)  → resolve against "benchmark.models"
# Two dots   (from .. import x)   → resolve against "benchmark"
MODELS_PACKAGE = "benchmark.models"


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _resolve_relative(level: int, module_part: str | None, pkg: str) -> str:
    """Resolve a relative import to an absolute module string.

    Parameters
    ----------
    level:       number of leading dots (1 = same package, 2 = parent, …)
    module_part: the 'from .X import Y' X part, or None for 'from . import Y'
    pkg:         the absolute package name of the file containing the import
                 (e.g. "benchmark.models")
    """
    parts = pkg.split(".")
    # level 1 = current package; level 2 = parent; etc.
    base_parts = parts[: max(0, len(parts) - (level - 1))]
    base = ".".join(base_parts)
    if module_part:
        return f"{base}.{module_part}"
    return base


def _absolute_names_from_node(node: ast.Import | ast.ImportFrom,
                               containing_pkg: str) -> list[str]:
    """Return the list of absolute module names this import node references."""
    if isinstance(node, ast.Import):
        return [alias.name for alias in node.names]

    # ImportFrom
    if node.level == 0:
        # Absolute: ``from benchmark.labels import truth``
        base = node.module or ""
        # Also emit the full dotted name for each name imported
        return [base] + (
            [f"{base}.{alias.name}" for alias in node.names] if base else []
        )

    # Relative import
    resolved_base = _resolve_relative(node.level, node.module, containing_pkg)
    return [resolved_base] + [
        f"{resolved_base}.{alias.name}" for alias in node.names
    ]


def _containing_package(py_file: Path, root: Path) -> str:
    """Return the dotted package name of py_file relative to root's parent.

    root = tools/benchmark/  → root.parent = tools/
    py_file = tools/benchmark/models/base.py
    relative = benchmark/models/base.py
    package  = benchmark.models
    """
    rel = py_file.relative_to(root.parent)          # benchmark/models/base.py
    # Drop the .py extension and convert to dotted path
    parts = list(rel.with_suffix("").parts)         # ["benchmark","models","base"]
    # The *package* of the module is everything except the last part
    return ".".join(parts[:-1])                     # "benchmark.models"


def _collect_forbidden(py_file: Path, root: Path) -> list[str]:
    """Return list of forbidden module names imported by py_file."""
    source = py_file.read_text(encoding="utf-8")
    try:
        tree = ast.parse(source, filename=str(py_file))
    except SyntaxError as exc:
        raise SyntaxError(f"Could not parse {py_file}: {exc}") from exc

    pkg = _containing_package(py_file, root)
    found: list[str] = []

    for node in ast.walk(tree):
        if not isinstance(node, (ast.Import, ast.ImportFrom)):
            continue
        for abs_name in _absolute_names_from_node(node, pkg):
            for forbidden in FORBIDDEN_ABSOLUTE:
                # Match exact name or any sub-module
                if abs_name == forbidden or abs_name.startswith(forbidden + "."):
                    found.append(abs_name)
                    break

    return found


# ---------------------------------------------------------------------------
# Actual isolation tests
# ---------------------------------------------------------------------------

def _all_model_py_files() -> list[Path]:
    return sorted(MODELS_DIR.rglob("*.py"))


def test_models_has_py_files() -> None:
    """Sanity check: models/ must contain at least one .py file."""
    files = _all_model_py_files()
    assert files, f"No .py files found under {MODELS_DIR}"


def test_no_forbidden_imports_in_models() -> None:
    """Every .py file under models/ must be free of forbidden imports.

    Forbidden imports (absolute or relative):
      benchmark.labels          (any sub-module)
      benchmark.circuit.matcher
      benchmark.circuit.netlist

    Requirement: 2.2, 2.3
    """
    violations: dict[str, list[str]] = {}

    for py_file in _all_model_py_files():
        bad = _collect_forbidden(py_file, BENCHMARK_PKG)
        if bad:
            violations[str(py_file.relative_to(BENCHMARK_PKG))] = bad

    if violations:
        lines = ["Forbidden imports detected in models/:"]
        for filename, names in violations.items():
            for name in names:
                lines.append(f"  {filename}: imports '{name}'")
        raise AssertionError("\n".join(lines))


# ---------------------------------------------------------------------------
# Negative-control test: prove the detector catches a forbidden import
# ---------------------------------------------------------------------------

def test_detector_catches_absolute_forbidden_import() -> None:
    """Detector must flag 'from benchmark.labels import truth'."""
    source = textwrap.dedent("""\
        \"\"\"Synthetic module for negative-control test.\"\"\"
        from benchmark.labels import truth
    """)
    with tempfile.NamedTemporaryFile(
        suffix=".py", dir=MODELS_DIR, delete=False, mode="w", encoding="utf-8"
    ) as f:
        tmp_path = Path(f.name)
        f.write(source)
    try:
        found = _collect_forbidden(tmp_path, BENCHMARK_PKG)
        assert found, (
            "Detector failed: did not find forbidden import "
            "'benchmark.labels.truth' in synthetic source"
        )
    finally:
        tmp_path.unlink()


def test_detector_catches_relative_forbidden_import() -> None:
    """Detector must flag a relative import that resolves to benchmark.labels."""
    # From inside benchmark.models, '..labels' resolves to 'benchmark.labels'
    source = textwrap.dedent("""\
        \"\"\"Synthetic module for negative-control test.\"\"\"
        from ..labels import truth
    """)
    with tempfile.NamedTemporaryFile(
        suffix=".py", dir=MODELS_DIR, delete=False, mode="w", encoding="utf-8"
    ) as f:
        tmp_path = Path(f.name)
        f.write(source)
    try:
        found = _collect_forbidden(tmp_path, BENCHMARK_PKG)
        assert found, (
            "Detector failed: did not find forbidden import resolved from "
            "'from ..labels import truth' inside benchmark.models"
        )
    finally:
        tmp_path.unlink()


def test_detector_catches_circuit_matcher_import() -> None:
    """Detector must flag 'from benchmark.circuit import matcher'."""
    source = textwrap.dedent("""\
        \"\"\"Synthetic module for negative-control test.\"\"\"
        from benchmark.circuit import matcher
    """)
    with tempfile.NamedTemporaryFile(
        suffix=".py", dir=MODELS_DIR, delete=False, mode="w", encoding="utf-8"
    ) as f:
        tmp_path = Path(f.name)
        f.write(source)
    try:
        found = _collect_forbidden(tmp_path, BENCHMARK_PKG)
        assert found, (
            "Detector failed: did not find forbidden import "
            "'benchmark.circuit.matcher' in synthetic source"
        )
    finally:
        tmp_path.unlink()


def test_allowed_imports_not_flagged() -> None:
    """Detector must not flag imports that are explicitly allowed in models/."""
    source = textwrap.dedent("""\
        \"\"\"Synthetic module — only allowed imports.\"\"\"
        import os
        import json
        from pathlib import Path
        from benchmark.config.models import ProviderConfig
        from benchmark.circuit.model import Circuit
        from benchmark.circuit.parser import parse_recognition
    """)
    with tempfile.NamedTemporaryFile(
        suffix=".py", dir=MODELS_DIR, delete=False, mode="w", encoding="utf-8"
    ) as f:
        tmp_path = Path(f.name)
        f.write(source)
    try:
        found = _collect_forbidden(tmp_path, BENCHMARK_PKG)
        assert not found, (
            f"Detector incorrectly flagged allowed imports: {found}"
        )
    finally:
        tmp_path.unlink()
