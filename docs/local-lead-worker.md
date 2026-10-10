# Local lead worker — draft-only preview

This worker polls the existing Office queue every 10 seconds and uses `codex exec` with a read-only sandbox. It claims one request at a time using the existing lease protection. It does not need an OpenAI API key when the CLI is authenticated with an eligible ChatGPT account. Usage limits still apply.

## Current scope

- Reads queued requests and writes progress and research drafts back to Office.
- Respects the selected starting step and supplied existing-lead links.
- Checks duplicates against visible Office results; the server also rejects existing company keys, including archived history.
- Never sends email. Never marks deliverability verified.
- **Does not yet sync Sheets, generate images, or automatically qualify leads.** These require separate verified integrations. Results finish Partial and remain Needs verification.
- CLI execution is separate from this desktop chat. Desktop-only tools are not automatically inherited.

## Connection setup

On this Mac, double-click **Start Lead Worker.command** in the repository folder. First use asks for permission to save an Office session and your Office password (hidden). Afterwards it checks access and watches the queue. Keep the terminal open; Ctrl+C stops it. The session file is ignored by Git. Manual steps follow for other PCs.

1. Node.js 20+ and Codex CLI must be installed. Complete `codex login` yourself if needed.
2. Set `OFFICE_WORKER_CONFIG` to a new private file outside the repository, then run `node scripts/lead-local-worker.mjs --setup` yourself in a terminal. Confirm saving an Office session locally, then enter your existing Office Admin password (hidden). It is sent only to your Office login endpoint and is not stored. The returned session is saved with permissions 600. No automatic login retries are made. An existing configuration will not be overwritten.
3. Alternatively, use an existing Office Admin session you authorize for this worker in a private configuration JSON outside the repository (file permissions 600), with this structure:

```json
{"url":"https://office.mrgraphar.com","session":"YOUR_EXISTING_OFFICE_SESSION_TOKEN","codexBinary":"codex"}
```

4. Point `OFFICE_WORKER_CONFIG` to its absolute path. For example, use a private location you own, outside Git. Never paste credentials into chat or frontend code. Run from the repository:

```sh
node scripts/lead-local-worker.mjs --check
node scripts/lead-local-worker.mjs --once
node scripts/lead-local-worker.mjs
```

`--check` only tests Office access. `--once` processes at most one job. The final command polls until stopped with Ctrl+C. Keep the computer awake and internet connected. No auto-start daemon is installed by this preview.

The session has administrator permissions; protect the computer and configuration file. This setup does not create a permanent account or change your password. When the session expires, reconnect. Do not copy it to an untrusted computer.

The Office token goes only to office.mrgraphar.com over HTTPS. It is not included in the Codex prompt or child environment. Redirects are rejected. The worker stops on authorization, network, or Codex failure rather than repeatedly spending usage. Temporary task output remains locally for diagnosis. Do not run arbitrary requests from unknown users; Office requests must remain admin-only.

Official execution documentation: https://learn.chatgpt.com/docs/non-interactive-mode
