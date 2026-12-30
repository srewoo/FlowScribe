# FlowScribe script-generation plan

Status: done. Not committed.

Goal: a recorded flow produces a script that runs unedited, and every area reaches 8-9/10.

## How we will know
Done means these pass, not that the code looks right:
- A local test app covers every control below. The built extension records it in real Chromium, and the generated scripts are run against it.
- Playwright, Cypress, Puppeteer and Selenium scripts pass unedited, apart from secrets set as environment variables.
- Each scenario also has a negative check: break the app, and the script must fail.

## Design
Today each emitter in `background.js` interprets raw events by itself, so every bug exists four times. Instead:
recorded actions -> one shared list of steps (`check`, `select`, `upload`, `click`...) -> one small emitter per framework.

## Tasks

### 1. Test bench first
- [x] Local test app: login, checkbox, radio, select, upload, icon button, repeated buttons, hover menu, drag, iframe, shadow DOM, new tab, dialog
- [x] Runner that records with the built extension and executes the generated scripts (the old failures were not saved as a separate baseline)

### 2. Recorder (`src/content`)
- [x] Record the nearest button, link or control instead of the icon or span inside it
- [x] Capture control kind, checked state, selected options, file names and real label text
- [x] Build ranked locators and test each one on the page; keep only those matching one element, else scope to a parent or use a position
- [x] Add double-click, right-click, hover that reveals something, drag and drop, meaningful scroll, and dialogs
- [x] Tag actions with their frame path and shadow path; remove the second, overlapping iframe recorder
- [x] Tag actions with their tab, so new tabs become new-page steps
- [x] Fix over-masking: the "pin" and "card" rules also match "shipping" and "discard"

### 3. Generators (`src/generators`)
- [x] Shared step builder: control kinds, duplicate removal, click-caused navigation as a URL check instead of `goto`
- [x] Emitters moved out of `background.js`, one file per framework, with correct escaping
- [x] Secrets read from environment variables, named in a comment at the top
- [x] Network checks placed inside the test, with the wait started before the action that triggers the request
- [x] Languages: see decision A

### 4. AI path
- [x] Replace the `new Function` check. Chrome blocks it (confirmed), so valid JavaScript output is always requested twice
- [x] Send the verified locators and shared steps to the model; reject output that drops steps
- [x] Use environment variables instead of the literal `{{PASSWORD}}`

### 5. Panel
- [x] Edit a step: value, locator (choose from verified ones), move up or down, insert
- [x] Replay: run the steps on the page, marking each passed or failed
- [x] Language choice next to framework
- [x] Download a runnable project (zip): test, page objects the test really uses, config, dependencies, `.env.example`

### 6. Privacy
- [x] Remove typed values and token-like attributes from AI requests unless the user allows them
- [x] Limit the files web pages can load from the extension to what the in-page panel needs

### 7. Code health
- [x] Delete unused code: see decision B
- [x] Split `background.js`; new files stay under 300 lines
- [x] Fix the Jest worker that does not exit; correct README claims

### 8. Verify
- [x] Unit tests for each control in each framework, the full runner, production build
- [x] Re-score every area against the evidence, and list anything still below 8

## Decisions needed
- A. Languages. Recommended: Playwright and Cypress in TypeScript and JavaScript, Puppeteer in JavaScript, Selenium in Python and Java; remove C# and Selenium JavaScript from the README. Alternative: build those two as well.
- B. Delete `test-generator.js`, `ai-service.js`, `assertion-generator.js`, `browser-api.js`, `settings-manager.js` (3,735 lines) and their tests. Recommended. The total test count will drop.
- C. Replay without new permissions. Recommended: page-level events, so uploads and some browser-only behaviour cannot be replayed. Alternative: the `debugger` permission, which is more faithful but shows a Chrome warning banner and asks existing users to accept a new permission.
- D. New packages: `acorn` (bundled, checks JavaScript syntax), `fflate` (bundled, makes the zip), `@playwright/test`, `cypress` and `puppeteer` (development only), plus Selenium in a throwaway Python environment.

## Limits
- The AI path needs a provider key for a live check. Without one it is tested up to the request and response handling only.

## Review

