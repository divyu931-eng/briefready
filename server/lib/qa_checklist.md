# BriefReady — QA and User Testing Checklist

## A. Input and parsing
- [ ] Paste a normal client message and submit successfully.
- [ ] Upload a valid WhatsApp .txt export.
- [ ] Reject unsupported file types with a clear message.
- [ ] Handle empty input and very long input safely.
- [ ] Preserve message text and sender labels where available.
- [ ] Do not expose uploaded private conversation content in public logs.

## B. AI scope audit
- [ ] Confirmed items include an exact quote copied from source text.
- [ ] Unclear items explain what is ambiguous without turning guesses into facts.
- [ ] Missing items are marked “To be confirmed”.
- [ ] AI does not invent budget, dates, page counts, platform, or features.
- [ ] New scope additions are distinguished from original scope.
- [ ] Invalid or incomplete AI JSON is handled gracefully with an error/retry path.

## C. Brief and questions
- [ ] Editable fields save the user's changes.
- [ ] Brief only states confirmed facts as confirmed.
- [ ] Questions are relevant, prioritized, and understandable.
- [ ] Copy buttons copy the correct text.
- [ ] User can distinguish generated suggestions from client-confirmed facts.

## D. Business logic
- [ ] Cost and margin calculations use user-entered values only.
- [ ] Zero, blank, negative, and invalid numeric inputs are handled.
- [ ] Triage score handles zero or missing days remaining without division errors.
- [ ] Priority score formula and weights are documented and consistent.
- [ ] Tool recommendations match confirmed deliverables and explain the match.
- [ ] No price is invented when catalog price is null/unverified.

## E. Storage, privacy, and security
- [ ] User can clear or delete saved project data.
- [ ] Secrets/API keys are not exposed in frontend source or browser network payloads.
- [ ] API validates request size and expected input types.
- [ ] Errors do not reveal stack traces or secrets to end users.
- [ ] Test data contains no real personal/client information.
- [ ] Privacy notice explains what is stored and for how long.

## F. Usability and compatibility
- [ ] Main workflow is understandable without verbal help.
- [ ] Layout works on laptop and mobile widths.
- [ ] Loading, success, empty, and error states are visible.
- [ ] Buttons and navigation work using keyboard as well as mouse.
- [ ] Text has readable contrast and labels.

## Bug report template
- Bug ID:
- Date:
- Tester:
- Browser/device:
- Feature:
- Steps to reproduce:
- Expected result:
- Actual result:
- Severity: Blocker / High / Medium / Low
- Screenshot or recording link (only if safe and permission granted):
- Status: Open / In progress / Fixed / Retested

## User test note template
- Tester code (anonymous):
- Task attempted:
- Completed?:
- Where they hesitated:
- Confusing label or screen:
- Feedback in their own words:
- Suggested improvement:
