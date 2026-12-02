# weaponizeAIagents

Agent Guide is a local workspace for security assessments. It brings together a web testing guide, model chat, baseline checks, evidence notes, and reports.

![Built-in WSTG testing guide](docs/images/testing-guide.png)

## Install

Install Docker with the Compose plugin, then run:

```bash
git clone https://github.com/0xbivu/weaponizeAIagents.git
cd weaponizeAIagents
docker compose up --build -d
```

Open [http://127.0.0.1:8765/](http://127.0.0.1:8765/). Docker builds and runs the app.

Run `docker compose down` to stop the app and keep your saved engagements.

## What you can do

- Organize work by engagement, with editable targets, subdomains, exclusions, and notes.
- Run baseline DNS, TCP, and HTTP checks.
- Keep evidence notes and export a Markdown report or evidence JSON.

## Built-in testing guide

Open an engagement and select **Testing guide**. Search or filter 97 OWASP WSTG 4.2 scenarios across 12 categories. Each scenario explains what to test, what to look for, and what evidence to record.

- **Guide agent through this test** opens a chat draft based on the selected scenario.
- **Record result** opens an evidence note with the scenario’s WSTG ID.
- **Plan next tests with agent** opens a chat draft for reviewing test coverage and deciding what to test next.
- **Download agent guide** saves the instructions and catalog as Markdown.

The app includes the same catalog in model requests so the model can refer to it during planning and evidence review.

## Connect a model

Open **Agents & Models → Connect model**. Select a provider or enter a compatible chat server URL, add an API key if needed, select the model, and save. Assign the connection in your engagement as **Planner**, **Reviewer**, or both.

The guide, baseline checks, and evidence notes are available without a model.

### Optional local model

Start the Ollama service and replace `MODEL_ID` with the model you want to use:

```bash
docker compose --profile local-model up -d
docker compose exec ollama ollama pull MODEL_ID
```

Select **Ollama** in Agent Guide and choose **Load models**. To connect to a model server already running on your host, use `host.docker.internal` in its URL.

## Development checks

Run the Rust formatting check, tests, and Clippy in Docker:

```bash
docker build --target checks -t weaponizeaiagents:checks .
```

The browser suite runs against a temporary container with synthetic fixtures. See [CONTRIBUTING.md](CONTRIBUTING.md) for its setup and commands.

## Repository layout

| Path | Contents |
| --- | --- |
| [`src/`](src/) | Rust backend for engagements, model connections, and evidence |
| [`src/wstg.json`](src/wstg.json) | Built-in WSTG scenario catalog |
| [`static/`](static/) | Browser interface |
| [`tests/`](tests/) | Browser tests and fixtures |
| [`compose.yaml`](compose.yaml) | Local Docker services |
| [`.github/workflows/ci.yml`](.github/workflows/ci.yml) | GitHub Actions checks |

## License

[MIT](LICENSE)