What changed
- One shared step list now feeds one small emitter per framework, replacing the four interpreters in `background.js`.
- The recorder understands controls, frames, shadow DOM, tabs, dialogs, hover menus and drag, and keeps only locators that match one element.
- The panel can edit, add and move steps, replay them, choose a language and download a runnable project.
- AI may only improve readability. Answers that change or drop a step are refused.
- README, help and privacy pages now describe what the extension really does. Version is 5.1; Chrome 116 or newer.

Found while checking in Chrome, and fixed
- The assertion picker returned FlowScribe's own highlight class as the selector, and a pick could be recorded as a click.
- Replay failed on CSS hover menus, and closed the docked panel by reloading its page.
- Line numbers drifted from the code; the recording badge went back to 0 after a page load.
- Panel checks did not compile in Cypress TypeScript.

Found from a script recorded on a real app, and fixed
- Assertions were shared by all recordings; each now belongs to its own.
- An idle background worker lost network checks and the click that opens a page; it is kept awake while recording.
- An AI answer that repeats or adds a step is refused.
- The script view warns about a click repeated in a row and about a missing sign-in.
- Doubled clicks: reproduced with the July 5.0 build, which saved every event twice on some pages, 0-2 ms apart. Such pairs now count as one; a real second click is kept.
- Missing page checks: why 5.0 missed those page changes was not found. They are now rebuilt from the address saved with each old event.
- AI answers were refused for moving the page-object lines. Playwright page objects are now declared as soon as their page exists, before the steps.

Found by recording five public sites (shop, admin app, to-do, react-select, mixed pages), and fixed
- Menu options chosen on mouse down were not recorded, or became a click on the section around them (`src/content/press.js`).
- The browser's Back and Forward were taken for the result of the last click; the script now opens that page.
- Temporary classes such as `--focus` were used in locators.
- The recording badge covered carts and menus top right; it starts bottom left.
- Selenium refused transparent checkboxes.
- Result: 25 of 25 generated scripts pass on those sites. These cases are now on the test site too.
- Open: elements with no text, id or label get long position-based locators.

Checks: `npm test`, `npm run test:panel`, `npm run test:e2e`.

Not done or not proven
- No AI provider was called live; a local server stood in for one.
- `recording-indicator.js` is about 400 lines, over the 300 limit.
- Build tools still have 8 audit findings that need a breaking update of copy-webpack-plugin or have no simple fix. Shipped packages have none.
- The README says MIT, but there is no LICENSE file.
- Known limits are listed in the README.

---

# Previous plan (finished)

# FlowScribe UI/UX improvement plan

Status: done. Not committed.

Scope: side panel / in-page panel (`src/popup`), on-page overlays (`src/content/content.js`, styles and markup only), help and privacy pages (`src/extension/pages`).
Out of scope: recording logic, script generators, AI service, background worker, permissions.

## What the audit found

Broken behaviour (from reading the code, to be reproduced before fixing)
- Collapse button on Recorded Actions does nothing: `.collapsed` has no CSS.
- Action rows are partly unstyled: number, type badge, description and history buttons have no CSS.
- Reopening the panel while paused disables Pause/Resume and enables Start, so the session cannot be resumed.
- Five actions rely on `confirm()`, which Chrome blocks in cross-origin iframes. In the in-page panel, delete, clear, reset and AI generation would silently do nothing.
- "Close" on the help and privacy pages uses inline `onclick`, which the extension's CSP blocks.
- Help page says Version 2.1.0; the extension is 5.0.

Checklist failures
- Contrast (text needs 4.5:1, input borders 3:1): muted text 3.0-3.2, picker message on dark 2.4, light-theme active tab 2.4, light-theme warning text 1.7, input borders 1.3-1.5.
- Type runs from 9px to 15px, mostly 10-11px. About 70 spacing declarations are off the 4/8 grid. About 40 lines use raw colours outside the tokens.
- Controls are 24-28px; the desktop minimum is 32px.
- Four equal-weight choices surround the main action, and Start, Pause, Stop and Generate all show at once.
- Checkboxes use `display: none` and filter chips are `<span>`s, so neither works by keyboard. Esc does not close modals and focus is not managed.
- No `prefers-reduced-motion` support. Errors appear only as toasts, not at the field.
- Purple gradients and emoji icons on help/privacy; gradient and glow on the on-page overlays.

