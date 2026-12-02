# Local AI Dev Setup — Starter Kit

Companion starter files for the **Local AI Dev Setup** class (`class2/`).

## Quickstart (`local-agent/`)

```bash
mkdir local-agent && cd local-agent
git init
cp ../course-samples/local-dev-setup/.env.example .env
cp ../course-samples/local-dev-setup/.gitignore .gitignore
# Edit .env with your Gemini API key from https://aistudio.google.com/api-keys
git status
node --env-file=.env -e "console.log(Boolean(process.env.LLM_API_KEY), process.env.LLM_MODEL)"
```

Expected output (`git status` omits `.env`, and Node prints `true` + your model):

```text
true gemini-3.5-flash-lite
```
