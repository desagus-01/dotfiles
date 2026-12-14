---
name: r-development
description: Use for R scripts, package development, renv environments and testthat diagnostics.
---

Check DESCRIPTION, NAMESPACE, renv.lock, project startup files and CI before choosing commands. Distinguish packages from analysis projects. Respect the active library; do not restore or snapshot renv without approval.

Reproduce in a fresh R process using the project environment. For packages use existing testthat filters or project checks. Check missing values, factor levels and data types when relevant. Preserve generated documentation conventions. Report R and package versions for environment-sensitive issues.
