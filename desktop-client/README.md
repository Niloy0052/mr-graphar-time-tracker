# MR Graphar Work Monitor

Visible, consent-based Windows and macOS desktop companion for `office.mrgraphar.com`.

## Behavior

- Uses the employee's existing MR Graphar account.
- Stores a 30-day device session encrypted by the operating system; passwords are never saved.
- Checks the server every 30 seconds.
- Captures every 20 minutes only while the employee is Checked In and in `Monitoring Active` status.
- Pauses during Lunch Break, Personal Out, Check Out, screen lock, sleep, sign-out, or network loss.
- Captures all connected displays as compressed JPEG files without showing a preview or local delete control.
- Keeps a visible app window, system tray/menu bar indicator, and capture notification.

## Local development

```bash
npm install
npm test
npm start
```

macOS requires `System Settings → Privacy & Security → Screen Recording` for screenshots and `Accessibility` for anonymous keyboard/mouse totals. The activity counter stores only totals—not key names, typed text, passwords, or pointer coordinates. Unsigned development builds may also require Control-click → Open.

## Installers

GitHub Actions builds a macOS DMG/ZIP and Windows NSIS/portable EXE whenever desktop files change on `main`. Production code signing can be added later to remove unsigned-app warnings.
