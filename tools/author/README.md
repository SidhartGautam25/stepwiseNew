# handrail-author

Standalone CLI for scaffolding, linting, syncing, cascading, snapshotting, and publishing Handrail multi-repo workshops outside the application monorepo.

## Quick Start

```bash
# Authenticate against your Handrail API Gateway
handrail-author login --api-url https://api.yourdomain.in --org your-org

# Scaffold a workshop with 1 Git repo per language + canonical _curriculum/
handrail-author new-workshop build-your-own-dns --languages go,python
cd build-your-own-dns

# Add a chapter, sync shared content, lint, and publish
handrail-author new-chapter parse-header
handrail-author sync-content --commit
handrail-author lint
handrail-author github init --push --webhook
handrail-author remote register
handrail-author remote sync
handrail-author remote publish 1.0.0
```

See `docs/author-cli.md` and `docs/authoring.md` in the platform repository for full documentation, publishing instructions, and update steps.
