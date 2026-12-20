# MR Graphar Work Monitor

Visible, consent-based Windows and macOS desktop companion for `office.mrgraphar.com`.

## Behavior

- Uses the employee's existing MR Graphar account.
- Stores a device session encrypted by the operating system; passwords are never saved. The session renews itself while the app is in use, so daily users are not signed out.
- Checks the server every 30 seconds.
- Captures every 20 minutes only while the employee is Checked In and in `Monitoring Active` status.
- Pauses during Lunch Break, Personal Out, Check Out, screen lock, sleep, sign-out, or network loss.
- Captures all connected displays as compressed JPEG files without showing a preview or local delete control.
- While Checked In and working, keeps the computer from sleeping on its own (the display can still turn off) so the app does not go App Offline.
- Shows a notification and opens the sign-in window if the session ends, and warns after about 2 minutes without a connection.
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
