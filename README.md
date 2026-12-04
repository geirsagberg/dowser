# Retext

Open text on a web page at its source in your editor. Works with any framework that renders text from source, such as React or Razor. Firefox and Zen on macOS only for now.

Hold **Option** to highlight the text under the pointer, and **Option-click** to open it in the editor. To open only part of the text, mark it first, then Option-click the marked text. On a site that is not set up, the first Option-click asks for the site's source folder. Choose **Not on this site** to keep the browser's normal Option-click there.

## Setup

```sh
npm install
npm run install-host
```

This registers the native messaging host that searches the files and opens the editor.

Load the extension in Firefox or Zen from `about:debugging` → This Firefox → Load Temporary Add-on, and pick `extension/manifest.json`. It stays loaded until the browser restarts. Or run `npm run zen` to start Zen with a fresh profile.

To keep the extension installed after a restart, sign it with Mozilla as an unlisted extension. Create API keys at addons.mozilla.org under Developer Hub → Manage API Keys, and put them in `.env` in the main checkout. Worktrees read it from there:

```sh
WEB_EXT_API_KEY=…
WEB_EXT_API_SECRET=…
```

Then run `npm run release`, or `npm run release minor` or `major`. It raises the version in `extension/manifest.json` and signs it. Install the signed `.xpi` from `dist/` through `about:addons` → gear icon → Install Add-on From File.

Option-click text on a site to set it up, or click the Retext toolbar button to open the settings with a row ready for the current site. Pick the folder with the site's source and the editor to open. The editor command runs in your login shell.

## How it finds the text

The extension sends the text, the marked part and clues from the page to the host. The host searches the repository's tracked files without using AI:

1. Look for the marked words, or all the text when nothing is marked, matching whitespace the way the browser collapses it, and common HTML entities.
2. If several places match, add surrounding words until one is left.
3. Prefer matches between tags or quotes over matches inside code.
4. Then prefer the match with the element's markup just before it and the page's nearby text in the same file.

If several matches are still left, and the on-device Apple Intelligence model is available, it picks one. A model's pick is a guess, and the message says so. `npm run install-host` builds this part from `host/choose.swift` when Xcode is installed.

In a monorepo, pick the app's folder rather than the repository root, so other apps are not searched.

Tests are never picked. If it can't choose a match, it lists the candidates.
