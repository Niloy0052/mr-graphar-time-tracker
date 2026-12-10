# Office Email Studio

## Readable CRM workspace

Brand colors are sampled from the owner's supplied JPG: blue `#0080FF` and green `#32CD33` (dominant compressed pixel colors). Blue drives navigation and actions, green marks brand/reply accents, and neutral slate surfaces replace the sage palette. Small white button labels use darker blue `#0066CC` for AA contrast; exact bright logo colors are retained as accents. The exported email template is unchanged.

The October 27 redesign uses a Brevo-inspired, MR Graphar-branded shell: neutral surfaces, green accents, left navigation on desktop, a consolidated mailbox/sender disclosure, readable 13–14 px list text, quick status filters and an accessible native conversation drawer. Internal status keys and all mail APIs are unchanged; **Awaiting reply** means a checked thread has no matching reply, while **Sync needed** means reply status is not established. Neither is an inbox-delivery claim. The existing full Inbox view and draft retention remain available. On narrow screens navigation becomes a horizontal strip and the drawer fills the viewport. Office iframe minimum heights no longer force 760/1000 px nested scrolling.

The exported client email template is not restyled. `workspace-crm.css` affects only the editor/CRM shell. Connection secrets, reply opt-in, admin access and explicit send confirmation are unchanged. Visual QA uses `scripts/preview-email-crm.mjs` with fabricated contacts and all account/send mutations disabled. Automated checks are included in `npm run test:email-studio`.

Office Admin → Marketing → Email Studio opens the editor inside the existing Office website. Attendance, tracking, subscriptions and other sections are unchanged. The old lead-generation interface remains removed.

## Leads (CSV import → one lead at a time)

Marketing → Email Studio → **Leads** imports a CSV (first row = column names; Email required; Company, First name, Product, Business type, Country, Score, Website, Phone, Note recognised). Rows are stored per administrator in `email_studio_leads` (max 2,000; 1,000 per import; re-importing skips emails already in the list). **Start next lead** opens Compose with recipient, brand, greeting name, product and subject pre-filled from the row; the only required manual field is the one-line observation, which is saved back to the lead as you type. A first name is guessed only from personal-looking mailbox names (never info@/hello@ and similar); otherwise the email opens with “Hi {Company} team”.

Lead mode sends text-only by default (no Before/After block); tick **Include Before / After images** to add them. After a confirmed send the server marks the lead `sent` (or `uncertain` when the outcome is unknown) and the dialog's button becomes **Next lead →**. The existing per-day safety cap, duplicate-recipient warning and explicit confirmation are unchanged; nothing is sent automatically. Templates → **Book cover outreach** and **Product image outreach** are text-only templates for publishers and brands. Conversations without a reply offer **Draft a follow-up**, which only fills the reply box. Sending history now keeps the latest 500 sends (reply sync still checks the most recent ones). Tests: `node scripts/test-email-leads.mjs`.

## Overview dashboard, templates and packages (v3)

- **Overview** shows who you emailed (client, subject, date, status), the latest client replies with a preview of what they wrote, reply rate, and a Today box (sent today vs daily limit, leads ready, follow-ups due, replies to answer). Company names come from the lead list when the email matches. Everything is computed from the existing history and lead APIs — no new server routes.
- **Templates**: Amazon listing makeover, product images for online shops, brand identity, book covers & KDP, social content, video editing, before/after comparison, last friendly note, and reply in the same thread.
- **Services & packages** (Compose → "Services & packages"): toggle a services grid and a three-package table into any email. Names, descriptions, prices and the note are edited once and saved in this browser (localStorage key `mrg-email-studio-profile-v1`). An empty price shows "Quote on request".
- Conversations mark each message as "You sent" or "Client reply".

## Hosted architecture

The editor is under `/email-studio/`. Office session authentication and administrator authorization protect HTML, scripts and image assets, including encoded paths. The iframe is loaded only after an administrator opens the section and is cleared on logout/employee login. Email APIs live at `/api/admin/email-studio/` and reject non-admin accounts and non-same-origin writes. This is not a link to localhost: the Office Node.js backend performs OAuth and Gmail API calls over HTTPS.

## One-time Gmail setup

