const form = document.querySelector("#settings");
const statusElement = document.querySelector("#status");

const fields = {
  provider: document.querySelector("#provider"),
  endpoint: document.querySelector("#endpoint"),
  apiKey: document.querySelector("#apiKey"),
  region: document.querySelector("#region"),
  glossaryId: document.querySelector("#glossaryId"),
  sourceLanguage: document.querySelector("#sourceLanguage"),
  targetLanguage: document.querySelector("#targetLanguage"),
  requestDelayMs: document.querySelector("#requestDelayMs"),
  autoTranslate: document.querySelector("#autoTranslate"),
  technicalGlossary: document.querySelector("#technicalGlossary"),
  translateCodeComments: document.querySelector("#translateCodeComments")
};

loadSettings();

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const response = await chrome.runtime.sendMessage({
    type: "DOCS_RU_SAVE_SETTINGS",
    settings: readForm()
  });

  if (response?.ok) {
    writeForm(response.settings);
    statusElement.textContent = "Настройки сохранены.";
  } else {
    statusElement.textContent = response?.error || "Не удалось сохранить настройки.";
  }
});

fields.provider.addEventListener("change", updateProviderVisibility);

async function loadSettings() {
  const settings = await chrome.runtime.sendMessage({ type: "DOCS_RU_GET_SETTINGS" });
  writeForm(settings);
}

function readForm() {
  return {
    provider: fields.provider.value,
    endpoint: fields.endpoint.value,
    apiKey: fields.apiKey.value,
    region: fields.region.value,
    glossaryId: fields.glossaryId.value,
    sourceLanguage: fields.sourceLanguage.value,
    targetLanguage: fields.targetLanguage.value,
    requestDelayMs: fields.requestDelayMs.value,
    autoTranslate: fields.autoTranslate.checked,
    technicalGlossary: fields.technicalGlossary.checked,
    translateCodeComments: fields.translateCodeComments.checked
  };
}

function writeForm(settings) {
  fields.provider.value = settings.provider || "deepl";
  fields.endpoint.value = settings.endpoint || "";
  fields.apiKey.value = settings.apiKey || "";
  fields.region.value = settings.region || "";
  fields.glossaryId.value = settings.glossaryId || "";
  fields.sourceLanguage.value = settings.sourceLanguage || "en";
  fields.targetLanguage.value = settings.targetLanguage || "ru";
  fields.requestDelayMs.value = settings.requestDelayMs ?? 120;
  fields.autoTranslate.checked = Boolean(settings.autoTranslate);
  fields.technicalGlossary.checked = Boolean(settings.technicalGlossary);
  fields.translateCodeComments.checked = settings.translateCodeComments !== false;
  updateProviderVisibility();
}

function updateProviderVisibility() {
  const provider = fields.provider.value;
  setFieldVisibility(fields.endpoint, provider === "libretranslate");
  setFieldVisibility(fields.region, provider === "microsoft");
  setFieldVisibility(fields.glossaryId, provider === "deepl");
}

function setFieldVisibility(field, isVisible) {
  field.closest("label").hidden = !isVisible;
}
