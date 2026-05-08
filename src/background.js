const DEFAULT_SETTINGS = {
  provider: "deepl",
  endpoint: "http://localhost:5000/translate",
  apiKey: "",
  region: "",
  glossaryId: "",
  sourceLanguage: "en",
  targetLanguage: "ru",
  autoTranslate: false,
  technicalGlossary: true,
  translateCodeComments: true,
  requestDelayMs: 120
};

const MENU_TRANSLATE = "docs-ru-translate-page";
const MENU_RESTORE = "docs-ru-restore-page";

chrome.runtime.onInstalled.addListener(async () => {
  await ensureDefaultSettings();

  chrome.contextMenus.create({
    id: MENU_TRANSLATE,
    title: "Перевести документацию на русский",
    contexts: ["page", "selection"]
  });

  chrome.contextMenus.create({
    id: MENU_RESTORE,
    title: "Вернуть оригинальный текст",
    contexts: ["page"]
  });
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id) {
    return;
  }

  if (info.menuItemId === MENU_TRANSLATE) {
    chrome.tabs.sendMessage(tab.id, { type: "DOCS_RU_TRANSLATE_PAGE" });
  }

  if (info.menuItemId === MENU_RESTORE) {
    chrome.tabs.sendMessage(tab.id, { type: "DOCS_RU_RESTORE_PAGE" });
  }
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command !== "translate-page") {
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) {
    chrome.tabs.sendMessage(tab.id, { type: "DOCS_RU_TRANSLATE_PAGE" });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "DOCS_RU_GET_SETTINGS") {
    getSettings().then(sendResponse);
    return true;
  }

  if (message?.type === "DOCS_RU_SAVE_SETTINGS") {
    saveSettings(message.settings).then(sendResponse);
    return true;
  }

  if (message?.type === "DOCS_RU_TRANSLATE_BATCH") {
    translateBatch(message.texts).then(
      (translations) => sendResponse({ ok: true, translations }),
      (error) => sendResponse({ ok: false, error: normalizeError(error) })
    );
    return true;
  }

  if (message?.type === "DOCS_RU_GET_TAB_STATE") {
    if (!sender.tab?.id) {
      sendResponse({ ok: false, error: "No sender tab." });
      return false;
    }
  }

  return false;
});

async function ensureDefaultSettings() {
  const stored = await chrome.storage.local.get(Object.keys(DEFAULT_SETTINGS));
  const missing = {};

  for (const [key, value] of Object.entries(DEFAULT_SETTINGS)) {
    if (stored[key] === undefined) {
      missing[key] = value;
    }
  }

  if (Object.keys(missing).length > 0) {
    await chrome.storage.local.set(missing);
  }
}

async function getSettings() {
  const stored = await chrome.storage.local.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...stored };
}

async function saveSettings(settings) {
  const sanitized = {
    provider: sanitizeProvider(settings.provider),
    endpoint: String(settings.endpoint || "").trim(),
    apiKey: String(settings.apiKey || "").trim(),
    region: String(settings.region || "").trim(),
    glossaryId: String(settings.glossaryId || "").trim(),
    sourceLanguage: String(settings.sourceLanguage || DEFAULT_SETTINGS.sourceLanguage).trim() || "en",
    targetLanguage: String(settings.targetLanguage || DEFAULT_SETTINGS.targetLanguage).trim() || "ru",
    autoTranslate: Boolean(settings.autoTranslate),
    technicalGlossary: Boolean(settings.technicalGlossary),
    translateCodeComments: Boolean(settings.translateCodeComments),
    requestDelayMs: clamp(Number(settings.requestDelayMs), 0, 2000, DEFAULT_SETTINGS.requestDelayMs)
  };

  await chrome.storage.local.set(sanitized);
  return { ok: true, settings: sanitized };
}

async function translateBatch(texts) {
  const settings = await getSettings();
  const uniqueTexts = Array.from(new Set((texts || []).filter(Boolean)));
  const translations = {};

  if (settings.provider === "libretranslate" && !settings.endpoint) {
    throw new Error("Укажите LibreTranslate-совместимый endpoint в настройках расширения.");
  }

  if ((settings.provider === "deepl" || settings.provider === "microsoft") && !settings.apiKey) {
    throw new Error("Укажите бесплатный API key выбранного сервиса в настройках расширения.");
  }

  for (const text of uniqueTexts) {
    const translated = await translateText(text, settings);
    translations[text] = settings.technicalGlossary
      ? applyRussianTechnicalGlossary(translated)
      : translated;

    if (settings.requestDelayMs > 0) {
      await delay(settings.requestDelayMs);
    }
  }

  return translations;
}