1. In Google Cloud enable Gmail API and configure the consent screen/audience. Add your account as a test user when applicable.
2. Create OAuth client type **Web application**, not the Desktop client used by the local tool.
3. Add the exact redirect URI: `https://office.mrgraphar.com/api/admin/email-studio/oauth/callback`.
4. Download its OAuth JSON. While signed in as Office Admin, use Connect Gmail to import it. Do not commit it to GitHub or paste it in chat.
5. Click Sign in with Google, grant sending and identity permission, then return to the Office tab. Inbox-reading permission is not requested. The verified connected address is used as sender.

The connection is not ready until the user supplies a real Google Cloud configuration and completes Google consent. A successful website deployment is not evidence of Gmail connection or delivery. Google testing-mode expiry, organization policies and app verification may apply.

## Hostinger Email

Use **Connect Hostinger** in Email Studio. The form accepts an existing `@mrgraphar.com` mailbox (default `hello@mrgraphar.com`) and that mailbox's password, not the hPanel account password. The explicit Connect & save action checks SMTP authentication without sending mail. The password is AES-GCM encrypted in an owner-bound separate connection record; Gmail configuration is preserved. Never paste passwords in chat, commit them or store them in browser storage.

The Node server uses Nodemailer with a fixed `smtp.hostinger.com:465`, certificate-validated TLS, no arbitrary hosts, no filesystem/URL message sources and no SMTP debug logging. SMTP is intentionally unavailable in non-Node deployments. Hostinger outbound SMTP must be reachable from the hosting environment. Select **Send with → Hostinger Email**, then review and explicitly confirm the message. The existing shared daily cap, dedupe and private send history apply. Disconnect removes only the saved Hostinger record.

SMTP authentication success is not a deliverability test. Server acceptance is not inbox delivery, and SMTP does not necessarily create a Hostinger Webmail Sent copy. Use Office Sending history; uncertain sends are never retried automatically. No live email is sent by tests or deployment. DNS/SPF/DKIM/DMARC configuration is not changed by this feature.

## Server configuration

### Read-only Hostinger replies

After connecting Hostinger, explicitly choose **Enable reply sync (read-only)** in the connection dialog. Existing connections default to inbox reading OFF. This verifies IMAP authentication and saves an opt-in flag in the encrypted owner-bound connection; it sends no mail. Use **Sync replies** in Outreach Tracker, or leave the visible studio open for its existing two-minute refresh. Disable reply sync or disconnect to stop Office reads.

The Node adapter connects only to certificate-validated `imap.hostinger.com:993`. It opens INBOX read-only and never issues flag changes, deletes or moves. Up to 200 recent candidate messages from the current history's recipients are inspected, starting from the earliest send date (history is limited to 30 sends). Replies must reference the original RFC Message-ID, match sender/recipient addresses and postdate the send. Subject-only matching and automatic responses are excluded. Partial scans remain unconfirmed when no matching reply is found. Missing old Message-IDs, replies in other folders, changed sender addresses or missing References headers require manual Webmail review. Future SMTP sends preserve the exact raw MIME Message-ID.

Only matched reply text (up to 12,000 characters each; no attachments or active HTML) is returned to the owning admin. Bodies over 1 MB require Webmail reading. Reply text is not stored in the Office database. Hostinger conversations are read-only in Office; send further responses in Hostinger Webmail. Gmail conversations retain their existing behavior. Live mailbox testing requires the owner's explicit opt-in; automated tests mock all IMAP access.

- `EMAIL_STUDIO_ORIGIN`: defaults to `https://office.mrgraphar.com`. Use HTTPS. Update the OAuth redirect URI if the origin changes.
- `EMAIL_STUDIO_ENCRYPTION_KEY`: preferably a dedicated stable random secret of at least 32 characters in Hostinger environment variables, configured **before** saving Gmail connections. When omitted, the app reuses its existing server-side `CREDENTIALS_ENCRYPTION_KEY` if that material is at least 32 characters. No keys are returned to the editor. Never change the effective key without migrating saved connections; otherwise reconnect after safely removing the unusable record.
- `EMAIL_STUDIO_DAILY_LIMIT`: default 20 per administrator per UTC day. This is an application safety cap, not Google's account limit or an inbox-delivery guarantee. Pending and uncertain submissions count. No automatic campaign scheduling or bulk-send feature is included.

