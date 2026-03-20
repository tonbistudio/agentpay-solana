# Security Policy

## Reporting Vulnerabilities

If you discover a security vulnerability, please report it responsibly:

1. Do NOT open a public GitHub issue
2. Email security@tonbistudio.com with details
3. Include steps to reproduce if possible

We will acknowledge receipt within 48 hours and provide a timeline for a fix.

## Security Model

- **Key isolation**: Private keys are held in the Rust daemon process only
- **No network exposure**: Keys never leave the local machine
- **Encrypted at rest**: XChaCha20-Poly1305 with Argon2id key derivation
- **Policy before signing**: Every transaction evaluated against policies before signing
- **Spend-time accounting**: Amounts counted at sign-time to prevent race conditions
- **Auth lockout**: 5 failed password attempts triggers 15-minute lockout
- **Socket permissions**: Unix socket restricted to owner (0600)
- **No telemetry**: Zero data sent to any third party
