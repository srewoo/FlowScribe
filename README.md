# FlowScribe

A Chrome extension that records what you do on a website and writes the matching end-to-end test.

| Framework | Languages |
|---|---|
| Playwright | TypeScript, JavaScript |
| Cypress | JavaScript, TypeScript |
| Puppeteer | JavaScript |
| Selenium | Python, Java |

## What it does

- **Records** clicks, double and right clicks, typing, checkboxes, dropdowns, file uploads, drag and drop, hover menus, keys, dialogs, tabs opened by a link, iframes and open shadow roots.
- **Finds elements reliably.** Each locator is tried on the page while you record and kept only if it matches exactly one element. Test ids, roles, labels and text come before CSS.
- **Lets you edit.** Change a step, add a text check, reorder steps, or choose another locator.
- **Replays** the steps in your browser and shows which one fails and why, before you copy anything.
- **Downloads a project** with configuration, dependencies and a README, ready to run.
- **Keeps secrets out.** Passwords and similar fields are masked while recording; scripts read them from environment variables.

AI is optional and off by default. With your own OpenAI, Anthropic, Google or OpenAI-compatible server, it improves names and comments. An answer that changes or drops a step is refused, and the recorded script is used.

## Install from source

```bash
git clone https://github.com/srewoo/FlowScribe.git
cd FlowScribe
npm install
npm run build
```

Open `chrome://extensions`, turn on **Developer mode**, select **Load unpacked** and choose the `dist-chrome` folder. Chrome 116 or newer is required.

## Use it

1. Open the site and select the FlowScribe icon.
2. Select **Start recording**, go through the flow, then **Stop recording**.
3. Check the steps, and select **Replay** to see that they work.
4. Choose a framework and language, then **Generate script**.
5. Select **Download project** and follow its README.

## Known limits

- Not recorded: shortcuts with Ctrl, Cmd or Alt; dragging built on pointer events; closed shadow roots; scrolling inside a container; menus opened by JavaScript that changes a parent element.
- Replay cannot choose files or trigger menus that need a real mouse hover. It says so on the step; the generated scripts can do both.
- Cypress has a single tab and cannot reach into frames from another site. Selenium cannot check network responses.
- The assertion picker does not work inside iframes.

## Privacy

Recordings stay in your browser, unencrypted, as the latest 50 in History. AI keys are encrypted. There is no telemetry. If you use AI, the script goes to the provider you chose; the values you typed are replaced by placeholders unless you turn that off. See the [privacy policy](src/extension/pages/privacy-policy.html).

## Develop

```bash
npm test             # unit tests, on a real recording
npm run test:panel   # panel, replay and AI handling in Chrome
npm run test:e2e     # records a test site, then runs the generated project of every framework
```

`test:e2e` accepts framework names, for example `npm run test:e2e -- playwright cypress`. Selenium needs Java with Maven, and a Python with `selenium` installed (set `SELENIUM_PYTHON`). Each script must pass on the working site and fail on a broken one.

```
src/background/   service worker: recording, replay, generation, settings
src/content/      recorder, locators, replay and overlays inside the page
src/generators/   recorded actions -> steps -> one emitter per framework -> project
src/ai/           prompt, private values, and the check of an AI answer
src/popup/        the panel
test/e2e/         the test site and the browser checks
```

Design rules are in [DESIGN.md](DESIGN.md).

## Support

[GitHub issues](https://github.com/srewoo/FlowScribe/issues) or srewoo@gmail.com. MIT License.
