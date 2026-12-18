import {
  checkWebGPUSupport,
  EDGE_MODELS,
  getLoadedModelId,
  getLoadedModelKey,
  loadEdgeModel,
  runEdgeCompletion,
} from '/webgpu-engine.js';

const storageKey = 'sintonia_tokens_v1';

let tokens = (() => {
  try {
    return (
      JSON.parse(localStorage.getItem(storageKey) || 'null') || {
        accessToken: null,
        bindToken: null,
        deviceHandle: null,
      }
    );
  } catch {
    return { accessToken: null, bindToken: null, deviceHandle: null };
  }
})();

let pairingSession = { pairingSessionId: null, pairingSecret: null };
let lastKnownRdwfState = 'IDLE';
let currentPlaybackSec = 0;
let aiEngineMode = 'server';
let deviceWs = null;
let registering = false;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function authHeaders(extra = {}) {
  return {
    Authorization: `Bearer ${tokens.accessToken || ''}`,
    'X-Bind-Token': tokens.bindToken || '',
    ...extra,
  };
}

const phoneStatusPill = document.getElementById('phoneStatusPill');
const viewPairing = document.getElementById('viewPairing');
const viewApp = document.getElementById('viewApp');
const bottomTabs = document.getElementById('bottomTabs');

const btnConnectNow = document.getElementById('btnConnectNow');
const pairingErrorCard = document.getElementById('pairingErrorCard');
const pendingPairingCard = document.getElementById('pendingPairingCard');
const phonePairingCode = document.getElementById('phonePairingCode');

const vodRemoteBar = document.getElementById('vodRemoteBar');
const vodRemoteTitle = document.getElementById('vodRemoteTitle');
const vodRemoteKicker = document.getElementById('vodRemoteKicker');
const liveProgramLabel = document.getElementById('liveProgramLabel');
const btnPhoneReturnToLive = document.getElementById('btnPhoneReturnToLive');

const liveSceneLabel = document.getElementById('liveSceneLabel');
const liveTimeBadge = document.getElementById('liveTimeBadge');

const aiEngineModeSelect = document.getElementById('aiEngineMode');
const edgeControlsCard = document.getElementById('edgeControlsCard');
const edgeModelSelect = document.getElementById('edgeModelSelect');
const btnLoadEdgeModel = document.getElementById('btnLoadEdgeModel');
const edgeStatusText = document.getElementById('edgeStatusText');
const edgeInsecureHint = document.getElementById('edgeInsecureHint');

const tabCatchup = document.getElementById('tabCatchup');
const tabAsk = document.getElementById('tabAsk');
const tabPrivacy = document.getElementById('tabPrivacy');

const btnCatchup = document.getElementById('btnCatchup');
const catchupSkeleton = document.getElementById('catchupSkeleton');
const catchupError = document.getElementById('catchupError');
const catchupResult = document.getElementById('catchupResult');
const catchupTimeRef = document.getElementById('catchupTimeRef');
const catchupSummary = document.getElementById('catchupSummary');
const catchupTopics = document.getElementById('catchupTopics');
const catchupMomentsList = document.getElementById('catchupMomentsList');
const catchupMomentsCard = document.getElementById('catchupMomentsCard');
const catchupRecsList = document.getElementById('catchupRecsList');
const catchupRecsCard = document.getElementById('catchupRecsCard');
const catchupUpNextCard = document.getElementById('catchupUpNextCard');
const catchupUpNextWhen = document.getElementById('catchupUpNextWhen');
const catchupUpNextTitle = document.getElementById('catchupUpNextTitle');
const catchupUpNextSynopsis = document.getElementById('catchupUpNextSynopsis');
const btnSpeakCatchup = document.getElementById('btnSpeakCatchup');

const chatLog = document.getElementById('chatLog');
const chatForm = document.getElementById('chatForm');
const chatInput = document.getElementById('chatInput');

const chkCaptions = document.getElementById('chkCaptions');
const chkHistory = document.getElementById('chkHistory');
const chkRag = document.getElementById('chkRag');
const btnRevokeDevice = document.getElementById('btnRevokeDevice');

let lastPrivacySnapshot = {
  allowCaptionsContext: true,
  allowHistoryRecommendations: true,
  allowBroadcasterRAG: true,
};

