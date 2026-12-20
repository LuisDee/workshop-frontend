# Confirmation email, rendered

Made by `node scripts/email-preview.mjs` from the real `renderConfirmation` output for a made-up buyer (ana@example.com). WebKit, device descriptors from Playwright (`iPhone 17`, `Desktop Safari`). There are no images in the message, so no images-off variant exists.

Contrast is computed from each text element's computed colour against the nearest painted background. WCAG AA for body text is 4.5. The page overflows when `scrollWidth > clientWidth`. An element sticks out when its box ends to the right of the card or the viewport. A box wider than its own content area (`scrollWidth > clientWidth`) is listed as a note and does not fail the run.

| File | Width | Bytes | Text elements | Lowest contrast | Card background | Page overflow | Sticks out of the card | Wider than own box (note) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| confirmation-phone-light.png | 402 wide | 303448 | 22 | 10.61 ("Booking confirmed") | rgb(255, 255, 255) | no | none | none |
| confirmation-phone-dark.png | 402 wide | 304321 | 22 | 10.61 ("When") | rgb(22, 16, 42) | no | none | none |
| confirmation-desktop-light.png | 1280 wide | 237437 | 22 | 10.61 ("Booking confirmed") | rgb(255, 255, 255) | no | none | none |
| confirmation-desktop-dark.png | 1280 wide | 239017 | 22 | 10.61 ("When") | rgb(22, 16, 42) | no | none | none |

`confirmation.html` is the message the screenshots show.
