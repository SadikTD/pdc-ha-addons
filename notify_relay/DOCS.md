# Notify Relay

Forwards Slack and Discord notifications to your WhatsApp, for phones that don't deliver them reliably (e.g. China-ROM Xiaomi phones without Google push).

It keeps each account's web app open in its own Chromium on the Pi and catches the desktop notifications the app tries to show, so you get exactly what Slack/Discord would notify you about (DMs, mentions, keywords), following each app's own notification settings. Messages go out through PDC Monitor's WhatsApp bridge.

**Read-only.** The add-on never clicks, types or sends anything in Slack or Discord. The pages are made to look like background tabs, so messages stay unread. While it runs, you may appear online in those apps.

## Setup

1. In **Configuration**, add one entry per account, then save and restart:
   ```yaml
   accounts:
     - name: GAMURS
       service: slack
     - name: Personal
       service: discord
   bridge_token: <PDC Monitor's api_token>
   recipient: <PDC Monitor's recipient_number, e.g. +8801XXXXXXXXX>
   ```
2. Open **Notify Relay** in the sidebar, press **Sign in** on each account and sign in in the view that opens. Discord: the QR code with your phone is easiest. Slack: Google sign-in or the emailed code both work.
3. When the app has loaded, press **Done**. Don't open busy channels in the view; leave it on your own DM or the friends list.
4. Press **Send test message** to check WhatsApp delivery.

**Settings** (tab at the top) picks where messages go: your number (PDC Monitor's recipient) or any WhatsApp group PDC Monitor's account is in. **Refresh** reloads the group list. **Ignore** lists phrases (one per line, any capitalisation) whose messages are not sent, e.g. `@channel Pending Review`; they still show under Recent messages, marked ignored.

If an account gets signed out, you get a WhatsApp message asking you to sign in again. If WhatsApp is down, messages wait and are retried for up to a day.

## Notes

- Each account uses about 300-500 MB of memory; the sidebar shows the total.
- Discord: this runs the official Discord web app, not a self-bot, but it is still automation of a user account, so a ban is unlikely but not impossible.
- Sign-ins are stored in `/data/profiles` and survive restarts and updates.
