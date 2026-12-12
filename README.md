# LifeOS
**Your life. One space.**

LifeOS is a personal Android-first workspace for finances, documents and privacy-preserving reminders, with a responsive laptop companion. One shared Expo application, one authoritative PostgreSQL database, and a ₹0 infrastructure target.

## Current state — 2 December 2026

The owner reports Digital Vault migration 011 deployed and its read-only postcheck passed. DV-BUG-001 remains open while the owner reports Android diagnostic build 9 submission; an EAS status query is currently blocked by DNS and the build state is unverified. The audit and release evidence are in the [Vault security report](docs/architecture/VAULT_SECURITY_REPORT.md), [release runbook](docs/architecture/VAULT_RELEASE.md) and [progress log](PROGRESS.md). Hosted synthetic Storage and physical runtime validation remain open.

## Read in this order
1. [Project context and decision status](PROJECT_CONTEXT.md)
2. [Product requirements and priorities](PRD.md)
3. [Architecture and critical review](ARCHITECTURE.md)
4. [Database design](DATABASE_SCHEMA.md) and [API contracts](API_CONTRACTS.md)
5. [Design system](DESIGN_SYSTEM.md), [screen map](SCREEN_MAP.md) and [visual wireframes](docs/design/WIREFRAMES.html)
6. [Security](SECURITY.md), [technology choices](TECH_STACK.md) and [deployment/cost assessment](docs/architecture/DEPLOYMENT.md)
7. [Roadmap and milestone gates](ROADMAP.md)
8. [Phase 0 completion checklist and review gates](docs/requirements/PHASE_0_REVIEW.md)

## Supporting designs
- [Offline recording and synchronization](docs/architecture/OFFLINE_SYNC.md)
- [Smart Reminders & Insights architecture](docs/architecture/AUTOMATION.md)
- [Proposed Intelligent Statement Import](STATEMENT_IMPORT.md)
- [Private document storage](docs/architecture/VAULT.md)
- [Testing and restoration strategy](docs/requirements/TESTING.md)
- [Architecture decision records](docs/decisions/ADR.md)
- [Verified source register](docs/requirements/SOURCES.md)
- [Contribution rules](CONTRIBUTING.md) and [change log](CHANGELOG.md)

## Viewing the package
Open Markdown in a preview that supports Mermaid. Open `docs/design/WIREFRAMES.html` in a browser for the self-contained design boards; no server or dependency installation is needed. These are annotated design artifacts with synthetic data, not an application prototype.

## Implementation boundary
Implementation follows the approved V1 sequence in ROADMAP.md. Phase 4 is Smart Reminders & Insights; configurable automation is deferred to V2. Phase 3.5 Intelligent Statement Import is a proposal pending Sol's financial-integrity review. External service setup, real device tests and production deployments are reported only when verified. Classical ML is limited to user-confirmed hybrid expense classification; statistical forecasting is limited to transparent seven-day estimates. No SLMs, LLMs, Ollama, RAG, agentic AI or paid infrastructure.

