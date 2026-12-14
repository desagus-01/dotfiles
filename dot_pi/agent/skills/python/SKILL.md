---
name: python
description: Use for Python development, packaging, environment selection and test failures.
---

Inspect pyproject.toml, lockfiles, Python version constraints, CI and test layout. Match the project runner (uv, Poetry, tox or the active environment); avoid global installs or lockfile churn.

For uv projects with an existing environment, prefer `uv run --no-sync` for targeted checks. Use the configured test runner and narrow to the failing node first. Run configured lint/type checks for touched modules. Check import paths against the actual package layout, especially with src/ directories.
