This is a builder's checklist, not legal advice. The owner confirms every assumption before launch.

Scope: a sole seller in California, United States, selling an in-person dance workshop in USD through Stripe Checkout (PLAN.md Q1). Every source was read on 2026-12-12. A claim without a primary source is marked `unconfirmed`.

## 1. Seller identity and contact details

- California law does not name the fields. Stripe does. Its website checklist asks for a clear description of what is sold, the price currency, and "multiple contact methods" such as email and phone, not only a contact form. It also asks for a refund policy and a privacy policy. Source: https://docs.stripe.com/get-started/checklist/website
- Stripe re-checks the site after activation, so the page must keep showing these items. Source: same page.
- A price must include every mandatory fee, except government taxes. Source: Civ. Code 1770(a)(29), https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=1770
- Whether a sole seller must publish a postal address is `unconfirmed`. Show the trading name and the Instagram accounts (owner, 2026-12-20: no phone or WhatsApp number). Add a postal address only if the owner agrees.
- A seller that takes payment online must deliver within 30 days, or within the time stated, or else send a delay notice with a refund offer, a substitute, or a full refund. The workshop date is the stated time. Source: Bus. & Prof. Code 17538, https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=BPC&sectionNum=17538

## 2. Refund and cancellation terms

- Civ. Code 1723 forces a posted refund policy only for retail sellers of goods. A workshop is a service, so the statute does not apply. Source: https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=1723
- Stripe expects the conditions for a refund to be on the site. Source: the Stripe website checklist above.
- Checkout can also show the refund policy and support contact. Set them in Checkout settings. Source: https://docs.stripe.com/payments/checkout/customization/policies
- Whether Checkout settings apply to Payment Links is `unconfirmed`. Task 1.1 settles it.
- The policy must also cover the seller cancelling or moving the workshop (full refund or a stated alternative). This follows 17538 above.
- Do not state a policy the owner has not chosen. The text in task 5.7 stays a placeholder until the owner answers.

## 3. Sales tax on admission

- California taxes retail sales of tangible personal property. Services are not on that list. Source: https://cdtfa.ca.gov/taxes-and-fees/applying-tax-sales-purchases-faq.htm
- A narrow CDTFA annotation says admission to a place furnishing entertainment, billed apart from meal or drink minimums, is not taxed. It is an analogy, not a rule for workshops. Source: Annotation 550.0680, https://cdtfa.ca.gov/lawguides/vol2/suta/550-0680.html
- No CDTFA page on dance workshops was found. Treat "a class fee is not taxable" as `unconfirmed` and have the owner or an accountant confirm with CDTFA.
- Assumption: sell the workshop only, no goods. Leave Stripe "Collect tax automatically" off (Payment Links default). Source: https://docs.stripe.com/payment-links/customize
- Selling any goods (shoes, shirts) would need a seller's permit and tax. That is out of scope.

## 4. Privacy

- The CCPA covers a business only if it has gross revenue above $26,625,000 (2025 and 2026), or buys, sells or shares data of 100,000 or more consumers or households a year, or earns 50 percent of revenue from selling or sharing data. A sole seller of one workshop is far below all three. The revenue figure rises to $28,488,750 on 2027-01-01. Sources: https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=1798.140 and https://cppa.ca.gov/regulations/cpi_adjustment.html
- CalOPPA is not limited by size. A commercial site that collects personally identifiable information from California residents must post a privacy policy. Source: Bus. & Prof. Code 22575, https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=BPC&sectionNum=22575
- Personally identifiable information includes name and email. The page itself collects none. Stripe Checkout and the Cal.com embed do, so the policy names both as third parties.
- The policy must list the categories collected, the effective date, how visitors learn of material changes, how the site answers "do not track", and whether other parties collect data across sites. Source: 22575(b), above.
- The policy link must be on the home page or its first significant page. Source: Bus. & Prof. Code 22577, https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=BPC&sectionNum=22577
- No California statute requires a cookie consent banner for a site with no analytics. `unconfirmed` for other regions, because visitors may come from the EU. The Cal.com embed loads lazily, so no third-party request happens until the visitor asks for it. Task 8.6 adds a notice only if analytics goes in.

