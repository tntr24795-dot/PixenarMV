# Support email activation (iDEA and Studio only)

The support inbox and member request history work without email credentials. New tickets and admin replies are written to the database and queued for email in the same transaction. No email is sent until Gmail is authorized.

1. In an owner-controlled Google Cloud project for this support mailbox, enable the Gmail API and configure Google Auth Platform. Create a Web application OAuth client with authorized redirect URI `https://developers.google.com/oauthplayground`.
2. In [Google OAuth Playground](https://developers.google.com/oauthplayground), enable **Use your own OAuth credentials** in settings, enter the client ID and secret, use offline access, and authorize only `openid email https://www.googleapis.com/auth/gmail.send` as **tech.knoxznyx36@gmail.com**. Exchange the authorization code for tokens. Retain the refresh token securely. An external OAuth app in Testing may have refresh tokens that expire after seven days; configure appropriate publishing status and comply with Google's consent/verification requirements.
3. In the Vercel Production environment of **pixenar-idea** and **pixenar-studio** only, add these server-side sensitive variables:
   - SUPPORT_GMAIL_CLIENT_ID
   - SUPPORT_GMAIL_CLIENT_SECRET
   - SUPPORT_GMAIL_REFRESH_TOKEN
   Do not set NEXT_PUBLIC_ variables, paste secrets into chat or commit them. Do not change Pixenar AI. Redeploy those two projects.
4. Open Admin → Support inbox. Review each pending message and use Send email/Retry where appropriate. Submit a controlled test support request as a member and reply as admin. Confirm the notification in Gmail and the reply in the member's mailbox and My requests.
5. "Accepted by Gmail" means Google accepted the send request, not confirmed delivery. An ambiguous send is marked for manual review; inspect Gmail Sent by support reference before any manual resend. Incoming direct email and replies made outside the site's Admin inbox are not synchronized. If credentials are revoked or expire, the original ticket/reply remains available; reconnect Gmail and retry failed mail.

References:
- https://developers.google.com/workspace/gmail/api/guides/sending
- https://developers.google.com/identity/protocols/oauth2/web-server
- https://developers.google.com/identity/protocols/oauth2#expiration