function saveTokens(next) {
  tokens = {
    accessToken: next?.accessToken || null,
    bindToken: next?.bindToken || null,
    deviceHandle: next?.deviceHandle || null,
  };
  localStorage.setItem(storageKey, JSON.stringify(tokens));
}

function formatSec(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

function speakPtBr(text) {
  if (!('speechSynthesis' in window) || !text) return;
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = 'pt-BR';
  utter.rate = 1.05;
  window.speechSynthesis.speak(utter);
}

function switchTab(tabName) {
  tabCatchup.classList.toggle('hidden', tabName !== 'catchup');
  tabAsk.classList.toggle('hidden', tabName !== 'ask');
  tabPrivacy.classList.toggle('hidden', tabName !== 'privacy');
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

function renderState(state) {
  if (!state) return;

  if (state.rdwfState) {
    lastKnownRdwfState = state.rdwfState;
  }

  if (state.playback) {
    const pos =
      typeof state.playback.positionSec === 'number'
        ? state.playback.positionSec
        : state.playback.currentTimeSec || 0;
    currentPlaybackSec = pos;
    if (liveTimeBadge) liveTimeBadge.textContent = formatSec(currentPlaybackSec);

    if (vodRemoteBar) {
      const isVod = state.playback.mode === 'VOD' && state.playback.activeVod;
      const behind = state.playback.mode === 'LIVE' ? Number(state.playback.behindLiveSec) || 0 : 0;
      const delayed = behind > 5;
      vodRemoteBar.classList.toggle('hidden', !isVod && !delayed);
      if (isVod) {
        if (vodRemoteKicker) vodRemoteKicker.textContent = 'Reproduzindo na TV';
        if (vodRemoteTitle) vodRemoteTitle.textContent = state.playback.activeVod.title || 'Conteúdo sob demanda';
      } else if (delayed) {
        if (vodRemoteKicker) vodRemoteKicker.textContent = 'A TV está atrás do ao vivo';
        if (vodRemoteTitle) vodRemoteTitle.textContent = `${formatSec(behind)} de atraso`;
      }
    }
    if (liveProgramLabel && state.playback.mode === 'LIVE' && state.playback.programTitle) {
      liveProgramLabel.textContent = state.playback.programTitle;
    }
  }

  if (state.currentScene && liveSceneLabel) {
    liveSceneLabel.textContent = state.currentScene.chapter || 'Jornal Sintonia';
  }

  if (state.privacy) {
    lastPrivacySnapshot = {
      allowCaptionsContext: Boolean(state.privacy.allowCaptionsContext),
      allowHistoryRecommendations: Boolean(state.privacy.allowHistoryRecommendations),
      allowBroadcasterRAG: Boolean(state.privacy.allowBroadcasterRAG),
    };
    if (chkCaptions) chkCaptions.checked = lastPrivacySnapshot.allowCaptionsContext;
    if (chkHistory) chkHistory.checked = lastPrivacySnapshot.allowHistoryRecommendations;
    if (chkRag) chkRag.checked = lastPrivacySnapshot.allowBroadcasterRAG;
  }

  const hasTokens = Boolean(tokens.accessToken && tokens.bindToken);
  if (hasTokens) ensureDeviceWs();
  // A TV já aprovou mas o aviso se perdeu (ex.: canal caiu): busca as credenciais mesmo assim.
  if (lastKnownRdwfState === 'PAIRED' && !hasTokens && pairingSession.pairingSessionId) {
    completeRegistrationIfApproved(null);
  }

  if (phoneStatusPill) {
    if (lastKnownRdwfState === 'ACTIVE' && hasTokens) {
      phoneStatusPill.textContent = 'Conectado';
      phoneStatusPill.className = 'pill active';
    } else if (hasTokens && ['REGISTERED', 'DISCONNECTED'].includes(lastKnownRdwfState)) {
      phoneStatusPill.textContent = 'Reconectando';
      phoneStatusPill.className = 'pill pending';
    } else if (lastKnownRdwfState === 'PAIRING_PENDING') {
      phoneStatusPill.textContent = 'Aguardando TV';
      phoneStatusPill.className = 'pill pending';
    } else {
      phoneStatusPill.textContent = 'Desconectado';
      phoneStatusPill.className = 'pill';
    }
  }

  const isActive =
    hasTokens && ['REGISTERED', 'ACTIVE', 'DISCONNECTED'].includes(lastKnownRdwfState);
  viewPairing.classList.toggle('hidden', isActive);
  viewApp.classList.toggle('hidden', !isActive);
  bottomTabs.classList.toggle('hidden', !isActive);

  if (lastKnownRdwfState === 'PAIRING_PENDING') {
    pendingPairingCard.classList.remove('hidden');
    if (state.pairingCode) {
      phonePairingCode.textContent = state.pairingCode;
    }
  } else {
    pendingPairingCard.classList.add('hidden');
  }
}

// Estados em que a sessão do celular ainda existe no servidor (tokens válidos).
const SESSION_STATES = ['PAIRED', 'REGISTERED', 'ACTIVE', 'DISCONNECTED'];

function devicePath(handle) {
  return `/dtv/remote-device/ws/${encodeURIComponent(handle)}`;
}

// Reabre o canal dedicado quando há registro mas o WebSocket caiu (ex.: recarregar a página).
function ensureDeviceWs() {
  if (!tokens.deviceHandle || !tokens.accessToken) return;
  if (!['REGISTERED', 'DISCONNECTED'].includes(lastKnownRdwfState)) return;
  if (deviceWs && deviceWs.readyState === WebSocket.CONNECTING) return;
  // Aberto e o servidor já diz ACTIVE/REGISTERED: nada a fazer. Aberto mas DISCONNECTED: canal órfão, reabre.
  if (deviceWs && deviceWs.readyState === WebSocket.OPEN && lastKnownRdwfState !== 'DISCONNECTED') return;
  connectDeviceWs(devicePath(tokens.deviceHandle));
}

function connectDeviceWs(wsPathOrUrl) {
  if (!wsPathOrUrl) return;
  const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
  const targetUrl =
    wsPathOrUrl.startsWith('ws://') || wsPathOrUrl.startsWith('wss://')
      ? wsPathOrUrl
      : `${wsProto}://${location.host}${wsPathOrUrl.startsWith('/') ? '' : '/'}${wsPathOrUrl}`;

  if (deviceWs) {
    try {
      deviceWs.close();
    } catch {
      // Ignora erro ao fechar conexão anterior
    }
  }
  const socket = new WebSocket(targetUrl);
  deviceWs = socket;
  socket.addEventListener('message', handleWsMessage);
  socket.addEventListener('close', (event) => {
    if (deviceWs !== socket) return; // fechado de propósito ao trocar/desconectar
    deviceWs = null;
    if (event.code === 4003) {
      // Handle não existe mais no servidor: sessão perdida.
      saveTokens({ accessToken: null, bindToken: null, deviceHandle: null });
    }
    setTimeout(syncInitialState, 1500);
  });
}

async function completeRegistrationIfApproved(payload) {
  if (registering) return; // o aviso de aprovação e o STATE_SYNC podem chegar juntos
  registering = true;
  try {
    let accessToken = payload?.accessToken || null;
    let bindToken = payload?.bindToken || null;

    if (pairingSession.pairingSessionId && pairingSession.pairingSecret) {
      const claimRes = await fetch('/tv/pairing/claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pairingSessionId: pairingSession.pairingSessionId,
          pairingSecret: pairingSession.pairingSecret,
        }),
      });
      if (!claimRes.ok) {
        const errData = await claimRes.json().catch(() => ({}));
        throw new Error(errData.error || 'Não foi possível concluir a autenticação com a TV.');
      }
      const claimData = await claimRes.json();
      accessToken = claimData.accessToken;
      bindToken = claimData.bindToken;
    }

    if (!accessToken || !bindToken) return;

    const regRes = await fetch('/dtv/remote-device', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        'X-Bind-Token': bindToken,
      },
      body: JSON.stringify({
        deviceName: 'Galaxy S24 (Sintonia)',
        deviceClass: 'companion-screen',
        supportedFormats: ['text/html', 'application/ttml+xml', 'audio/mpeg'],
        recognizableEvents: ['selection', 'seek', 'openDeepLink', 'returnToLive'],
      }),
    });

    const regData = await regRes.json().catch(() => ({}));
    if (!regRes.ok) {
      throw new Error(regData.error || 'Falha ao registrar smartphone na TV.');
    }

    const handle = regData.handle || regData.deviceHandle || null;
    saveTokens({ accessToken, bindToken, deviceHandle: handle });
    pairingSession = { pairingSessionId: null, pairingSecret: null };

    // Usa o mesmo host da página: o IP de LAN adivinhado pelo servidor pode ser outra interface.
    if (handle) connectDeviceWs(devicePath(handle));

    await syncInitialState();
    switchTab('catchup');
  } catch (err) {
    if (pairingErrorCard) {
      pairingErrorCard.textContent = err?.message || 'Erro ao conectar à TV.';
      pairingErrorCard.classList.remove('hidden');
    }
    pairingSession = { pairingSessionId: null, pairingSecret: null };
  } finally {
    registering = false;
  }
}

