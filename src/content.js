const SKIP_TAGS = new Set([
  "SCRIPT",
  "STYLE",
  "NOSCRIPT",
  "TEMPLATE",
  "TEXTAREA",
  "INPUT",
  "SELECT",
  "OPTION",
  "BUTTON",
  "PRE",
  "CODE",
  "KBD",
  "SAMP",
  "SVG",
  "MATH"
]);

const MAX_TEXT_LENGTH = 1800;
const BATCH_SIZE = 20;

const originalText = new WeakMap();
const translatedNodes = new Set();
const translationCache = new Map();

let state = {
  busy: false,
  translated: false,
  lastError: "",
  total: 0,
  done: 0
};

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "DOCS_RU_TRANSLATE_PAGE") {
    translatePage().then(sendResponse);
    return true;
  }

  if (message?.type === "DOCS_RU_RESTORE_PAGE") {
    restorePage();
    sendResponse(getState());
    return false;
  }

  if (message?.type === "DOCS_RU_GET_STATE") {
    sendResponse(getState());
    return false;
  }

  return false;
});

initAutoTranslate();

async function initAutoTranslate() {
  const settings = await getSettings();
  if (!settings.autoTranslate || !isLikelyDocumentationPage()) {
    return;
  }

  window.setTimeout(() => {
    translatePage();
  }, 600);
}

async function translatePage() {
  if (state.busy) {
    return getState();
  }

  state = {
    busy: true,
    translated: state.translated,
    lastError: "",
    total: 0,
    done: 0
  };

  try {
    const settings = await getSettings();
    const candidates = collectTextNodes();
    const codeCommentSegments = settings.translateCodeComments ? collectCodeCommentSegments() : [];
    const uniqueTexts = uniqueCandidateTexts(candidates, codeCommentSegments);
    state.total = uniqueTexts.length;

    for (let index = 0; index < uniqueTexts.length; index += BATCH_SIZE) {
      const batch = uniqueTexts.slice(index, index + BATCH_SIZE);
      const pending = batch.filter((text) => !translationCache.has(text));

      if (pending.length > 0) {
        const response = await chrome.runtime.sendMessage({
          type: "DOCS_RU_TRANSLATE_BATCH",
          texts: pending
        });

        if (!response?.ok) {
          throw new Error(response?.error || "Translation failed.");
        }

        for (const [source, translated] of Object.entries(response.translations)) {
          translationCache.set(source, translated);
        }
      }

      state.done = Math.min(uniqueTexts.length, index + batch.length);
    }

    applyTranslations(candidates);
    applyCodeCommentTranslations(codeCommentSegments);
    state.busy = false;
    state.translated = true;
    return getState();
  } catch (error) {
    state.busy = false;
    state.lastError = error instanceof Error ? error.message : String(error);
    return getState();
  }
}

function restorePage() {
  for (const node of translatedNodes) {
    const original = originalText.get(node);
    if (original !== undefined) {
      if (node.nodeType === Node.TEXT_NODE) {
        node.nodeValue = original;
      } else {
        node.textContent = original;
      }
    }
  }

  translatedNodes.clear();
  state = {
    busy: false,
    translated: false,
    lastError: "",
    total: 0,
    done: 0
  };
}

function collectTextNodes() {
  const root = document.querySelector("main, article, [role='main'], .markdown-body, .theme-doc-markdown, .docs-content") || document.body;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!isTranslatableTextNode(node)) {
        return NodeFilter.FILTER_REJECT;
      }

      return NodeFilter.FILTER_ACCEPT;
    }
  });

  const nodes = [];
  while (walker.nextNode()) {
    nodes.push(walker.currentNode);
  }

  return nodes;
}

function uniqueCandidateTexts(nodes, codeCommentSegments = []) {
  const seen = new Set();
  const texts = [];

  for (const node of nodes) {
    const source = cleanSourceText(node.nodeValue);
    if (!source || seen.has(source)) {
      continue;
    }

    seen.add(source);
    texts.push(source);
  }

  for (const segment of codeCommentSegments) {
    for (const source of segment.sources) {
      if (!source || seen.has(source)) {
        continue;
      }

      seen.add(source);
      texts.push(source);
    }
  }

  return texts;
}

function applyTranslations(nodes) {
  for (const node of nodes) {
    const current = node.nodeValue;
    const source = cleanSourceText(current);
    const translated = translationCache.get(source);

    if (!translated || !source) {
      continue;
    }

    if (!originalText.has(node)) {
      originalText.set(node, current);
    }

    node.nodeValue = rebuildWhitespace(current, translated);
    translatedNodes.add(node);
  }
}

function collectCodeCommentSegments() {
  const segments = [];
  const roots = new Set();

  for (const element of document.querySelectorAll("pre")) {
    roots.add(element.querySelector("code") || element);
  }

  for (const root of roots) {
    for (const comment of root.querySelectorAll(".token.comment, .hljs-comment, .pl-c, .c1, .cm-comment")) {
      const parsed = parseCommentText(comment.textContent);
      if (!parsed) {
        continue;
      }

      segments.push({
        kind: "commentElement",
        node: comment,
        sources: [parsed.source],
        rebuild(translations) {
          return parsed.rebuild(translations.get(parsed.source) || parsed.source);
        }
      });
    }

    if (root.children.length === 0) {
      const lines = root.textContent.split("\n");
      const replacements = [];

      lines.forEach((line, index) => {
        const parsed = parseCommentText(line);
        if (parsed && isStandaloneComment(line)) {
          replacements.push({ index, parsed });
        }
      });

      if (replacements.length > 0) {
        segments.push({
          kind: "plainCodeBlock",
          node: root,
          sources: replacements.map((replacement) => replacement.parsed.source),
          rebuild(translations) {
            const nextLines = [...lines];
            for (const replacement of replacements) {
              const translated = translations.get(replacement.parsed.source) || replacement.parsed.source;
              nextLines[replacement.index] = replacement.parsed.rebuild(translated);
            }
            return nextLines.join("\n");
          }
        });
      }
    }
  }

  return segments;
}

