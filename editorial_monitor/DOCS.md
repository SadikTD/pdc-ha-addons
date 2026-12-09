# Editorial Monitor

Watches the Gamurs board for WGTC, TMS, OS and AOTF around the clock, checks every pitch and every published article against the seven syndication guides, and WhatsApps you only what needs you.

## What it does

**Pitches** (new cards in Pitched or Writing, including self-approve writers' cards):

- If a card has no source links 3 minutes after it was made, you get a WhatsApp message (once per card).
- As soon as sources are on the card, it's checked: headline rules (sentence case, under 150 characters, no dashes, single quotes, no colon joining two headlines, no bad or drug words, "SA"; hyphens in ages, numbers and names like AR-15 are fine), the original post date on the card (marked To check), freshness (every source up to 7 days; TikTok and X dates come from the post itself), and the AI's review against the pitching and headline guides (three Cs, "Don't pitch" list, sensitive topics, satire, hedging).
- If the writer edits the card within two hours, it's checked again by itself.

**Articles:** once the card has an edit or publish link, the post is looked up every five minutes until it goes live (scheduled posts aren't public before), then the whole article is checked. That covers shape, word count, paragraphs, H2s, style, the source link, interlinks, the embed if there is one (an article without an embed is fine; one that's there must sit right after the paragraph under the H2, render, and have no cursing), the featured image (missing, size, Imager, title, credit, and the AI looks at the picture), the SEO title, the meta description, tags and categories, plus the AI's review of tone, value, hedging, quotes and U-turns. Two of the editor's own rules are checked too: a story about a social post links to that post in the text (the embed alone doesn't count), and a quote in the headline appears in the article word for word.

The Desk lists the most serious stories first: a sure problem counts more than a "to check", and rules that can hurt the site (missing source or image, wrong quotes, legal and partner-ban rules) count most.

Each finding names the rule, quotes the guide's own words, and shows the evidence. Findings from the AI are only kept if their evidence is really in the article, and each one is then double-checked by a second AI pass against the guide's exact words (it sees the headline and summary of every interlinked story too), so stretched or invented rules are dropped. Problems and things to check go to WhatsApp. The same findings are never sent twice.

**Suggested fixes:** every issue that's about wording comes with the corrected text written out in full (the sentence without "However" at the start, a 3 to 5 word link text, a headline that follows every headline rule), with a Copy button. Issues that aren't a rewrite ("No tags", "1280 x 720") don't get one. Settings > Checks can turn it off.

## On the dashboard

- **Done:** each story on the Desk has a Done button; tick several (or Select all) for Done (N), or use Done with all. Done stories move to the Done tab, where Back puts one on the Desk again, and every Done can be undone for 10 seconds. Done in the drawer opens the next story. A dot marks stories you haven't opened yet.
- **Mine:** stories by your writers (Settings > My writers; by default Sadik, Tawhid and Sayed, matched anywhere in the name) get a Mine badge and tint, sort first on the Desk, have a Mine only filter and say (Mine) on WhatsApp.
- **Checks run:** the drawer lists every rule for that kind of check and what happened to it: flagged, passed, not checked (and why, like the featured image not being looked at) or not checkable from outside.
- **Message for writer:** copies a note for the writer about that one story, with each issue, what was found and the fix.
- **Not an issue** on any issue: hide it on that check only, or never flag that wording again for that rule (trim it to the part that's fine, like `AR-15`). The list lives in Settings > Ignored wording, where an entry can be removed.
- **Show in article:** the article text is in the drawer with every issue marked in red or amber.
- **After a Recheck:** how many issues were fixed and how many are new, with the fixed ones listed.
- **Writers > Copy feedback:** a message for the writer with their most common issues, the guide's words, a real example and its fix.
- **Keyboard:** `j`/`k` next and previous (also between checks with the drawer open), `f` Done (and open the next story), `u` back to Needs you, `r` recheck, `c` copy issues, `a` open the article, `/` search, `g` then `d`/`a`/`w`/`s` to change page, `?` for the list.
- **Daily digest** (Settings > Daily digest, off by default): one WhatsApp message at the hour you pick, in Home Assistant's time zone, with the last 24 hours by site, the most common issues and who had the most problems.

## Setup (Settings page)

1. **Gamurs board:** the board address and the PDC Monitor feed token (board Admin page).
2. **AI:** providers are tried in the **Order** set in Settings; by default MiMo first, then Gemini, then Cloudflare.
   - **MiMo** (V2.6 Flash, paid): the strongest of the three. Thinking is off and it reads the featured image; Settings shows each key's estimated spend today; at 150 articles a day it costs roughly $20-40 a month. The instructions and guides come first in every prompt, so the repeated part can be billed as cached input (1/50th of the price).
   - **Cloudflare** (free): each account gives 10,000 neurons a day, reset at 00:00 UTC. A key is the account's 32-character **Account ID** (on the account home page) plus an **API token** with the Workers AI permission (My Profile > API Tokens). Add one per account: when an account's neurons run out (error 3036) it rests until midnight UTC and the next account takes over. The default model for both the review and the headline fact check, `@cf/qwen/qwen3.8-27b`, is free, reads the featured image and costs about 1,250 neurons per check (roughly 7 checks a day per account, fewer with the fact check and suggested fixes); it thinks at low effort (Cloudflare's default is xhigh) to save neurons. Add more accounts for more checks, or pick `@cf/google/gemma-4-26b-a4b-it` (about 330 neurons, but much weaker and more likely to invent problems). Both models are picked from a list read live from Cloudflare (refreshed every 6 hours, or with Refresh list), so new models show up by themselves; each shows its neurons per check, checks a day per account, context size, price, what it's good at for this job and what to watch out for, and Try it sends one tiny request to catch paid-only models before you save. Settings shows an estimate of each account's neurons used today (it starts again from 0 after a restart). Models marked paid-only on Cloudflare don't work on the free plan.
   - **Gemini** (Gemini 3.5 Flash-Lite; Gemini 3.6 Flash for the fact check), free: about 500 requests a day per Google Cloud project on Flash-Lite. The limit is per project, so a second key only helps if it's from another project.
   - Within a provider, keys are tried in order: a rate-limited key rests for 2 minutes and a refused one for 30 while the next takes over; a busy provider (500/503) is retried twice. "Test every key" checks each one. Use keys of their own, not PDC Monitor's.
3. **WhatsApp:** the PDC WhatsApp Bridge's `api_token` and your number (the bridge's recipient). The bridge add-on is found by itself. "Send a test message" checks it.

## Notes

- No WordPress login is needed: the sites' public API has everything. The sites block Node's own web requests, so the add-on uses `curl` (in the image) for WordPress, sources and images.
- The meta description box can't be read directly without a login. Yoast fills an empty one from the excerpt or the start of the article, so a description that matches neither is reported as "looks typed in". The focus keyphrase can't be checked at all, and is listed as such on the Rules page.
- OS stories are filed under Curveball, so its expected primary category is Curveball. Change it per site under Settings > Sites.
- The guides are copied word for word into the add-on. Rules > "Download the guides again" fetches the current Google Docs. Settings > Rules can make that happen daily (off by default).
- Description, edit link and publish link come from the board's feed. Until the board sends them, pitch post dates aren't checked and articles wait.

Tests: `npm test` (Node 22.13+, no dependencies). Local preview against the live board: `node test/preview/dev.mjs <data dir>`, then add the keys in Settings.