async function translateText(text, settings) {
  if (settings.provider === "deepl") {
    return translateWithDeepL(text, settings);
  }

  if (settings.provider === "microsoft") {
    return translateWithMicrosoft(text, settings);
  }

  return translateWithLibreTranslate(text, settings);
}

async function translateWithDeepL(text, settings) {
  const body = new URLSearchParams({
    text,
    source_lang: settings.sourceLanguage.toUpperCase(),
    target_lang: settings.targetLanguage.toUpperCase(),
    preserve_formatting: "1"
  });

  if (settings.glossaryId) {
    body.set("glossary_id", settings.glossaryId);
  }

  const response = await fetch("https://api-free.deepl.com/v2/translate", {
    method: "POST",
    headers: {
      "Authorization": `DeepL-Auth-Key ${settings.apiKey}`,
      "Content-Type": "application/x-www-form-urlencoded"
    },
    body
  });

  if (!response.ok) {
    throw new Error(`DeepL returned ${response.status}.`);
  }

  const payload = await response.json();
  const translated = payload?.translations?.[0]?.text;
  if (typeof translated !== "string") {
    throw new Error("DeepL response does not include translated text.");
  }

  return translated;
}

async function translateWithMicrosoft(text, settings) {
  const url = new URL("https://api.cognitive.microsofttranslator.com/translate");
  url.searchParams.set("api-version", "3.0");
  url.searchParams.set("from", settings.sourceLanguage);
  url.searchParams.set("to", settings.targetLanguage);

  const headers = {
    "Content-Type": "application/json",
    "Ocp-Apim-Subscription-Key": settings.apiKey
  };

  if (settings.region) {
    headers["Ocp-Apim-Subscription-Region"] = settings.region;
  }

  const response = await fetch(url.toString(), {
    method: "POST",
    headers,
    body: JSON.stringify([{ Text: text }])
  });

  if (!response.ok) {
    throw new Error(`Microsoft Translator returned ${response.status}.`);
  }

  const payload = await response.json();
  const translated = payload?.[0]?.translations?.[0]?.text;
  if (typeof translated !== "string") {
    throw new Error("Microsoft Translator response does not include translated text.");
  }

  return translated;
}

async function translateWithLibreTranslate(text, settings) {
  const body = {
    q: text,
    source: settings.sourceLanguage,
    target: settings.targetLanguage,
    format: "text"
  };

  if (settings.apiKey) {
    body.api_key = settings.apiKey;
  }

  const response = await fetch(settings.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    throw new Error(`Translation service returned ${response.status}.`);
  }

  const payload = await response.json();
  if (typeof payload.translatedText !== "string") {
    throw new Error("Translation service response does not include translatedText.");
  }

  return payload.translatedText;
}

function sanitizeProvider(provider) {
  const value = String(provider || DEFAULT_SETTINGS.provider);
  return ["deepl", "microsoft", "libretranslate"].includes(value)
    ? value
    : DEFAULT_SETTINGS.provider;
}

function applyRussianTechnicalGlossary(text) {
  return text
    .replace(/\bкрючок\b/gi, "хук")
    .replace(/\bкрючки\b/gi, "хуки")
    .replace(/\bкрючка\b/gi, "хука")
    .replace(/\bобратный вызов\b/gi, "колбэк")
    .replace(/\bобратные вызовы\b/gi, "колбэки")
    .replace(/\bобещание\b/gi, "промис")
    .replace(/\bобещания\b/gi, "промисы")
    .replace(/\bпромежуточное ПО\b/gi, "middleware")
    .replace(/\bвремя выполнения\b/gi, "рантайм")
    .replace(/\bконвейер\b/gi, "пайплайн")
    .replace(/\bфиксация\b/gi, "коммит")
    .replace(/\bфиксации\b/gi, "коммиты")
    .replace(/\bветвь\b/gi, "ветка")
    .replace(/\bветви\b/gi, "ветки");
}

function clamp(value, min, max, fallback) {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeError(error) {
  return error instanceof Error ? error.message : String(error);
}