async function syncInitialState() {
  try {
    const res = await fetch('/tv/state');
    if (!res.ok) return;
    const state = await res.json();
    // Só descarta tokens quando a sessão acabou; REGISTERED/DISCONNECTED ainda são válidos.
    if (!SESSION_STATES.includes(state.rdwfState)) {
      saveTokens({ accessToken: null, bindToken: null, deviceHandle: null });
    }
    renderState(state);
  } catch {
    // Ignora falha transitória
  }
}

async function sendMediaPlayerCommand(body) {
  await fetch('/dtv/mediaplayers/1', {
    method: 'PUT',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(body),
  });
}

if (btnConnectNow) {
  btnConnectNow.addEventListener('click', async () => {
    if (pairingErrorCard) pairingErrorCard.classList.add('hidden');
    btnConnectNow.disabled = true;
    btnConnectNow.textContent = 'Procurando TV...';

    try {
      const discRes = await fetch('/tv/ssdp-discover');
      const discData = await discRes.json().catch(() => ({}));
      if (!discRes.ok) {
        throw new Error(discData.error || 'Nenhuma TV Sintonia encontrada na rede Wi-Fi.');
      }

      btnConnectNow.textContent = 'Solicitando conexão...';
      const reqRes = await fetch('/tv/pairing/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceName: 'Galaxy S24 (Sintonia)' }),
      });
      const reqData = await reqRes.json().catch(() => ({}));
      if (!reqRes.ok) {
        throw new Error(reqData.error || 'Não foi possível solicitar conexão à TV.');
      }

      pairingSession = {
        pairingSessionId: reqData.pairingSessionId || null,
        pairingSecret: reqData.pairingSecret || null,
      };
      if (phonePairingCode) {
        phonePairingCode.textContent = reqData.pairingCode || '------';
      }
      pendingPairingCard.classList.remove('hidden');
    } catch (err) {
      if (pairingErrorCard) {
        pairingErrorCard.textContent = err?.message || 'Não foi possível conectar à TV.';
        pairingErrorCard.classList.remove('hidden');
      }
    } finally {
      btnConnectNow.disabled = false;
      btnConnectNow.textContent = 'Conectar agora';
    }
  });
}

