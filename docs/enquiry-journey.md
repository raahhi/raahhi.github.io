# Enquiry journey and measurement change

This review builds on [the search release](https://github.com/raahhi/raahhi.github.io/commit/c9578a1fb10ee0740804aca8e956373982238ba8). It covers offer choice, reaching the option or date control, the callback form and handoff to WhatsApp. Publishing requires a separate decision.

## What a visitor can send

| Action | Result | Evidence of receipt |
| --- | --- | --- |
| Open the callback form | The current request and preferences are visible. Additional details are optional. | None |
| Copy for WhatsApp | The visitor copies their displayed preferences locally. They can paste, edit or omit them. | None |
| Enquire on WhatsApp | The existing redirect accepts the package and eligible, consented campaign labels. It creates a temporary WA reference. The draft contains the package title and reference only. The visitor must press Send. | Verify an inbound message separately |
| Save enquiry | A validated success response with an RH reference unlocks follow-up links. The request includes the active offer and explicitly supplied preferences in the existing details. | Use unique accepted server saves |
| Follow up from a saved enquiry | WhatsApp or email opens with a reference. The traveller chooses whether to send. | A saved request and a later linked chat can concern the same lead |

Direct WhatsApp routing follows the existing country route. Saved WhatsApp follow-up uses the submitted calling prefix. No phone or contact information from the customer, notes, dates or hotel preferences go into the handoff links. Static company contact destinations stay in place. A campaign is attribution only. It cannot establish an offer, eligibility, a real chat or a booking.

The Mumbai offer closes at 00:00 Dubai time on 27 February 2027. This is the existing display cutoff. It does not establish availability for any travel date. If it expires during preparation the traveller must review and actively accept a general-package request. The general terms remain separate. Requests for a different party or hotel category need a separate quote. No two-person party is inferred from the price basis.

A failed or unverified response preserves the form. Retrying unchanged details reuses the original request ID. An edited request may create a different enquiry. A second attempt is not evidence of a second customer. If a security check crosses expiry, the old offer must not be submitted.

## Measurement boundary

The event name stays `form_start`. Previously a focused field could generate the event on opening. The reviewed implementation waits for the first trusted edit in a visible editable control of a supported form while analytics is enabled. The limit is once per form element per document. Opening, tabbing through, script-driven defaults and a retry do not start another event. A browser-generated input from a user-initiated autofill can count. No field contents are read by this listener.

**The production cutoff is unset until deployment.** Record the successful Pages deployment step's exact completion time in UTC and IST, run URL, deployed commit SHA, and the new public runtime asset and its first verified UTC readback. Do not use the PR creation, merge, build or review time. Before that deployment, label starts as focus-based. Treat the interval from deployment through positive asset readback and sessions spanning it as mixed. Cached pages and already open tabs can still use the older definition. Exclude uncertain sessions from clean comparisons. If reliable separation is unavailable, begin a fresh post-release reporting period and report the limitation.

Do not compare form-start levels, conversion rates using that denominator, or abandonment across the two definitions. Compare like-for-like pages, devices and consent cohorts within one definition. Keep opens, edits, save attempts, failed attempts, confirmed saves, direct taps, temporary references and verified inbound chats separate. Count received and qualified enquiries after matching linked records and excluding internal tests. Do not infer receipt from an outbound tap, a clipboard action or an ad label.

Automatic inclusion of selected offer, date, party or hotel in the direct draft, or dependable stored linkage to a temporary WA reference, would require separate endpoint validation, retention and compatibility review. The current choice is local copy or an explicitly saved form. No Worker, storage, access or consent-purpose changes are included.

## Reproduction

Build with the normal Pages validation command and run `node .github/check-package-enquiry.mjs`. It includes the desktop and narrow journey checks with intercepted requests, in-memory storage and local handler tests. The existing compact-consent, options, delivery, currency and discovery checks exercise related paths. Never use a production enquiry as a smoke test.
