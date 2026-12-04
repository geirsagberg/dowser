# Dowser

Open text on a web page at its source in your editor. Works with any framework that renders text from source, such as React or Razor. Firefox, Zen and Chromium browsers on macOS.

Hold **Option** to highlight the text under the pointer, and **Option-click** to open it in the editor. To open only part of the text, mark it first, then Option-click the marked text. On a site that is not set up, the first Option-click asks for the site's source folder. Choose **Not on this site** to keep the browser's normal Option-click there.

## Install

Needs [Bun](https://bun.sh).

```sh
git clone https://github.com/geirsagberg/dowser
cd dowser
bun run setup
```

This registers the native messaging host that searches the files and opens the editor, in every supported browser you have. The host runs from the clone, so keep the folder.

In Firefox or Zen, it also opens the latest signed extension. Confirm the install in the browser.

In Chrome, Brave, Edge, Vivaldi, Opera, Arc or Helium, open the extensions page, turn on developer mode, choose **Load unpacked** and pick the `extension` folder in the clone.

When the host is missing or out of date, the extension's settings show how to install it.

To update, run `git pull` and `bun run setup` again. In a Chromium browser, also click the reload button on Dowser in the extensions page.

Option-click text on a site to set it up, or click the Dowser toolbar button to open the settings with a row ready for the current site. Pick the folder with the site's source and the editor to open. The editor command runs in your login shell.

## How it finds the text

The extension sends the text, the marked part and clues from the page to the host. The host searches the repository's files that git does not ignore, without using AI:

1. Look for the marked words, or all the text when nothing is marked, matching whitespace the way the browser collapses it, and common HTML entities.
2. If several places match, add surrounding words until one is left.
3. Prefer matches between tags or quotes over matches inside code.
4. Then prefer the match with the element's markup just before it and the page's nearby text in the same file.

If several matches are still left, and the on-device Apple Intelligence model is available, it picks one. A model's pick is a guess, and the message says so. `bun run setup` builds this part from `host/choose.swift` when Xcode is installed.

In a monorepo, pick the app's folder rather than the repository root, so other apps are not searched.

Tests are never picked. If it can't choose a match, it lists the candidates.

## Development

```sh
bun install
bun run setup
```

Run `bun run zen`, `bun run firefox` or `bun run chrome` to start the browser with the extension loaded. It reloads when you change a file. The browser uses its own profile in `.profiles/`, so your sites and settings stay between runs and your normal profile is never touched.

## Releasing

Run the Release workflow in GitHub Actions and pick patch, minor or major. It raises the version in `extension/manifest.json`, signs it with Mozilla as an unlisted extension, commits and tags the version, pushes, and publishes `dowser.xpi` as a GitHub release. It reads the Mozilla API keys from the `WEB_EXT_API_KEY` and `WEB_EXT_API_SECRET` repository secrets. Create the keys at addons.mozilla.org under Developer Hub → Manage API Keys.

To release from your machine instead, put the keys in `.env` in the main checkout and run `bun run release`, or `bun run release minor` or `major`. Worktrees read `.env` from the main checkout.
