// Estado do Frontend
let ws = null;
let activeDownloads = {};
let downloadHistory = [];
let ytDlpInstalled = false;

// Elementos do DOM
const ytDlpStatusCard = document.getElementById("yt-dlp-status-card");
const ytDlpStatusText = document.getElementById("yt-dlp-status-text");
const updateYtDlpBtn = document.getElementById("update-yt-dlp-btn");

const binaryDownloadBanner = document.getElementById("binary-download-banner");
const downloadBinaryBtn = document.getElementById("download-binary-btn");

const binaryProgressContainer = document.getElementById(
  "binary-progress-container",
);
const binaryProgressPercent = document.getElementById(
  "binary-progress-percent",
);
const binaryProgressFill = document.getElementById("binary-progress-fill");
const binaryProgressDetails = document.getElementById(
  "binary-progress-details",
);

const downloadForm = document.getElementById("download-form");
const videoUrlInput = document.getElementById("video-url");
const outputFolderInput = document.getElementById("output-folder");
const formatSelect = document.getElementById("format-select");
const qualitySelect = document.getElementById("quality-select");
const qualityGroup = document.getElementById("quality-group");
const cookiesSelect = document.getElementById("cookies-select");
const playlistCheckbox = document.getElementById("playlist-checkbox");

const activeDownloadsList = document.getElementById("active-downloads-list");
const historyDownloadsList = document.getElementById("history-downloads-list");
const clearHistoryBtn = document.getElementById("clear-history-btn");
const toastContainer = document.getElementById("toast-container");

const cookieConsentBanner = document.getElementById("cookie-consent-banner");
const acceptCookiesBtn = document.getElementById("accept-cookies-btn");
const copyPixBtn = document.getElementById("copy-pix-btn");

// Inicialização
document.addEventListener("DOMContentLoaded", () => {
  connectWebSocket();
  fetchDefaultFolder();
  fetchConfig();
  checkCookieConsent();
  setupEventListeners();

  // Carregar histórico local
  downloadHistory = loadHistoryFromStorage();
  renderHistory();
});

// Buscar pasta de download padrão da API
async function fetchDefaultFolder() {
  try {
    const res = await fetch("/api/default-folder");
    const data = await res.json();
    if (data.folder) {
      outputFolderInput.value = data.folder;
    }
  } catch (err) {
    console.error("Erro ao obter pasta padrão:", err);
  }
}

