# Launch Stackd (Vercel + Neon)

1. **Merge** the `launch-ready` branch into `main` on GitHub.
2. **Database:** at neon.com create a free project. Click Connect, turn "Connection pooling" off, copy the connection string.
3. **Server:** at vercel.com choose Add New > Project, import `stackd-extension`, set **Root Directory** to `server`. Add these environment variables:
   - `DATABASE_URL`: the Neon string
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: from Google Cloud
   - `JWT_SECRET`: a new long random string
   - `ANTHROPIC_API_KEY`: optional; AI buttons fail politely without it
4. Deploy. Copy the address, add it as `API_URL`, then redeploy.
5. **Google Cloud > Credentials:** add `<address>` to JavaScript origins and `<address>/auth/google/callback` to redirect URIs.
6. Open `<address>/health`. It should say `"database":"ok"`.
7. **Extension:** run `node scripts/set-url.js <address>`, then load the folder in `chrome://extensions` and test sign-in.
8. **Web Store:** zip `manifest.json config.js background.js content.js popup icons`, upload as version 2.0.0, retake screenshots.

Vercel's free Hobby plan is for non-commercial projects. If Stackd earns money, move to a paid plan.
