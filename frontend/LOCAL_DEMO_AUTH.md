# WARMTH local demo sign-in

The local demo frontend now has an email/password sign-in screen and remembers the selected demo session in browser local storage.

All four demo accounts use the password `Warmth@123`:

- `admin@warmth.demo` — NGO administrator
- `centre@warmth.demo` — collection centre manager
- `shelter@warmth.demo` — shelter coordinator
- `volunteer@warmth.demo` — volunteer

This is **demo-only access**, not production authentication. In local demo mode, the frontend sends the selected demo identity in the `x-demo-user` header so the local development server can exercise role-specific API routes. A browser user can alter that header; do not expose this demo server to the public internet or use it for real personal data.

For production, configure Amazon Cognito User Pool sign-in and pass verified Cognito JWT claims through API Gateway's Cognito authorizer. Do not use the demo header in production.

## QR scanning

The QR verification screen now offers camera scanning and QR-image upload instead of a text-paste field. Camera access requires `localhost` or HTTPS permission. The built-in browser `BarcodeDetector` is currently supported most reliably in Chromium-based browsers such as Chrome and Edge. If scanning is unavailable, use a supported browser.