// Buscar configurações (Shopee e Pix) da API
async function fetchConfig() {
  try {
    const res = await fetch("/api/config");
    const data = await res.json();

    // Configurar link da Shopee
    if (data.shopeeLink) {
      document.getElementById("shopee-btn").href = data.shopeeLink;
      document.getElementById("shopee-container").style.display = "flex";
    }

    // Configurar dados do Pix
    if (data.pixCode) {
      const pixKeyText = document.getElementById("pix-key-text");
      pixKeyText.textContent = data.pixCode;
      pixKeyText.title = data.pixCode;

      const qrCodeImg = document.getElementById("pix-qr-code");
      qrCodeImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(data.pixCode)}`;

      document.getElementById("pix-container").style.display = "block";
    }
  } catch (err) {
    console.error("Erro ao obter configurações de apoio:", err);
  }
}

// Banner de cookies
function checkCookieConsent() {
  const accepted = localStorage.getItem("cookies_accepted");
  if (!accepted) {
    cookieConsentBanner.style.display = "flex";
  }
}

// Funções de Histórico no LocalStorage
function loadHistoryFromStorage() {
  try {
    const data = localStorage.getItem("yt_dlp_history");
    return data ? JSON.parse(data) : [];
  } catch (err) {
    console.error("Erro ao ler histórico do cache:", err);
    return [];
  }
}

function saveHistoryToStorage(history) {
  try {
    localStorage.setItem("yt_dlp_history", JSON.stringify(history));
  } catch (err) {
    console.error("Erro ao salvar histórico no cache:", err);
  }
}

// Configurar Event Listeners
function setupEventListeners() {
  // Se o formato mudar, mostrar ou ocultar seletor de qualidade de vídeo
  formatSelect.addEventListener("change", () => {
    const isAudio =
      formatSelect.value === "mp3" || formatSelect.value === "m4a";
    if (isAudio) {
      qualityGroup.style.display = "none";
    } else {
      qualityGroup.style.display = "block";
    }
  });

  // Detectar links de playlist automaticamente
  videoUrlInput.addEventListener("input", () => {
    const val = videoUrlInput.value.trim();
    if (val.includes("list=") || val.includes("/playlist")) {
      if (playlistCheckbox && !playlistCheckbox.checked) {
        playlistCheckbox.checked = true;
      }
    }
  });

  // Submissão do formulário de download
  downloadForm.addEventListener("submit", (e) => {
    e.preventDefault();

    if (!ytDlpInstalled) {
      showToast("Por favor, instale o yt-dlp.exe primeiro.", "warning");
      return;
    }

    const url = videoUrlInput.value.trim();
    const folder = outputFolderInput.value.trim();
    const format = formatSelect.value;
    const quality = qualitySelect.value;
    const isPlaylist = playlistCheckbox ? playlistCheckbox.checked : false;

    if (!url) return;

    sendWebSocketMessage({
      type: "start-download",
      url,
      outputFolder: folder,
      format,
      quality,
      cookies: cookiesSelect.value,
      isPlaylist,
    });

    videoUrlInput.value = "";
    showToast("Download solicitado com sucesso!", "success");
  });

  // Botão para baixar yt-dlp.exe
  downloadBinaryBtn.addEventListener("click", () => {
    sendWebSocketMessage({ type: "download-binary" });
  });

  // Botão para atualizar yt-dlp
  updateYtDlpBtn.addEventListener("click", () => {
    sendWebSocketMessage({ type: "update-binary" });
  });

  // Botão para limpar histórico localmente
  clearHistoryBtn.addEventListener("click", () => {
    if (confirm("Deseja realmente limpar o histórico de downloads salvos?")) {
      downloadHistory = [];
      saveHistoryToStorage(downloadHistory);
      renderHistory();
      showToast("Histórico limpo!", "success");
    }
  });

  // Botão de consentimento de cookies
  acceptCookiesBtn.addEventListener("click", () => {
    localStorage.setItem("cookies_accepted", "true");
    cookieConsentBanner.style.display = "none";
  });

  // Botão de copiar chave Pix
  copyPixBtn.addEventListener("click", () => {
    const key = document.getElementById("pix-key-text").textContent;
    if (key) {
      navigator.clipboard
        .writeText(key)
        .then(() => {
          showToast(
            "Chave Pix copiada para a área de transferência!",
            "success",
          );
        })
        .catch(() => {
          showToast("Erro ao copiar chave Pix. Copie manualmente.", "warning");
        });
    }
  });
}

// Conectar ao WebSocket do Servidor
function connectWebSocket() {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  const wsUrl = `${protocol}//${window.location.host}`;

  ws = new WebSocket(wsUrl);

  ws.onopen = () => {
    console.log("Conectado ao WebSocket do servidor.");
    // Reseta estado visual do status card
    ytDlpStatusCard.className = "status-card loading";
    ytDlpStatusText.textContent = "Verificando status do yt-dlp...";
  };

  ws.onclose = () => {
    console.log("Conexão WebSocket fechada. Tentando reconectar...");
    ytDlpStatusCard.className = "status-card missing";
    ytDlpStatusText.textContent = "Sem conexão com o servidor";
    updateYtDlpBtn.style.display = "none";
    setTimeout(connectWebSocket, 3000); // Reconecta em 3 segundos
  };

  ws.onerror = (error) => {
    console.error("Erro no WebSocket:", error);
  };

  ws.onmessage = (event) => {
    try {
      const data = JSON.parse(event.data);
      handleServerMessage(data);
    } catch (err) {
      console.error("Erro ao parsear mensagem do servidor:", err);
    }
  };
}

// Enviar mensagem pelo WebSocket de forma segura
function sendWebSocketMessage(data) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(data));
  } else {
    showToast("Sem conexão com o servidor.", "error");
  }
}