## Design direction

- Keep the current blue as the single accent, solid only: no gradients, no glow. Red is reserved for live recording and destructive actions.
- Keep both themes. With no saved choice, follow the system theme instead of always starting dark.
- Type scale 12 / 13 / 14 / 16 / 20 / 28, system sans plus system mono. No new fonts or dependencies.

## Tasks

### 1. Tokens and base (`popup.css`)
- [x] Define spacing, type, radius and semantic colour tokens for both themes, with measured contrast
- [x] Replace raw colours and off-grid values; remove glow and gradient tokens
- [x] One button set and one card style; 32px minimum targets; hover, focus, active, disabled and loading states
- [x] Reduced-motion support

### 2. Record tab (`popup.html`, `popup.css`, `popup.js`)
- [x] Focal point: recording state and a large tabular timer, with action and assertion counts as secondary text
- [x] One primary action per state: idle = Start; recording = Stop (Pause secondary); finished = Generate (Record again secondary)
- [x] Framework picker as a compact radio group without the generic icons
- [x] Style action rows, make collapse work, turn filter chips into real buttons
- [x] Visible empty state before the first recording
- [x] Fix the paused-on-reopen state

### 3. Assertions and History tabs
- [x] "Pick element" as the lead action; assertion types as a labelled radio group
- [x] Field-level errors for missing selector, expected value, attribute name and invalid count
- [x] History rows as real buttons with labelled actions; state when only 20 of up to 50 sessions are shown
- [x] Empty states that include the action to take

### 4. Dialogs and feedback
- [x] One in-panel confirm dialog replacing all five `confirm()` calls
- [x] Undo for deleting a single action, assertion or session
- [x] Esc to close, focus trap, and focus returned to the opener
- [x] Settings: keyboard-accessible checkboxes, linked labels, plainer copy, warning emoji replaced with an icon
- [x] Toasts announced to screen readers; a new toast resets the previous timer

### 5. On-page overlays (`content.js`, styles and markup only)
- [x] Recording pill, picker bar, restore notice and panel frame use the same solid palette
- [x] Remove gradients, glow and blur; add reduced-motion support

### 6. Help and privacy pages
- [x] Shared stylesheet and small script (`pages.css`, `pages.js`), copied by webpack
- [x] Left-aligned document layout, light and dark, no gradients or emoji
- [x] Working Close button and correct version number
- [x] Privacy policy wording stays unchanged

### 7. Verify
- [x] Unit tests for new logic (button state per recording status, assertion validation, undo)
- [x] All 214 existing tests pass; production build succeeds
- [x] Load the built extension and run record, pause, reopen, resume, stop, generate
- [x] Screenshots at 320, 768 and 1440px in both themes, plus greyscale; contrast re-measured
- [x] Keyboard-only pass

### 8. Needs separate approval
- [x] `DESIGN.md` with tokens, scales and banned patterns (the checklist asks for it; project rule 12 requires approval for new md files)

## Review

### What changed
- **Styles:** `tokens.css` (both themes), `components.css` and a rewritten `popup.css`. Panel styles are now 771 lines including tokens, against 1,628 before.
- **Panel:** recorder shows one main action per state; working collapse, resume-after-reopen, live action count, field errors, undo, in-panel confirmations, keyboard support.
- **New modules:** `ui-logic.js` (pure and unit-tested), `feedback.js` (confirm dialog and toast), `theme.js`.
- **Overlays and pages:** solid palette, no gradients or emoji; Close buttons work; help text matches the new labels. Privacy policy wording is unchanged.
- **DESIGN.md** added, with contrast enforced by a test.

### Verified
- 298 tests pass (214 existing, 84 new) and the production build succeeds.
- Built extension run in Chromium through the in-page panel: record, pause, reopen, resume, delete and undo, stop, assert, generate, history.
- 320, 400, 768 and 1440px in both themes: no horizontal scroll, clipped labels or controls under 32px.

