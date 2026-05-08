const translateButton = document.querySelector("#translate");
const restoreButton = document.querySelector("#restore");
const optionsButton = document.querySelector("#options");
const statusElement = document.querySelector("#status");

translateButton.addEventListener("click", async () => {
  await sendToActiveTab({ type: "DOCS_RU_TRANSLATE_PAGE" });
});

restoreButton.addEventListener("click", async () => {
  await sendToActiveTab({ type: "DOCS_RU_RESTORE_PAGE" });
});

optionsButton.addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

refreshState();

async function refreshState() {
  await sendToActiveTab({ type: "DOCS_RU_GET_STATE" }, false);
}

async function sendToActiveTab(message, showUnsupported = true) {
  setBusy(true);

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      throw new Error("Активная вкладка не найдена.");
    }

    const response = await chrome.tabs.sendMessage(tab.id, message);
    renderState(response);
  } catch (error) {
    if (showUnsupported) {
      renderError(error instanceof Error ? error.message : String(error));
    } else {
      setBusy(false);
    }
  }
}

function renderState(state) {
  setBusy(Boolean(state?.busy));
  statusElement.classList.toggle("error", Boolean(state?.lastError));

  if (state?.lastError) {
    statusElement.textContent = state.lastError;
    return;
  }

  if (state?.busy) {
    statusElement.textContent = `Перевожу: ${state.done || 0}/${state.total || 0}`;
    return;
  }

  if (state?.translated) {
    statusElement.textContent = "Страница переведена. Кодовые блоки не изменялись.";
    return;
  }

  statusElement.textContent = "Готово к работе.";
}

function renderError(message) {
  setBusy(false);
  statusElement.classList.add("error");
  statusElement.textContent = normalizeChromeError(message);
}

function setBusy(isBusy) {
  translateButton.disabled = isBusy;
  restoreButton.disabled = isBusy;
}

function normalizeChromeError(message) {
  if (message.includes("Receiving end does not exist")) {
    return "На этой странице расширение недоступно. Откройте обычную веб-страницу с документацией.";
  }

  return message;
}
