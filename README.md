# MR GRAPHAR Employee Time Tracker

Private production source for the MR GRAPHAR attendance and daily work report system.

## Production

- App: Node.js 20+
- Entry file: `server.js`
- Build command: `npm run build`
- Output directory: leave blank for the server application
- Database: Hostinger MySQL configured through environment variables

## Security

Passwords, `.env` files, database exports, backups, and uploaded ZIP archives are excluded from this repository. Production credentials must stay in Hostinger Environment Variables.

## Local checks

## Office Email Studio

Office Admin → Communication → Email Studio provides the retained visual email editor, Connect Gmail (Web OAuth) and explicit single-message sending. Existing office features remain unchanged. Google Cloud setup and owner consent are still required; deployments do not automatically connect Gmail. See [setup and security details](docs/email-studio.md). Test with `npm run test:email-studio` (mocked Google, no email sent).

## Lead Generation processing queue

Admin-only Lead Generation stores requests and supports Run → Queued → Processing → Complete/Partial/Failed. The processing API uses expiring leases and optimistic updates to prevent two agents from claiming one job. Result records retain contact evidence, listing review, design direction, private PNG uploads and personalized email drafts. Sender is `niloysaha216@gmail.com`; delivery is always Draft. A complete result requires the requested number of qualified companies. Contact evidence is supplied by the processing agent, not independently verified by this storage API.

This release provides the queue and result workspace, **not an autonomous processing worker**. Run alone does not scrape, generate images, sync Google Sheets or send mail. A worker/provider connection, Gmail authorization and a daily sending limit remain required before automatic outreach. No provider credentials belong in frontend code. Test with `node scripts/test-lead-generation.mjs` and `node scripts/test-lead-processing.mjs`.

```bash
npm install
npm run build
npm start
```

## Desktop work screenshots

The optional `desktop-client/` app provides visible, consent-based screenshots on Windows and macOS. Captures are accepted only while the server confirms that an employee is checked in and actively working. Lunch, Personal Out, Check Out, screen lock, sleep, and network loss pause capture automatically.

Private files are stored outside the public web directory in a persistent folder under the server account home (or `CAPTURE_STORAGE_PATH`) and are deleted after 7 days. Admins review them through the **Screenshots** section. During active checked-in work, the desktop app schedules each capture independently at a random interval between 3 and 5 minutes.

The same visible desktop app can also record anonymous keyboard-press and mouse-click totals during active checked-in work. It never records key names, typed text, passwords, pointer coordinates, or clipboard content. Totals pause for Lunch Break, Personal Out, Check Out, lock/sleep, offline status, and when the app is not running. Admins can review daily totals from **Screenshots → Keyboard & Mouse Activity**.
