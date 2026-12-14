# Analytics

**Decision.** Analytics is not built. Nothing is recommended for building until the owner answers whether the site must serve EU and UK visitors under their consent rules. The legal baseline (`docs/decisions/legal.md`) assumes a California seller and says a banner is not needed without analytics. Task 8.6 built error reporting only (`docs/decisions/error-reporting.md`).

**What each option needs.** Scouted 2026-12-13. Vendor statements are marked as claims. I did not verify the EDPB guidelines 2/2023 text or the status of the EU Digital Omnibus proposal. Both could change the first two rows.

| Option | How it counts | Consent notice | Notes |
| --- | --- | --- | --- |
| Count requests in server logs | Server side. Nothing is read from or written to the visitor's device. | ePrivacy Art. 5(3) is not triggered. GDPR still applies, because an IP address is personal data, and the basis would be legitimate interest. UK PECR is not triggered. | Counts page requests only. It sees no scroll, no clicks and no bots filtered. Workers Logs already holds requests for 7 days. |
| Cloudflare Web Analytics | A JavaScript beacon. No query strings are kept. | Unclear in the EU. The Cloudflare docs are silent on cookies and storage. It may need consent unless the CNIL exemption fits. The UK exception for analytics is narrow. | Free. It adds a third-party script to the page, which the buy path rule avoids. |
| Plausible or Umami, cookieless | A JavaScript beacon with a hashed visitor value. | The vendors claim no banner is needed. Others dispute it, because the hashed value may still be personal data. The CNIL exempts only first-party, anonymous, sole-purpose audience measurement. | Plausible is paid. Umami can be self-hosted. Self-hosting is not possible on this stack without a database, and this site has none. |
| Google Analytics 4 | A JavaScript tag with cookies. | Consent is needed in the EU and the UK. | Needs a banner and a consent state before the tag loads. Not suited to a page with no scripts on the buy path. |

**What the owner must answer.** Do EU or UK visitors matter enough to design for? If not, any option above works and the first row is the cheapest. If yes, the first row is the only one that needs no banner, and it gives the least.

**If the owner wants numbers anyway.** The first row needs no new code beyond a script that reads Workers Logs. A banner, if one is chosen later, must be a design task under `DESIGN.md` first. It must not hide the buy link.