if (btnPhoneReturnToLive) {
  btnPhoneReturnToLive.addEventListener('click', () => {
    sendMediaPlayerCommand({ action: 'returnToLive' });
  });
}

function syncEdgeModelOptions() {
  if (!edgeModelSelect) return;
  const currentVal = edgeModelSelect.value;
  edgeModelSelect.innerHTML = '';
  for (const [key, spec] of Object.entries(EDGE_MODELS)) {
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = spec.label;
    edgeModelSelect.appendChild(opt);
  }
  if (currentVal && EDGE_MODELS[currentVal]) {
    edgeModelSelect.value = currentVal;
  }
}

async function refreshWebGPUStatus() {
  if (!edgeStatusText || !edgeInsecureHint) return;
  edgeStatusText.textContent = 'Verificando suporte do aparelho...';
  const support = await checkWebGPUSupport();

  if (!support.secureContext) {
    edgeInsecureHint.innerHTML = `
      <strong>Passo 1 de 2 — endereço sem HTTPS:</strong> abra
      <code>chrome://flags/#unsafely-treat-insecure-origin-as-secure</code>, ative, escreva exatamente
      <code>${escapeHtml(location.origin)}</code> (sem barra no final) e toque em <em>Reiniciar</em>.
    `;
    edgeInsecureHint.classList.remove('hidden');
  } else if (!support.supported) {
    // Chrome Android só libera WebGPU por padrão em GPUs Adreno/Mali; a Xclipse do S24 (Exynos) precisa da flag.
    edgeInsecureHint.innerHTML = `
      <strong>Passo 2 de 2 — liberar a GPU:</strong> o endereço já está liberado, mas o Chrome não ativou a
      WebGPU neste aparelho. Abra <code>chrome://flags/#enable-unsafe-webgpu</code>, mude para
      <em>Enabled</em> e toque em <em>Reiniciar</em>. Se continuar, ative também
      <code>chrome://flags/#ignore-gpu-blocklist</code> e confira se o Chrome está atualizado.
    `;
    edgeInsecureHint.classList.remove('hidden');
  } else {
    edgeInsecureHint.classList.add('hidden');
    edgeInsecureHint.textContent = '';
  }

  const activeId = getLoadedModelId();
  edgeStatusText.textContent = activeId
    ? `Pronto para uso local (${activeId}).`
    : support.reason;
}

