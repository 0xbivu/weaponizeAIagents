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

Open [http://localhost:8765](http://localhost:8765). Docker builds and runs the app.

Run `docker compose down` to stop the app and keep your saved engagements.

## What you can do

- Browse 97 OWASP WSTG 4.2 scenarios in **Testing guide**. Each scenario shows what to test, what to look for, and what evidence to record.
- Use **Guide agent through this test** to open a draft in Agent chat using the selected scenario.
- Organize work by engagement, with editable targets, subdomains, exclusions, and notes.
- Run baseline DNS, TCP, and HTTP checks. Record results and export a Markdown report or evidence JSON.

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

## License

[MIT](LICENSE)
