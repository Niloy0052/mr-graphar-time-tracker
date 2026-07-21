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

```bash
npm install
npm run build
npm start
```

The Activity Monitor and Jibble screenshot navigation are removed. Activity and screenshot API routes are disabled.
