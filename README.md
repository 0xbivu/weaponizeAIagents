# weaponizeAIagents

[![CI](https://github.com/0xbivu/weaponizeAIagents/actions/workflows/ci.yml/badge.svg)](https://github.com/0xbivu/weaponizeAIagents/actions/workflows/ci.yml)

**Agent Guide** is the application included in this repository.

A Rust workspace for authorized security assessments. Connect a hosted or local chat model, assign Planner and Reviewer agents, enable MCP tools, run scoped checks, and keep evidence and reports with the scope that produced them.

The interface and instructions are in English.

![Built-in WSTG testing guide](docs/images/testing-guide.png)

## Built-in testing guide

Version **0.4.0** combines a built-in testing guide, model conversations, approved MCP actions and evidence records.

Open an engagement and select **Testing guide** to browse **97 OWASP WSTG 4.2 scenarios across 12 categories**. Each scenario contains what to test, what to look for, prerequisites, evidence to collect and a versioned reference.

- Search by test ID or topic and filter by category.
- Choose **Guide agent through this test** to prepare a scoped request in Agent chat.
- Choose **Record result** to create an evidence note tied to its WSTG ID.
- Choose **Plan next tests with agent** to build a plan from current evidence and available tools.
- The same catalog is included automatically in Planner, Reviewer, MCP-action and chat model requests. **Download agent guide** exports the instructions and catalog for other model clients.

The workspace also includes:

- Hosted or local models with independent Planner and Reviewer roles.
- Editable scopes, selected/all/no subdomains, exclusions and no-expiry engagements.
- MCP discovery, approved automatic actions, saved conversations, reports and retests.
- English agent instructions covering OWASP WSTG, ASVS, API Security, PTES and NIST guidance.

## Start with Docker

Install Docker Engine/Desktop with Compose. Clone the repository using your GitHub SSH access:

```bash
git clone git@github.com:0xbivu/weaponizeAIagents.git
cd weaponizeAIagents
```

Then start the application:

```bash
docker compose up --build -d
```

Open **http://localhost:8765**. No host Rust installation, model-provider CLI or frontend build is required. Rust compiles inside the build container. Node is included to run stdio MCP servers.

```bash
docker compose ps                   # service health
docker compose logs --tail=50       # startup diagnostics
docker compose down                # stop; keep saved evidence
```

Compose publishes the app on loopback only. The service runs without root, with a read-only root filesystem, writable temporary storage, dropped Linux capabilities and no privilege escalation. Engagements live in the named `evidence` volume. **Do not use `docker compose down -v` unless you intend to delete the evidence and any local model volume.**

## Connect a model

1. Open **Agents & Models → Connect model**.
2. Choose the server, supply credentials if needed, and choose **Load models** or enter an exact served model ID.
3. Save, then choose **Test connection**. Saving a connection alone does not verify inference.
4. In a new or existing engagement, assign the connection as **Planner**, **Reviewer**, or both.

| Server | Connection | Model selection |
| --- | --- | --- |
| DeepSeek API | Preset base URL `https://api.deepseek.com`; API key required | Preset `deepseek-flash`; load the current catalog or enter an available ID |
| Ollama | Optional Docker service at `http://ollama:11434/v1`; usually no key | Load models installed in that service |
| Hugging Face | `https://router.huggingface.co/v1`; inference token | Choose a chat model available to your account/provider |
| Custom | Compatible chat-completions server, such as vLLM, llama.cpp or LM Studio | Enter the model ID actually served by that endpoint |

A model repository/download URL is not an inference endpoint. Serve a chat/instruction model with a working chat template. Agent Guide sends plain chat messages and parses JSON actions; native function-calling support is not required. Models must follow the action format reliably. A connection cannot add capabilities the model or tool server lacks.

### DeepSeek

The hosted preset uses the documented chat-completions endpoint. Its **Advanced settings** offer an output token limit (default 8192) and an optional reasoning toggle. Reasoning is disabled by default for bounded action requests. Complete leading `<think>...</think>` blocks from compatible local models are removed before action parsing. Incomplete reasoning, truncated output or invalid JSON produces a visible error; the proposed action is not executed.

For credentials that survive container restarts, set `DEEPSEEK_API_KEY` in your shell or copy `.env.example` to a private `.env` beside Compose and set its value. In the connection's advanced settings enter **DEEPSEEK_API_KEY as the variable name**, leaving the password field blank. Compose forwards this variable to the service. Other model/MCP variables need to be explicitly added to Compose's `environment` section. Recreate the container after changing environment values.

Keys entered in the UI stay in server memory and must be re-entered after a restart. Only environment variable names are stored on disk. Model connection APIs and report exports exclude those keys. Your selected inference server receives the supplied engagement context and evidence; its access rules, usage limits and policies apply.

Official endpoint references: [DeepSeek API](https://api-docs.deepseek.com/), [DeepSeek reasoning](https://api-docs.deepseek.com/guides/thinking_mode).

### Local models in Docker

The optional Ollama service has its own persistent model volume:

```bash
docker compose --profile local-model up -d
# Replace MODEL_ID with a model that fits your hardware:
docker compose exec ollama ollama pull MODEL_ID
```

Select **Ollama** in the connection dialog and choose **Load models** after the pull completes. This starts a CPU service; GPU configuration depends on your host and is not included. No model weights are downloaded automatically. Local DeepSeek weights use this same connection, with the ID installed in Ollama. See the [official Ollama Docker instructions](https://docs.ollama.com/docker) for hardware-specific setup.

To reach an existing host model server from the app container, use **Custom** with `http://host.docker.internal:PORT/v1`. That server must listen on an interface reachable from Docker. `localhost` inside a container refers to that container. Private IPs, local container hostnames and `host.docker.internal` may use HTTP; public inference servers require HTTPS. Requests do not follow redirects.

## Engagements

Only the target origin and authorization confirmation are required. The name defaults to the hostname, ports default to the origin's HTTP(S) port, and reference/notes are optional. **No expiry** is the default. Optional end dates have no 31-day cap.

**Edit engagement** changes the target, name, scope, ports, expiry, notes, model assignments and MCP permissions. Stop the active run before editing. Historical evidence and reports keep their original run scope. Editing does not silently test new assets. **Create retest** starts a fresh record using the current settings and links it to the previous run.

Planner orders native checks and selects approved MCP actions using collected evidence. Reviewer produces advisory analysis of that evidence. Both roles can share a connection or use different models. Without an assigned model, native checks still run. Saved **Agent chat** explains evidence and guides follow-up; chat itself does not invoke tools.

### Subdomains

Choose and edit these settings whenever the engagement needs them:

- **None:** test the main origin only; retain the known-host list for later.
- **Selected:** test the listed allowed hostnames and main origin.
- **All:** allow names beneath the configured root domain; native checks run on the listed known hosts.
- **Excluded hosts:** exclude the named host and its descendants, including in All mode.

Domain boundaries are checked. All does not mean exhaustive inventory. Optional discovery resolves eight common DNS names; wildcard DNS may produce false positives. Known-host lists are limited to 32 entries. Native subdomain checks use the main target's scheme and port. Review the list before a run.

## MCP tools and automation

**MCP connections → Connect MCP server** supports Streamable HTTP endpoints and stdio executables through the Rust MCP SDK. Discover advertised tools, then enable servers in **Edit engagement**. Select individual **automatic MCP tools** there to let Planner invoke them during **Run assessment**.

Each assessment runs native checks, then at most eight model-selected MCP steps, then the Reviewer. Available tool schemas and recent evidence inform each step. Actions must name an approved tool, use object arguments and pass the app's checks on common target/host/domain/URL/port arguments. Unsupported actions are rejected and recorded. Remaining manual MCP tools can be called from the engagement's **Tools** tab after reviewing their schema and arguments.

MCP servers are trusted external programs: they have their own network access and behavior, and arbitrary tool-specific arguments are not a complete sandbox. Approve only servers and tools suitable for the engagement. A stdio executable runs **inside the app container**. Its executable/dependencies must exist there; mount your server read-only or extend the image. Node is available, while Python, security scanners and arbitrary npm packages are not bundled. Arguments are passed directly, without a shell. HTTP MCP servers can run as separate containers. Host services use `host.docker.internal`, not container localhost.

## Coverage and evidence

Native automation performs:

| Check | Actual behavior |
| --- | --- |
| DNS | Resolve the allowed origin and pin addresses for its checks |
| TCP | Connect to up to 16 approved ports on the first resolved address |
| HTTP/TLS | `HEAD /`; TLS certificate trust for HTTPS |
| Public metadata | `HEAD /robots.txt`, `/sitemap.xml`, `/.well-known/security.txt` |
| Methods | `OPTIONS /`; record advertised methods |
| CORS | One `HEAD /` with a synthetic Origin |

Native automation makes at most six HTTP requests per known allowed origin, follows no redirects, and stores neither response bodies nor cookie values. Only one assessment runs at a time. **Stop run** cancels app-controlled work and preserves completed evidence; an external MCP service may continue work already accepted by that service.

A healthy run displays **Run finished**; recorded tool or model errors display **Finished with gaps**. Native checks provide a baseline, not complete VAPT. Authentication, authorization, input handling, business logic, exploitation and infrastructure validation depend on appropriate approved MCP tools and human verification. An open port or absent header alone is not a vulnerability. Reports separate native observations, advisory model analysis and untested areas.

Embedded [agent instructions](src/guide.md) and [methodology](src/methodology.md) direct the full engagement lifecycle using OWASP WSTG 4.2, ASVS, OWASP API Security 2023, PTES and NIST SP 800-115. They require evidence references, scope enforcement, false-positive review, remediation and retesting. Download them from the sidebar to guide other agents too.

Export Markdown reports or evidence JSON from the engagement. Reports include the original run scope and subsequent evidence notes. Target output, notes, tool descriptions/results and model responses remain untrusted data and are displayed as text.

## Workspace storage and upgrades

The app writes `/app/data/assessments.json` atomically in the `evidence` volume, uses a workspace lock, and limits file/directory permissions. Restarted active runs become interrupted.

Upgrades preserve saved engagements and historical reports. Legacy deadline migration retains an original-scope snapshot. Retired connection types are removed from active assignments with a private backup named `assessments.before-model-migration.*.json`. Reconnect through an API/model server. A previous host `data` directory is not automatically mounted: when migrating an existing installation, stop its process and copy its data into the empty Docker volume before first startup. Retain the host copy as a backup and never overwrite an existing Docker workspace.

To back up the running workspace to a new private host directory:

```bash
mkdir -m 700 workspace-backup
docker compose cp agent-guide:/app/data/. ./workspace-backup/
```

Avoid edits/runs during copying. Keep backups and exports private; they contain engagement evidence. The source `.dockerignore` excludes local data, secrets, tests and build output from the image. The repository excludes those files, and the Docker image excludes them from its build context.

## Development checks

Application startup remains Docker-based. Contributors changing Rust code can optionally install Rust/Cargo and run:

```bash
cargo fmt --check
cargo test --locked
cargo clippy --locked --all-targets -- -D warnings
docker compose build
```

The browser suite launches a temporary container from the built image and uses synthetic model/target/MCP fixtures; it does not scan external targets. On Linux, with Node and browser dependencies installed:

```bash
npm ci --prefix tests
(cd tests && npx playwright install --with-deps chromium)
npm test --prefix tests
```

An existing Chromium installation can be selected with `CHROMIUM_PATH=/usr/bin/chromium`. Use `CHROMIUM_NO_SANDBOX=1` only where the test environment requires it. `AGENT_GUIDE_IMAGE` can override the test image name (default `weaponizeaiagents:local`). Tests cover credential handling, reasoning output, scoped execution, model errors, HTTP/stdio MCP, an automatic agent action, legacy migration, editing, exports, persistence, cancellation and mobile layout. Live provider inference requires your own credentials or installed model and is a separate check.


## Repository layout

| Path | Purpose |
| --- | --- |
| `src/main.rs` | HTTP service, engagement lifecycle and persistent evidence |
| `src/model.rs`, `src/profiles.rs` | Model protocol and saved connections |
| `src/checks.rs` | Native scoped baseline checks |
| `src/testing.rs`, `src/wstg.json` | WSTG catalog shared by the interface and model prompts |
| `src/mcp.rs` | MCP connections, permissions and agent action loop |
| `src/guide.md`, `src/methodology.md` | Embedded model instructions |
| `static/` | Browser interface embedded in the Rust binary |
| `tests/` | Docker browser workflow and synthetic MCP fixture |
| `.github/workflows/ci.yml` | Docker Rust checks and browser validation |

## Contributing and license

See [CONTRIBUTING.md](CONTRIBUTING.md) and [CHANGELOG.md](CHANGELOG.md). CI validates formatting, Rust tests, Clippy, the container build and the browser workflow. The Rust, Node and optional Ollama images and GitHub Actions are pinned to immutable digests/commits; dependency lockfiles are committed. Update these pins deliberately and rerun the checks when upgrading.

Licensed under the [MIT License](LICENSE). Model weights, connected tools and third-party dependencies have their own terms.

Maintained by [0xbivu](https://github.com/0xbivu).