async function ensureEdgeModelLoaded(onProgressMessage) {
  const modelKey = edgeModelSelect?.value || 'qwen25-1.5b';
  const activeId = getLoadedModelId();
  const activeKey = getLoadedModelKey();
  if (activeId && activeKey === modelKey) {
    return activeId;
  }

  const loaded = await loadEdgeModel(modelKey, (report) => {
    const msg = report?.text || 'Preparando modelo no aparelho...';
    if (edgeStatusText) edgeStatusText.textContent = msg;
    if (typeof onProgressMessage === 'function') onProgressMessage(msg);
  });

  if (edgeStatusText) {
    edgeStatusText.textContent = `Modelo pronto no aparelho (${loaded.modelId}).`;
  }
  return loaded.modelId;
}

syncEdgeModelOptions();

if (aiEngineModeSelect) {
  aiEngineModeSelect.addEventListener('change', async () => {
    aiEngineMode = aiEngineModeSelect.value === 'edge' ? 'edge' : 'server';
    if (edgeControlsCard) {
      edgeControlsCard.classList.toggle('hidden', aiEngineMode !== 'edge');
    }
    if (aiEngineMode === 'edge') {
      await refreshWebGPUStatus();
    }
  });
}

if (btnLoadEdgeModel) {
  btnLoadEdgeModel.addEventListener('click', async () => {
    btnLoadEdgeModel.disabled = true;
    btnLoadEdgeModel.textContent = 'Carregando...';
    if (edgeStatusText) edgeStatusText.textContent = 'Preparando modelo no aparelho...';
    try {
      const modelKey = edgeModelSelect?.value || 'qwen25-1.5b';
      const loaded = await loadEdgeModel(modelKey, (report) => {
        if (edgeStatusText && report?.text) {
          edgeStatusText.textContent = report.text;
        }
      });
      if (edgeStatusText) {
        edgeStatusText.textContent = `Modelo pronto no aparelho (${loaded.modelId}).`;
      }
    } catch (err) {
      if (edgeStatusText) {
        edgeStatusText.textContent = `Não foi possível carregar: ${err?.message || String(err)}`;
      }
    } finally {
      btnLoadEdgeModel.disabled = false;
      btnLoadEdgeModel.textContent = 'Carregar modelo no aparelho';
    }
  });
}

