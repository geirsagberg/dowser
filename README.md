# Retext

Edit text on a web page and write the change back to the source file in your local checkout. Works with any framework that renders text from source, such as React or Razor. Firefox and Zen on macOS only for now.

- **Option-click** text to edit it. Enter saves, Escape cancels.
- **Option-Shift-click** text to open it in the editor without changing it.

After a save or a lookup, the editor opens at the text. On sites that are not set up, Option-click keeps its normal behavior.

## Setup

```sh
npm install
npm run install-host
```

This registers the native messaging host that searches and writes files.

Load the extension in Firefox or Zen from `about:debugging` → This Firefox → Load Temporary Add-on, and pick `extension/manifest.json`. It stays loaded until the browser restarts. Or run `npm run zen` to start Zen with a fresh profile.

To keep the extension installed after a restart, sign it with Mozilla as an unlisted extension. Create API keys at addons.mozilla.org under Developer Hub → Manage API Keys, then run:

```sh
WEB_EXT_API_KEY=… WEB_EXT_API_SECRET=… npm run sign
```

Install the signed `.xpi` from `dist/` through `about:addons` → gear icon → Install Add-on From File. Raise `version` in `extension/manifest.json` before signing a new version.

Click the Retext toolbar button to open the settings, with a row ready for the current site. Pick the folder with the site's source and the editor to open. The editor command runs in your login shell.

## How it finds the text

The extension sends the old text, the new text and clues from the page to the host. The host searches the repository's tracked files without using AI:

1. Look for the changed words, matching whitespace the way the browser collapses it, and common HTML entities.
2. If several places match, add surrounding words until one is left.
3. Prefer matches between tags or quotes over matches inside code.
4. Then prefer the match with the element's markup just before it and the page's nearby text in the same file.

If several matches are still left, and the on-device Apple Intelligence model is available, it picks one. A model's pick is a guess, so the editor opens there but nothing is saved. `npm run install-host` builds this part from `host/choose.swift` when Xcode is installed.

In a monorepo, pick the app's folder rather than the repository root, so other apps are not searched.

Tests are never edited, but the result lists tests that contain the same text. If it can't choose a match, or the new text needs escaping, it shows the candidates and writes nothing.