## 5. Liability waiver

- **Owner decision, 2026-12-21.** The owner asked on 2026-12-20 for "a generic liability waiver we can just tick" and on 2026-12-21 said: "Turn this on." The workshop file sets `waiverRequired` to `true`, and the sync script creates the buy links with `consent_collection.terms_of_service = required`. The terms page has a first entry, "Your safety and responsibility", which the owner approved on 2026-12-21 with the three other policy documents. The page says next to the buy control that buying means agreeing to the terms, and links `/terms/`. The Dashboard needs the terms URL saved before the sync runs.
- **Replaced: owner decision, 2026-12-13.** The owner did not want a waiver checkbox at Checkout, and the file set `waiverRequired` to `false`. The 2026-12-21 decision replaces it. The bullets below stay as the reasons the option exists.
- Studios usually collect a signed waiver when a student registers, before the first class, or at check-in. Whether that is the norm for one-off workshops is `unconfirmed`.
- Checkout can require a terms checkbox: `consent_collection.terms_of_service = required`. It needs a terms URL under Public details in the Dashboard. Acceptance is stored on the session as `consent.terms_of_service`. Sources: https://docs.stripe.com/payments/checkout/customization/policies and https://docs.stripe.com/payment-links/customize
- A waiver cannot excuse fraud, willful injury, or violation of law. Source: Civ. Code 1668, https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=1668
- Whether the checkbox alone is a valid waiver is `unconfirmed`. Recommend the checkbox link to a waiver page the owner has had reviewed.

## 6. Accessibility

- ADA Title III covers businesses open to the public, including their websites. Source: https://www.ada.gov/resources/web-guidance/
- The Department of Justice names no technical standard for private sites. It points to WCAG as guidance. Source: same page. WCAG 2.1 AA is the working target (`unconfirmed` as a legal safe harbour).
- The Unruh Act sets statutory damages of at least $4,000 per offence for a person denied equal access, plus court-awarded attorney fees. Source: Civ. Code 51 and 52, https://leginfo.legislature.ca.gov/faces/codes_displaySection.xhtml?lawCode=CIV&sectionNum=52
- AGENTS.md rules 7 and 8 already require content without JavaScript and a reduced-motion path.

## For the owner to confirm

1. Is the seller a sole proprietor, with no company?
2. May the page show only Instagram accounts as contact (owner, 2026-12-20: no phone or WhatsApp number)?
3. May the page show a postal address, or should it stay off?
4. Will the workshop be the only product, with no goods sold?
5. Is the all-in price in USD, with no extra fee added at checkout?
6. Will you accept CDTFA or an accountant confirming that the class fee is not taxable?
7. Do you want a full refund up to 7 days before the workshop and no refund after?
8. If you cancel or move the workshop, do attendees get a full refund?
9. Is annual revenue far below $26,625,000, with data on fewer than 100,000 people and no sale of personal data?
10. Will you have a lawyer review the waiver text before launch?
11. Should the waiver be a required checkbox at payment? Answered 2026-12-21: yes ("Turn this on."). This replaces the answer of 2026-12-13, which was no.
12. Do you accept WCAG 2.1 AA as the accessibility target?

## Page requirements

1. The home page contains a link whose text includes "Privacy" to a privacy policy page.
2. The privacy policy states its effective date, the categories of data collected, and how visitors learn of changes.
3. The privacy policy names Stripe and Cal.com as third parties that collect data.
4. The privacy policy states how the site answers "do not track".
5. The footer shows the trading name and the Instagram links (owner, 2026-12-20: no phone or WhatsApp number).
6. The price shows the currency, and the value matches the content file.
7. The refund policy page exists and is linked from the footer and from beside the buy control.
8. The refund policy states what happens when the seller cancels or moves the workshop.
9. The buy control is an `<a href>` to Stripe.
10. While `waiverRequired` is `true`, the page says next to each buy control that buying means agreeing to the terms, with a link to `/terms/`, and the Checkout link requires the terms tick box.
11. While no analytics is installed, the first page load sets no cookie and makes no third-party request.
12. With JavaScript off, every legal page and link above is present.
13. An axe scan of each page reports no violations at WCAG 2.1 AA.
