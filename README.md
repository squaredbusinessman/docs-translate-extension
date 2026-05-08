# Docs RU Translator

Free browser extension for translating technical documentation pages from English to Russian while keeping code examples intact.

The first version is intentionally simple: it works as a Manifest V3 extension, sends visible documentation text to a free translation API, skips code blocks and inline code, and can restore the original page text without reloading.

## What it does

- Translates visible text on documentation pages to Russian.
- Works on ordinary docs sites and GitHub Markdown pages.
- Skips `pre`, `code`, `kbd`, `samp`, form fields, scripts, styles, SVG, and `translate="no"` areas.
- Translates safe code comments inside code blocks when they are exposed as syntax-highlight comment tokens or standalone comment lines.
- Preserves original text in memory so the page can be restored.
- Uses DeepL API Free by default.
- Supports Microsoft Translator Free Tier and LibreTranslate-compatible endpoints.
- Supports a DeepL glossary id for stable technical terminology.
- Uses a small Russian technical glossary correction pass for common mistranslations.
- Stores settings in browser local storage, so API keys stay on the current device.

## Free translation backends

The default provider is DeepL API Free:

- Internet API, no local server required.
- 500,000 translated characters per month on the free plan.
- Good EN to RU quality for technical prose.
- Glossaries can lock terms such as hook, callback, promise, middleware, runtime, pipeline, and commit.

Microsoft Translator Free Tier is also supported and gives a larger free monthly character allowance, but DeepL is the default because terminology and phrasing are usually better for developer documentation.

LibreTranslate-compatible endpoints are available as a fallback. A local free server can be started with:

```bash
docker run -it -p 5000:5000 libretranslate/libretranslate
```

Then select LibreTranslate-compatible in extension settings and keep this endpoint:

```text
http://localhost:5000/translate
```

You can also use another compatible endpoint and API key if you have one.

## Install in Chrome or Edge

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Click Load unpacked.
4. Select this project folder.
5. Open any documentation page and click the extension icon.

## Install in Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click Load Temporary Add-on.
3. Select `manifest.json`.

## Current limitation

The extension translates only safe-looking code comments. It intentionally does not translate inline fragments that might be strings, templates, shell commands, regular expressions, or code-like identifiers. Broader comment translation should be implemented with language-aware parsers.