function applyCodeCommentTranslations(segments) {
  const translations = new Map(translationCache);

  for (const segment of segments) {
    const nextText = segment.rebuild(translations);
    if (!nextText || nextText === segment.node.textContent) {
      continue;
    }

    if (!originalText.has(segment.node)) {
      originalText.set(segment.node, segment.node.textContent);
    }

    segment.node.textContent = nextText;
    translatedNodes.add(segment.node);
  }
}

function isTranslatableTextNode(node) {
  const text = cleanSourceText(node.nodeValue);

  if (!text || text.length > MAX_TEXT_LENGTH || !/[A-Za-z]/.test(text)) {
    return false;
  }

  if (looksLikeCodeOrIdentifier(text)) {
    return false;
  }

  const parent = node.parentElement;
  if (!parent || shouldSkipElement(parent) || !isVisible(parent)) {
    return false;
  }

  return true;
}

function shouldSkipElement(element) {
  for (let current = element; current && current !== document.body; current = current.parentElement) {
    if (SKIP_TAGS.has(current.tagName)) {
      return true;
    }

    if (
      current.isContentEditable ||
      current.classList.contains("notranslate") ||
      current.closest("[translate='no'], [data-docs-ru-ignore]")
    ) {
      return true;
    }
  }

  return false;
}

function isVisible(element) {
  const style = window.getComputedStyle(element);
  return style.display !== "none" && style.visibility !== "hidden" && style.opacity !== "0";
}

function cleanSourceText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function rebuildWhitespace(original, translated) {
  const leading = original.match(/^\s*/)?.[0] || "";
  const trailing = original.match(/\s*$/)?.[0] || "";
  return `${leading}${translated}${trailing}`;
}

function looksLikeCodeOrIdentifier(text) {
  const trimmed = text.trim();

  if (/^(https?:\/\/|www\.|\/[\w./-]+)$/.test(trimmed)) {
    return true;
  }

  if (/^[\w.$:/#-]+$/.test(trimmed) && !/\s/.test(trimmed)) {
    return true;
  }

  const codePunctuation = (trimmed.match(/[{}()[\];=<>`|]/g) || []).length;
  const words = (trimmed.match(/[A-Za-zА-Яа-я]+/g) || []).length;

  return codePunctuation >= 3 && codePunctuation > words;
}

function parseCommentText(value) {
  const text = String(value || "");
  const trimmed = text.trim();

  if (!trimmed || trimmed.length > MAX_TEXT_LENGTH || !/[A-Za-z]/.test(trimmed)) {
    return null;
  }

  if (/^#!\//.test(trimmed)) {
    return null;
  }

  const patterns = [
    {
      regex: /^(\s*\/\/\s+)(.+?)(\s*)$/,
      rebuild: (match, translated) => `${match[1]}${translated}${match[3]}`
    },
    {
      regex: /^(\s*#\s+)(.+?)(\s*)$/,
      rebuild: (match, translated) => `${match[1]}${translated}${match[3]}`
    },
    {
      regex: /^(\s*--\s+)(.+?)(\s*)$/,
      rebuild: (match, translated) => `${match[1]}${translated}${match[3]}`
    },
    {
      regex: /^(\s*\/\*\s?)(.+?)(\s?\*\/\s*)$/,
      rebuild: (match, translated) => `${match[1]}${translated}${match[3]}`
    },
    {
      regex: /^(\s*\*\s?)(.+?)(\s*)$/,
      rebuild: (match, translated) => `${match[1]}${translated}${match[3]}`
    },
    {
      regex: /^(\s*<!--\s?)(.+?)(\s?-->\s*)$/,
      rebuild: (match, translated) => `${match[1]}${translated}${match[3]}`
    }
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern.regex);
    if (!match) {
      continue;
    }

    const source = cleanSourceText(match[2]);
    if (!source || /^@\w+/.test(source) || looksLikeCodeOrIdentifier(source)) {
      return null;
    }

    return {
      source,
      rebuild(translated) {
        return pattern.rebuild(match, translated);
      }
    };
  }

  return null;
}

function isStandaloneComment(line) {
  return /^\s*(\/\/|#|--|\/\*|\*|<!--)/.test(line);
}

function isLikelyDocumentationPage() {
  const host = location.hostname.toLowerCase();
  const path = location.pathname.toLowerCase();
  const docHints = [
    "docs",
    "documentation",
    "guide",
    "learn",
    "manual",
    "reference",
    "api",
    "handbook",
    "tutorial"
  ];

  if (host === "github.com" && document.querySelector(".markdown-body")) {
    return true;
  }

  return docHints.some((hint) => host.includes(hint) || path.includes(hint));
}

async function getSettings() {
  return chrome.runtime.sendMessage({ type: "DOCS_RU_GET_SETTINGS" });
}

function getState() {
  return { ...state };
}