// Processar mensagens recebidas do servidor
function handleServerMessage(data) {
  switch (data.type) {
    case "status":
      updateYtDlpStatus(data.ytDlpExists, data.version);
      break;

    case "binary-download-start":
      binaryDownloadBanner.style.display = "none";
      binaryProgressContainer.style.display = "flex";
      updateBinaryProgress(0, "Iniciando download do yt-dlp.exe...");
      break;

    case "binary-download-progress":
      updateBinaryProgress(
        data.percent,
        `Baixando executável: ${formatBytes(data.downloaded)} de ${formatBytes(data.total)}`,
      );
      break;

    case "binary-download-complete":
      showToast("O yt-dlp.exe foi instalado com sucesso!", "success");
      setTimeout(() => {
        binaryProgressContainer.style.display = "none";
      }, 3000);
      break;

    case "binary-download-error":
      showToast(`Erro ao baixar executável: ${data.error}`, "error");
      binaryProgressContainer.style.display = "none";
      binaryDownloadBanner.style.display = "flex";
      break;

    case "download-list":
      // Atualizar lista inicial
      activeDownloads = {};
      data.active.forEach((d) => {
        activeDownloads[d.id] = d;
      });
      renderActiveDownloads();
      break;

    case "download-start":
      activeDownloads[data.download.id] = data.download;
      renderActiveDownloads();
      break;

    case "download-progress":
      activeDownloads[data.download.id] = data.download;
      updateActiveDownloadUI(data.download);
      break;

    case "download-complete":
      // Mostrar mensagem de conclusão
      if (data.download.status === "Concluído") {
        showToast(`Download concluído: "${data.download.title}"`, "success");

        // Adicionar ao histórico local do LocalStorage
        downloadHistory = loadHistoryFromStorage();
        // Evitar duplicados no histórico local
        downloadHistory = downloadHistory.filter(
          (item) => item.filepath !== data.download.filepath,
        );
        downloadHistory.unshift({
          id: data.download.id,
          url: data.download.url,
          title: data.download.title,
          size: data.download.size,
          filepath: data.download.filepath,
          date: data.download.date || new Date().toLocaleString("pt-BR"),
          status: "Concluído",
        });
        saveHistoryToStorage(downloadHistory);
      } else if (data.download.status === "Cancelado") {
        showToast("Download cancelado pelo usuário.", "warning");
      } else {
        showToast(
          `Download falhou: ${data.download.error || "Erro desconhecido"}`,
          "error",
        );
      }

      // Remover dos ativos e atualizar histórico
      delete activeDownloads[data.downloadId];
      renderActiveDownloads();
      renderHistory();
      break;

    case "update-start":
      showToast(data.message, "warning");
      break;

    case "update-complete":
      showToast(data.message, "success");
      break;

    case "update-error":
      showToast(`Erro ao atualizar yt-dlp: ${data.error}`, "error");
      break;

    case "error":
      showToast(data.message, "error");
      break;
  }
}

// Atualiza o card de status do yt-dlp.exe
function updateYtDlpStatus(exists, version) {
  ytDlpInstalled = exists;

  if (exists) {
    ytDlpStatusCard.className = "status-card active";
    ytDlpStatusText.innerHTML = `yt-dlp ativo <span style="opacity: 0.6; font-size: 0.8em; margin-left: 4px;">(${version || "instalado"})</span>`;
    updateYtDlpBtn.style.display = "inline-flex";
    binaryDownloadBanner.style.display = "none";
  } else {
    ytDlpStatusCard.className = "status-card missing";
    ytDlpStatusText.textContent = "yt-dlp ausente";
    updateYtDlpBtn.style.display = "none";
    binaryDownloadBanner.style.display = "flex";
  }

  // Re-inicializa os ícones do Lucide criados dinamicamente
  lucide.createIcons();
}

// Atualiza progresso do download do yt-dlp.exe
function updateBinaryProgress(percent, text) {
  binaryProgressPercent.textContent = `${percent}%`;
  binaryProgressFill.style.width = `${percent}%`;
  binaryProgressDetails.textContent = text;
}

// Renderiza a lista de downloads ativos
function renderActiveDownloads() {
  const downloads = Object.values(activeDownloads);

  if (downloads.length === 0) {
    activeDownloadsList.innerHTML = `
      <div class="empty-state">
        <i data-lucide="inbox" class="empty-icon"></i>
        <p>Nenhum download em andamento</p>
      </div>
    `;
    lucide.createIcons();
    return;
  }

  activeDownloadsList.innerHTML = "";

  downloads.forEach((d) => {
    const item = document.createElement("div");
    item.className = "download-item";
    item.id = `active-download-${d.id}`;

    // Configurar classes de status para badge
    let statusClass = "";
    if (d.status === "Baixando") statusClass = "downloading";
    if (d.status.includes("FFmpeg") || d.status.includes("Processando"))
      statusClass = "processing";

    item.innerHTML = `
      <div class="download-item-header">
        <div class="download-item-title" title="${d.title}">${d.title}</div>
        <button class="cancel-btn tooltip" data-tooltip="Cancelar Download" onclick="cancelDownload('${d.id}')">
          <i data-lucide="x"></i>
        </button>
      </div>
      
      <div class="progress-bar-bg">
        <div class="progress-bar-fill" style="width: ${d.percent}%"></div>
      </div>
      
      <div class="download-item-meta">
        <div class="download-item-status-badge ${statusClass}">${d.status}</div>
        <div>${d.percent}%</div>
      </div>
      
      <div class="download-item-meta" style="margin-top: -0.4rem; font-size: 0.7rem; opacity: 0.85;">
        <div>${d.speed !== "N/A" ? `Velocidade: <b>${d.speed}</b>` : ""}</div>
        <div>${d.size !== "N/A" ? `Tamanho: <b>${d.size}</b>` : ""} ${d.eta !== "--:--" ? `• ETA: <b>${d.eta}</b>` : ""}</div>
      </div>
    `;

    activeDownloadsList.appendChild(item);
  });

  lucide.createIcons();
}