OAuth configuration, access tokens and refresh tokens are AES-GCM encrypted with administrator-specific additional authenticated data in `email_studio_connections`. Short-lived encrypted PKCE state/browser binding is in `email_studio_oauth_states`. The existing Office session cookie remains SameSite=Strict. The callback uses a separate short-lived HttpOnly/Secure SameSite=Lax cookie bound to the initiating admin's state, so it does not weaken Office's login cookie. One-use callback state and active-admin checks are enforced. State is consumed before exchanging authorization codes. Connection writes use optimistic comparison to avoid restoring a disconnected connection.

Disconnect removes only this administrator's saved Office connection and pending states. It does not revoke Google-side authorization. The interface links to Google Account connections for full revocation.

## Sending

Fill client email, subject and message, add real Before/After images, then preview. Sender/template settings are collapsed. Clicking Send email opens a review dialog. A separate explicit confirmation submits one message through `users.messages.send`. Local image assets and uploads are embedded as MIME CID parts. External HTTPS image links may be blocked by the recipient's mail client. Demo images must remain identified as demos and must not be presented as a prospect's actual listing.

`email_studio_sends` retains request IDs, fingerprints, recipient/subject/sender metadata and outcomes, not the email body or Gmail tokens. A unique per-owner request ID prevents duplicate submission after process restarts. Unknown results are not retried automatically. Check Gmail Sent before submitting a new request after an uncertain result. Google acceptance is not confirmed inbox delivery. A Gmail connection does not guarantee spam avoidance.

Send opens a persistent status dialog immediately, before connection and validation checks. Nothing is submitted until Confirm & send now. Email History lists the latest 30 attempts belonging only to the current administrator. New sends retain Gmail's thread ID; opening one fetches that Gmail conversation and shows client replies inside the history card. This requires the read-only Gmail scope and one reconnection for accounts authorized before reply tracking was added. Older records without a thread ID remain visible but cannot load replies. Pending/unknown is never labelled as delivered; validation failures are not server sends. UI tests mock all sending and cover visible validation, disconnection, successful confirmation, duplicate clicks, safe history rendering, reply parsing and unknown outcomes.

The Office view is organized as a small outreach CRM: Overview, Compose, Outreach Tracker, Conversations and Templates. The tracker supports search and filters, warns before sending to the same recipient again within seven days, marks unanswered outreach for follow-up after three days, stores optional follow-up dates and completion state, and can send a plain-text reply into the existing Gmail thread. Gmail is refreshed while the page remains open; it is not a bulk-email or guaranteed-delivery system.

The coordinated Before/After visual email template remains available and contains no tracking pixels. Its wording is restrained and the sender must replace generic brand/product placeholders, add a factual listing observation and keep the subject concise before sending. These checks improve quality but cannot guarantee inbox placement; sender reputation, recipient engagement and the Gmail/Workspace account's authentication still determine delivery.

The CRM uses a shared responsive visual system in `email-studio/crm.css`, separate from the exported email design. Overview cards open filtered outreach, the tracker shows recipient/subject/date/status, and Conversations has a searchable two-pane inbox (list/detail with a back button on small screens). Templates are retained, including visual Before/After messages. Review & send appears only in Compose.

Background sync preserves expanded tracker editors and focused draft text. In-memory reply drafts also survive switching conversations, but not a page reload. Conversation loads use a request guard to prevent slow responses replacing a newer selection. `Not checked` means reply status was unavailable or not included in the current sync; it is not treated as a confirmed absence of replies. Overview counts cover recent studio history, not all-time Gmail totals.

## Verification

`npm run test:email-studio` uses a fake database and mocked Google endpoints: no emails are sent and no live tokens are used. It covers role/CSRF isolation, encryption and per-owner binding, Web OAuth configuration, PKCE/browser state, one-use callback, missing credentials, MIME images, sender matching, deduplication, daily cap and disconnect. Unauthenticated direct and encoded asset routes are checked against the real worker. Production Google consent and inbox rendering require the owner's real configuration and a separately authorized test.

`node scripts/test-email-crm-browser.mjs` runs optional Playwright checks using installed Chrome (`CRM_QA_BROWSER` can select another installed channel). The browser suite serves local static fixtures, intercepts all API calls and blocks external traffic and mutations. It checks five viewport widths (375–1440px), search, empty states, text escaping and draft retention. It writes screenshots to `/private/tmp/mr-graphar-crm-qa`. No production credentials or email sends are used.

References: [Google Web OAuth](https://developers.google.com/identity/protocols/oauth2/web-server), [Gmail sending](https://developers.google.com/workspace/gmail/api/guides/sending).
