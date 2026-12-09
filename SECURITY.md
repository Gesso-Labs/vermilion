# Security Policy

## Reporting a vulnerability

Please **do not** open a public issue for security problems. Report them privately through GitHub's [private vulnerability reporting](https://github.com/Gesso-Labs/vermilion/security/advisories/new).

Include what you found, how to reproduce it, and the impact you expect. We aim to acknowledge reports within 3 working days and to keep you updated until a fix is released. We're happy to credit you in the release notes.

## Supported versions

Design Studio is pre-1.0. Security fixes land on `main` and in the next release.

## Security model

Design Studio runs locally on your machine. Things worth knowing:

- **The agent server listens on 127.0.0.1 only** and accepts WebSocket connections only from the studio's origin (any `http://localhost` / `127.0.0.1` port by default, or the exact origins in `STUDIO_ORIGINS`). This stops other websites open in your browser from driving the agent.
- **Messages are validated.** Every message the agent server receives is checked against the schemas in `packages/protocol`.
- **Agents act through design tools.** In the current version the agent can edit the open design, search the web and fetch images; it has no shell or file-system tools. Future code-project features will add file and command tools behind explicit permission modes.
- **Credentials stay on your machine.** The agent uses the logins of your local omp installation; the studio never sees API keys.
- **Fetched content is untrusted.** Images and pages the agent downloads come from the public web. Review designs before publishing them, including image rights.
