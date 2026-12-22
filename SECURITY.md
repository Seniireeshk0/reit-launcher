# Security Policy

## Reporting a Vulnerability

If you discover a security vulnerability in Reit Launcher, please **do not** open a public issue.

Instead, report it privately via GitHub Security Advisories:
https://github.com/Seniireeshk0/reit-launcher/security/advisories/new

Please include:
- Affected version / platform (`Windows`, `Windows Lite`, `Linux`)
- Steps to reproduce or a minimal proof of concept
- Potential impact

## Architecture Notes

- **OAuth secrets** (e.g. Google `client_secret`) are never stored in this repository or in desktop builds. Token exchange and refresh happen strictly on the private backend service.
- **User profiles & backups** are stored in the user's hidden Google Drive `appData` folder with OS-sealed local tokens.
- **Ree Coins, gifts, and promo codes** are validated server-side with persistent storage in a private backend repository.
- **Direct messages** use end-to-end encryption on device keys.