// Atualiza o progresso de um item de download ativo específico de forma reativa (evita reconstruir todo o DOM)
function updateActiveDownloadUI(d) {
  const item = document.getElementById(`active-download-${d.id}`);
  if (!item) {
    renderActiveDownloads();
    return;
  }

  const titleEl = item.querySelector(".download-item-title");
  const barEl = item.querySelector(".progress-bar-fill");
  const percentEl = item.querySelector(".download-item-meta > div:last-child");
  const badgeEl = item.querySelector(".download-item-status-badge");
  const detailsEl = item.querySelector(".download-item-meta:last-child");

  if (titleEl && titleEl.textContent !== d.title) {
    titleEl.textContent = d.title;
    titleEl.title = d.title;
  }

  if (barEl) barEl.style.width = `${d.percent}%`;
  if (percentEl) percentEl.textContent = `${d.percent}%`;

  if (badgeEl) {
    badgeEl.textContent = d.status;
    badgeEl.className = "download-item-status-badge";
    if (d.status === "Baixando") badgeEl.classList.add("downloading");
    if (d.status.includes("FFmpeg") || d.status.includes("Processando"))
      badgeEl.classList.add("processing");
  }

  if (detailsEl) {
    detailsEl.innerHTML = `
      <div>${d.speed !== "N/A" ? `Velocidade: <b>${d.speed}</b>` : ""}</div>
      <div>${d.size !== "N/A" ? `Tamanho: <b>${d.size}</b>` : ""} ${d.eta !== "--:--" ? `• ETA: <b>${d.eta}</b>` : ""}</div>
    `;
  }
}

// Cancela o download (chamado inline pelo botão onclick do item ativo)
window.cancelDownload = function (id) {
  sendWebSocketMessage({
    type: "cancel-download",
    id: id,
  });
};

// Abre a pasta de arquivos local (chamado inline pelo botão do histórico)
window.openFolder = async function (filepath) {
  try {
    const res = await fetch("/api/open-folder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ filepath }),
    });
    const data = await res.json();
    if (data.error) {
      showToast(data.error, "error");
    }
  } catch (err) {
    showToast("Erro ao solicitar abertura de pasta.", "error");
  }
};

// Renderiza o histórico de downloads
function renderHistory() {
  if (downloadHistory.length === 0) {
    historyDownloadsList.innerHTML = `
      <div class="empty-state">
        <i data-lucide="clock" class="empty-icon"></i>
        <p>Seu histórico de downloads está vazio</p>
      </div>
    `;
    clearHistoryBtn.style.display = "none";
    lucide.createIcons();
    return;
  }

  clearHistoryBtn.style.display = "inline-flex";
  historyDownloadsList.innerHTML = "";

  downloadHistory.forEach((h) => {
    const item = document.createElement("div");
    item.className = "history-item";

    item.innerHTML = `
      <div class="history-info">
        <div class="history-title" title="${h.title}">${h.title}</div>
        <div class="history-meta">
          <span>Data: ${h.date}</span>
          <span>Tamanho: ${h.size}</span>
        </div>
      </div>
      <div class="history-actions">
        <button class="open-folder-btn" onclick="openFolder('${h.filepath.replace(/\\/g, "\\\\")}')">
          <i data-lucide="folder-open"></i> Abrir Arquivo
        </button>
      </div>
    `;

    historyDownloadsList.appendChild(item);
  });

  lucide.createIcons();
}

// Criar Toasts de Notificação
function showToast(message, type = "success") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;

  let iconName = "check-circle";
  if (type === "warning") iconName = "alert-triangle";
  if (type === "error") iconName = "x-circle";

  toast.innerHTML = `
    <i data-lucide="${iconName}" class="toast-icon"></i>
    <div class="toast-content">${message}</div>
  `;

  toastContainer.appendChild(toast);
  lucide.createIcons();

  // Remover após 4 segundos
  setTimeout(() => {
    toast.style.opacity = "0";
    toast.style.transform = "translateY(20px) scale(0.9)";
    setTimeout(() => {
      toast.remove();
    }, 300);
  }, 4000);
}

// Formatar bytes em string legível
function formatBytes(bytes, decimals = 2) {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ["Bytes", "KB", "MB", "GB", "TB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + " " + sizes[i];
}