function renderCatchupView({
  currentTimeFormatted,
  resumoGeral,
  topicosPerdidos,
  momentosChave,
  recommendationsEnabled,
  recomendacoesEngajamento,
  aSeguir,
}) {
  catchupTimeRef.textContent = currentTimeFormatted;
  catchupSummary.textContent = resumoGeral || '';
  catchupTopics.innerHTML = (topicosPerdidos || []).map((t) => `<li>${escapeHtml(t)}</li>`).join('');

  catchupMomentsList.innerHTML = '';
  const moments = momentosChave || [];
  if (catchupMomentsCard) {
    catchupMomentsCard.classList.toggle('hidden', moments.length === 0);
  }
  for (const m of moments) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'moment-card';
    btn.innerHTML = `
      <span class="moment-main">
        <svg class="moment-icon" width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <polygon points="6 4 20 12 6 20 6 4" />
        </svg>
        <span class="moment-title">${escapeHtml(m.titulo)}</span>
      </span>
      <span class="moment-time">${formatSec(m.startSec)}</span>
    `;
    btn.addEventListener('click', () =>
      sendMediaPlayerCommand({ action: 'seek', positionSec: Number(m.startSec) || 0 })
    );
    catchupMomentsList.appendChild(btn);
  }

  catchupRecsList.innerHTML = '';
  const recs = recomendacoesEngajamento || [];
  if (!recommendationsEnabled || recs.length === 0) {
    catchupRecsCard.classList.add('hidden');
  } else {
    catchupRecsCard.classList.remove('hidden');
    for (const rec of recs) {
      const box = document.createElement('div');
      box.className = 'rec-card';
      box.innerHTML = `
        <div class="rec-type">${escapeHtml(rec.tipo)}</div>
        <div class="rec-title">${escapeHtml(rec.titulo)}</div>
        ${rec.origem ? `<div class="rec-origin">Porque você perdeu: ${escapeHtml(rec.origem)}</div>` : ''}
        <div class="rec-reason">${escapeHtml(rec.motivo)}</div>
      `;
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn btn-coral btn-sm';
      openBtn.textContent = 'Assistir na TV';
      openBtn.addEventListener('click', () =>
        sendMediaPlayerCommand({
          action: 'openDeepLink',
          contentId: rec.catalogId,
          deepLink: rec.deepLink,
          title: rec.titulo,
        })
      );
      box.appendChild(openBtn);
      catchupRecsList.appendChild(box);
    }
  }

  // "A seguir no canal": convite para a pessoa continuar na programação ao vivo.
  if (catchupUpNextCard) {
    catchupUpNextCard.classList.toggle('hidden', !aSeguir);
    if (aSeguir) {
      catchupUpNextWhen.textContent =
        typeof aSeguir.startsInSec === 'number'
          ? aSeguir.startsInSec < 60
            ? 'Começa em instantes'
            : `Começa em ${Math.round(aSeguir.startsInSec / 60)} min`
          : `Hoje, às ${aSeguir.startTime}`;
      catchupUpNextTitle.textContent = aSeguir.title;
      catchupUpNextSynopsis.textContent = aSeguir.synopsis || '';
    }
  }

  catchupResult.classList.remove('hidden');
}

function extractTopicsFromScenes(scenesSeen) {
  return (scenesSeen || [])
    .map((s) => (s.title ? `${s.chapter}: ${s.title}` : s.chapter || ''))
    .filter(Boolean);
}

btnCatchup.addEventListener('click', async () => {
  catchupError.classList.add('hidden');
  catchupResult.classList.add('hidden');
  catchupSkeleton?.classList.remove('hidden');
  btnCatchup.disabled = true;
  btnCatchup.textContent = 'Preparando resumo...';

  try {
    const endpoint = aiEngineMode === 'edge' ? '/api/edge/catchup-context' : '/api/ai/catchup';
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ currentTimeSec: currentPlaybackSec }),
    });
    const data = await res.json();
    if (!res.ok) {
      catchupError.textContent = data.error || 'Não foi possível gerar o resumo agora.';
      catchupError.classList.remove('hidden');
      return;
    }

    if (aiEngineMode === 'edge') {
      await ensureEdgeModelLoaded((msg) => {
        btnCatchup.textContent = msg;
      });
      btnCatchup.textContent = 'Gerando resumo no aparelho...';

      const aiRes = await runEdgeCompletion({
        systemPrompt: data.systemPrompt,
        userPrompt: data.userPrompt,
        expectJson: true,
        temperature: 0.2,
      });

      const validJson = aiRes.json && typeof aiRes.json === 'object' ? aiRes.json : null;
      const resumoGeral = validJson?.resumoGeral || aiRes.text || '';
      const topicosPerdidos =
        Array.isArray(validJson?.topicosPerdidos) && validJson.topicosPerdidos.length > 0
          ? validJson.topicosPerdidos
          : extractTopicsFromScenes(data.scenesSeen);

      const momentosChave = (data.scenesSeen || []).slice(0, 3).map((s) => ({
        titulo: s.title ? `${s.chapter}: ${s.title}` : s.chapter || 'Trecho do programa',
        startSec: Number(s.startSec) || 0,
      }));


      renderCatchupView({
        currentTimeFormatted: data.currentTimeFormatted || formatSec(currentPlaybackSec),
        resumoGeral,
        topicosPerdidos,
        momentosChave,
        recommendationsEnabled: Boolean(data.recommendationsEnabled),
        recomendacoesEngajamento: data.recomendacoesEngajamento,
        aSeguir: data.aSeguir,
      });
      return;
    }

    renderCatchupView({
      currentTimeFormatted: data.currentTimeFormatted || formatSec(currentPlaybackSec),
      resumoGeral: data.resumoGeral,
      topicosPerdidos: data.topicosPerdidos,
      momentosChave: data.momentosChave,
      recommendationsEnabled: data.recommendationsEnabled,
      recomendacoesEngajamento: data.recomendacoesEngajamento,
      aSeguir: data.aSeguir,
    });
  } catch (err) {
    catchupError.textContent = err?.message || 'Não foi possível gerar o resumo agora.';
    catchupError.classList.remove('hidden');
  } finally {
    catchupSkeleton?.classList.add('hidden');
    btnCatchup.disabled = false;
    btnCatchup.textContent = 'Me atualize agora';
  }
});