### Not verified
- Chrome's real side panel (automation cannot open it; the same page was tested in a tab and in-page), AI generation with a real key, and screen readers.

---

# Bug fixes (approved)

- [x] Assertions added in the panel reach the generated script (new `src/utils/panel-assertions.js`), in all four frameworks and in the AI prompt
- [x] Stopping a recording no longer adds the actions a second time, and a new recording starts empty
- [x] Starting a recording no longer loads the page script twice
- [x] Found while testing: every built-in Playwright script had a syntax error (`toHaveURL(//...`). Fixed in `getUrlPattern`

### Review
- 317 tests pass (19 new) and the production build succeeds.
- Generated scripts were run in real Playwright, Cypress, Puppeteer and Selenium. In each one, a script with 21 true assertions passed and 12 scripts with one false assertion each failed.
- In the built extension: 3 actions before stop and 3 after, assertion present in the script, one panel after reopening.
- AI scripts: a local model did drop an assertion, so AI output is now checked for each one. If one is missing it retries once, then uses the template and says why.

---

# Custom LLM provider and live model list (approved)

### 1. Custom provider
- [x] Add "Custom (OpenAI-compatible)" to the provider list. This covers Ollama, LM Studio, OpenRouter, Groq and similar
- [x] Show a Base URL field for it, with the error under the field. HTTPS is required, except for localhost
- [x] API key is optional for custom, since local servers often have none
- [x] Reuse the existing OpenAI request code with the custom address

### 2. Live model list
- [x] Remove the hardcoded model lists from the panel and background
- [x] Load models from the provider when settings open, and when the provider, key or base URL changes
- [x] Keep the saved model if the key still has it. Today every key test overwrites the choice
- [x] Sort OpenAI models by creation date (today it is alphabetical) and ask Anthropic and Google for the full list, not only the first page
- [x] Clear states: no key yet, loading, failed with the reason, no models
- [x] Custom servers without a model list: let the user type the model name

### 3. One key per provider
- [x] Save a separate encrypted key for each provider. Today there is one shared key, so switching provider sends it to the new provider to be tested. With custom URLs it would go to any address entered
- [x] Move the existing saved key to the provider it was saved with

### 4. Text and checks
- [x] Update the help page, and add custom providers to the privacy policy (wording change)
- [x] Unit tests, then a run in the built extension against a local OpenAI-compatible server

### Review
- New `src/utils/ai-providers.js` (requests, model parsing, address rules) and `src/popup/ai-settings.js` (the form). The hardcoded model lists are gone.
- API keys are encrypted one per provider, and no longer travel in the URL for Google.
- When AI fails, the script window now gives the actual reason instead of "AI not configured".
- 353 tests pass and the production build succeeds.
- Checked in the built extension: a rejected key against the real OpenAI API, a local test server, and listing plus generation with a real Ollama model.
- Not verified: model lists with valid OpenAI, Anthropic or Google keys (parsing is unit-tested only).
- Ollama lists models but refuses to generate until it is started with `OLLAMA_ORIGINS=chrome-extension://*`. The settings hint, help page and error message say so.
- The privacy policy still shows its old effective date; set it when publishing.

---

# Three more bug fixes (approved)

- [x] Typing in a field no longer brings back deleted actions or drops ones from another tab or an iframe. Only the edited action is sent, and action ids are now unique across pages
- [x] Deleting an action while recording no longer saves an old, half-typed value for a field
- [x] Puppeteer scripts with two filled fields, or two steps in iframes, are valid
- [x] Missing imports are added to AI scripts (Playwright, Puppeteer, Selenium)

### Review
- 363 tests pass and the production build succeeds.
- The typing bug was reproduced on the original build, then the same steps were run on the new build: the deletion stayed and all actions were kept.
- A generated Puppeteer script with two fields ran successfully in a real browser.
- The import fix is covered by unit tests only.

---

# SVG clicks and help page (approved)

- [x] Clicks on SVG icons are recorded. Classes are now read as text through `src/utils/class-name.js`
- [x] Self-Healing and CI/CD export removed from the help page

### Review
- 365 tests pass and the production build succeeds.
- Clicking two SVG shapes: the original build recorded neither click, the new build records both and generates a script in all four frameworks.
