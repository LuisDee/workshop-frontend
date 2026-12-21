# Booking notice to the organisers, rendered

Made by `node scripts/email-preview.mjs organiser-notice` from the real `renderOrganiserNotice` output for a made-up buyer (the buyer address is not in the message). WebKit, device descriptors from Playwright (`iPhone 17`, `Desktop Safari`). There are no images in the message, so no images-off variant exists.

Contrast is computed from each text element's computed colour against the nearest painted background. WCAG AA for body text is 4.5. The page overflows when `scrollWidth > clientWidth`. An element sticks out when its box ends to the right of the card or the viewport. A box wider than its own content area (`scrollWidth > clientWidth`) is listed as a note and does not fail the run.

| File | Width | Bytes | Text elements | Lowest contrast | Card background | Page overflow | Sticks out of the card | Wider than own box (note) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| notice-phone-light.png | 402 wide | 166391 | 12 | 10.61 ("New booking") | rgb(255, 255, 255) | no | none | none |
| notice-phone-dark.png | 402 wide | 166462 | 12 | 10.61 ("Name") | rgb(22, 16, 42) | no | none | none |
| notice-desktop-light.png | 1280 wide | 150142 | 12 | 10.61 ("New booking") | rgb(255, 255, 255) | no | none | none |
| notice-desktop-dark.png | 1280 wide | 150857 | 12 | 10.61 ("Name") | rgb(22, 16, 42) | no | none | none |

`notice.html` is the message the screenshots show.