btnSpeakCatchup.addEventListener('click', () => {
  speakPtBr(catchupSummary.textContent);
});

function renderAskResponse(loadingDiv, { grounded, answer, actions, sources, news }) {
  const badgeHtml = grounded
    ? `<span class="source-label grounded">Fonte: Rede Sintonia</span>`
    : `<span class="source-label ungrounded">Fora da programação</span>`;

  loadingDiv.innerHTML = `
    <div class="msg-ai-head">
      ${badgeHtml}
      <button type="button" class="btn btn-sm speak-ans-btn">Ouvir</button>
    </div>
    <div class="msg-ai-body">${escapeHtml(answer)}</div>
    <div class="actions-slot"></div>
    ${
      news?.length
        ? `<div class="ask-news">
             <div class="ask-news-head">Notícias da Rede Sintonia</div>
             ${news
               .map(
                 (n) => `<div class="source-item">
                           <div class="source-title">${escapeHtml(n.title)}</div>
                           <div class="source-excerpt">${escapeHtml(n.summary)}</div>
                         </div>`
               )
               .join('')}
           </div>`
        : ''
    }
    ${
      sources?.length
        ? `<details class="sources-details">
             <summary class="sources-summary">Fontes (${sources.length})</summary>
             ${sources
               .map(
                 (s) => `<div class="source-item">
                           <div class="source-title">${escapeHtml(s.title)}</div>
                           <div class="source-excerpt">${escapeHtml(s.excerpt)}</div>
                         </div>`
               )
               .join('')}
           </details>`
        : ''
    }
  `;

  loadingDiv.querySelector('.speak-ans-btn')?.addEventListener('click', () => speakPtBr(answer));

  const actionsSlot = loadingDiv.querySelector('.actions-slot');
  for (const act of actions || []) {
    const b = document.createElement('button');
    b.type = 'button';
    const isSeek = act.type === 'seekTo' || act.type === 'seek';
    b.className = isSeek ? 'btn btn-tinted btn-sm' : 'btn btn-filled btn-sm';
    b.textContent = act.label;
    b.addEventListener('click', () => {
      if (isSeek) {
        sendMediaPlayerCommand({
          action: 'seek',
          positionSec: Number(act.timeSec ?? act.positionSec) || 0,
        });
      } else {
        sendMediaPlayerCommand({
          action: 'openDeepLink',
          contentId: act.contentId,
          deepLink: act.deepLink,
          title: act.title,
        });
      }
    });
    actionsSlot.appendChild(b);
  }
  loadingDiv.scrollIntoView({ behavior: 'smooth', block: 'end' });
}

async function submitQuestion(q) {
  const userDiv = document.createElement('div');
  userDiv.className = 'msg-user';
  userDiv.textContent = q;
  chatLog.appendChild(userDiv);

  const loadingDiv = document.createElement('div');
  loadingDiv.className = 'msg-ai';
  loadingDiv.innerHTML = `<span class="msg-loading">Preparando resposta...</span>`;
  chatLog.appendChild(loadingDiv);
  loadingDiv.scrollIntoView({ behavior: 'smooth', block: 'end' });

  try {
    const endpoint = aiEngineMode === 'edge' ? '/api/edge/ask-context' : '/api/ai/ask';
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ question: q, currentTimeSec: currentPlaybackSec }),
    });
    const data = await res.json();

    if (!res.ok) {
      loadingDiv.innerHTML = `<span class="msg-error">${escapeHtml(data.error || 'Não foi possível responder agora.')}</span>`;
      return;
    }

    if (aiEngineMode === 'edge') {
      if (data.outOfScope) {
        renderAskResponse(loadingDiv, {
          grounded: false,
          answer:
            data.answer ||
            'Não encontrei informações sobre isso na programação ou catálogo oficial da Rede Sintonia.',
          actions: [],
          sources: [],
        });
        return;
      }

      await ensureEdgeModelLoaded((msg) => {
        loadingDiv.textContent = msg;
      });

      const aiRes = await runEdgeCompletion({
        systemPrompt: data.systemPrompt,
        userPrompt: data.userPrompt,
        expectJson: false,
        temperature: 0.1,
      });

      renderAskResponse(loadingDiv, {
        grounded: true,
        answer: aiRes.text,
        actions: data.actions,
        sources: data.sources,
        news: data.news,
      });
      return;
    }

    renderAskResponse(loadingDiv, {
      grounded: data.grounded,
      answer: data.answer,
      actions: data.actions,
      sources: data.sources,
      news: data.news,
    });
  } catch (err) {
    loadingDiv.innerHTML = `<span class="msg-error">${escapeHtml(err?.message || 'Erro ao consultar.')}</span>`;
  }
}

chatForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const q = chatInput.value.trim();
  if (!q) return;
  chatInput.value = '';
  submitQuestion(q);
});

document.querySelectorAll('.chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    submitQuestion(chip.dataset.q);
  });
});

async function updatePrivacyFlags() {
  const nextFlags = {
    allowCaptionsContext: chkCaptions.checked,
    allowHistoryRecommendations: chkHistory.checked,
    allowBroadcasterRAG: chkRag.checked,
  };

  try {
    const res = await fetch('/tv/privacy', {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(nextFlags),
    });
    if (!res.ok) {
      throw new Error('Falha ao atualizar privacidade');
    }
    lastPrivacySnapshot = nextFlags;
  } catch {
    chkCaptions.checked = lastPrivacySnapshot.allowCaptionsContext;
    chkHistory.checked = lastPrivacySnapshot.allowHistoryRecommendations;
    chkRag.checked = lastPrivacySnapshot.allowBroadcasterRAG;
  }
}

chkCaptions.addEventListener('change', updatePrivacyFlags);
chkHistory.addEventListener('change', updatePrivacyFlags);
chkRag.addEventListener('change', updatePrivacyFlags);

btnRevokeDevice.addEventListener('click', async () => {
  btnRevokeDevice.disabled = true;
  try {
    let revoked = false;
    if (tokens.deviceHandle) {
      const delRes = await fetch(`/dtv/remote-device/${encodeURIComponent(tokens.deviceHandle)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (delRes.ok) revoked = true;
    }
    if (!revoked) {
      await fetch('/tv/remote-device/revoke', {
        method: 'POST',
        headers: authHeaders(),
      });
    }
  } catch {
    // Ignora erro de rede ao desconectar
  } finally {
    btnRevokeDevice.disabled = false;
  }

  if (deviceWs) {
    try {
      deviceWs.close();
    } catch {
      // Ignora
    }
    deviceWs = null;
  }
  saveTokens({ accessToken: null, bindToken: null, deviceHandle: null });
  await syncInitialState();
});

function handleWsMessage(event) {
  try {
    const msg = JSON.parse(event.data);
    if (msg.type === 'PAIRING_APPROVED') {
      completeRegistrationIfApproved(msg.payload);
    } else if (msg.type === 'PLAYBACK_SYNC') {
      renderState({
        ...msg.payload,
        rdwfState: lastKnownRdwfState,
      });
    } else if (msg.type === 'PRIVACY_UPDATED') {
      renderState({
        privacy: msg.payload,
        rdwfState: lastKnownRdwfState,
      });
    } else if (msg.type === 'DEVICE_REVOKED') {
      saveTokens({ accessToken: null, bindToken: null, deviceHandle: null });
      renderState(msg.payload);
    } else if (
      msg.type === 'STATE_SYNC' ||
      msg.type === 'PAIRING_REQUESTED' ||
      msg.type === 'PAIRING_REJECTED'
    ) {
      renderState(msg.payload);
    }
  } catch {
    // Ignora mensagem malformada
  }
}

const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
// Canal geral de avisos da TV; reabre sozinho se o servidor reiniciar (ex.: script de zerar).
function connectMainWs() {
  const socket = new WebSocket(`${wsProto}://${location.host}`);
  socket.addEventListener('message', handleWsMessage);
  socket.addEventListener('open', syncInitialState);
  socket.addEventListener('close', () => setTimeout(connectMainWs, 1500));
}

connectMainWs();
