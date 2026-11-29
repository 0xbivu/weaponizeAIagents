# Contributing

Keep changes small and explain the user-visible result. Open an issue for substantial changes, then submit a pull request with the problem, implementation and relevant validation.

## Verify with Docker

```bash
docker build --target checks -t weaponizeaiagents:checks .
docker build -t weaponizeaiagents:test .
npm ci --prefix tests
(cd tests && npx playwright install --with-deps chromium)
AGENT_GUIDE_IMAGE=weaponizeaiagents:test npm test --prefix tests
```

The first command runs formatting, unit/integration tests and Clippy inside the Rust build container. The last command runs the browser suite against an isolated app container with synthetic target/model/MCP fixtures. Browser checks currently require Linux, Node and Docker; they use no real targets or provider credentials.

For host Rust development, `cargo fmt --check`, `cargo test --locked` and `cargo clippy --locked --all-targets -- -D warnings` are equivalent checks. Application startup remains Docker-based.

## Review expectations

- Keep the UI in plain English and maintain keyboard-accessible controls.
- Validate data at model, tool, HTTP and persistence boundaries.
- Keep a run's original scope and evidence when editing an engagement.
- Test security-sensitive behavior and meaningful error paths.
- Update documentation when behavior or configuration changes.
- Do not commit `.env` files, keys, reports, backups, client assets or generated test artifacts. Use synthetic fixtures.

MIT-licensed contributions remain under [LICENSE](LICENSE). Model weights, external tools and dependencies retain their own licenses.
