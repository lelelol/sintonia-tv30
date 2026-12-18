export function initTVController(options = {}) {
  const video = document.getElementById(options.videoId || 'tvVideo');
  const captionBox = document.getElementById(options.captionId || 'tvCaptionBox');
  const toggleCcBtn = document.getElementById(options.toggleCcId || 'btnToggleCc');
  const chaptersRow = document.getElementById(options.chaptersId || 'tvChaptersRow');
  const sceneBadge = document.getElementById(options.sceneBadgeId || 'tvSceneBadge');
  const programTitleEl = document.getElementById(options.programTitleId || 'tvProgramTitle');
  const upNextList = document.getElementById(options.upNextId || 'tvUpNext');

  const connectPhoneBtn = document.getElementById(options.connectPhoneBtnId || 'btnConnectPhone');
  const connectPhoneLabel = document.getElementById(options.connectPhoneLabelId || 'btnConnectPhoneLabel');
  const qrPopover = document.getElementById(options.qrPopoverId || 'tvQrPopover');
  const closeQrPopoverBtn = document.getElementById(options.closeQrPopoverId || 'btnCloseQrPopover');
  const qrContainer = document.getElementById(options.qrId || 'tvQrBox');
  const phoneUrlEl = document.getElementById(options.phoneUrlId || 'tvPhoneUrl');

  const pairingOverlay = document.getElementById(options.pairingOverlayId || 'tvPairingOverlay');
  const pairingCodeEl = document.getElementById(options.pairingCodeId || 'tvPairingCode');
  const pairingDeviceEl = document.getElementById(options.pairingDeviceId || 'tvPairingDevice');
  const btnApprovePairing = document.getElementById(options.approveBtnId || 'btnApprovePairing');
  const btnRejectPairing = document.getElementById(options.rejectBtnId || 'btnRejectPairing');

  const deepLinkOverlay = document.getElementById(options.deepLinkOverlayId || 'tvDeepLinkOverlay');
  const deepLinkTitle = document.getElementById(options.deepLinkTitleId || 'tvDeepLinkTitle');
  const deepLinkType = document.getElementById(options.deepLinkTypeId || 'tvDeepLinkType');
  const deepLinkSynopsis = document.getElementById(options.deepLinkSynopsisId || 'tvDeepLinkSynopsis');
  const btnCloseDeepLink = document.getElementById(options.closeDeepLinkId || 'btnCloseDeepLink');

  const vodBanner = document.getElementById(options.vodBannerId || 'tvVodBanner');
  const vodBannerText = document.getElementById(options.vodBannerTextId || 'tvVodBannerText');
  const btnReturnLive = document.getElementById(options.returnLiveBtnId || 'btnReturnToLive');
  const btnUnmute = document.getElementById(options.unmuteBtnId || 'btnUnmute');

  const LIVE_SRC = '/media/jornal_sintonia.mp4';
  let playbackMode = 'LIVE';
  let activeVodKey = null;
  let liveSavedTimeSec = 0;
  let captionsEnabled = true;
  let ttmlCues = [];
  let scenes = [];
  let catalog = [];
  let programTitle = 'Jornal Sintonia';
  let lastSyncSentAt = 0;
  // Relógio da emissora (vem do servidor): onde o sinal ao vivo está agora.
  let liveEpochMs = Date.now();
  let liveDurationSec = 0;
  let atLiveEdge = true;
  let startedAtEdge = false;
  let pendingMetadataHandler = null;
  let isSwitchingSource = false;

  function formatSec(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  function liveEdgeSec() {
    if (!liveDurationSec) return video?.currentTime || 0;
    return ((Date.now() - liveEpochMs) / 1000) % liveDurationSec;
  }

  // Toca com som; se o navegador bloquear, toca sem som e oferece o botão para ativar.
  function playLive() {
    if (!video) return;
    video.play().catch(() => {
      video.muted = true;
      updateSoundButton();
      video.play().catch(() => {});
    });
  }

  function jumpTo(sec) {
    const target = Math.min(Math.max(0, Number(sec) || 0), liveEdgeSec());
    atLiveEdge = liveEdgeSec() - target < 3;
    video.currentTime = target;
    return target;
  }

  function updateLiveBanner() {
    if (!vodBanner || playbackMode !== 'LIVE') return;
    const behind = liveEdgeSec() - (video?.currentTime || 0);
    if (atLiveEdge && ((behind > 2.5 && behind < 30) || behind < -2) && !video.paused) {
      video.currentTime = liveEdgeSec(); // corrige atraso de carregamento sem tirar a pessoa do ao vivo
      return;
    }
    const delayed = !atLiveEdge && behind > 3;
    if (delayed && vodBannerText) vodBannerText.textContent = `${formatSec(behind)} atrás do ao vivo`;
    vodBanner.classList.toggle('hidden', !delayed);
  }

  function isTimeInRange(t, start, end, isLast) {
    return isLast ? t >= start && t <= end : t >= start && t < end;
  }

  function applyVideoBounds(bounds) {
    if (!video) return;
    if (
      bounds &&
      typeof bounds.x === 'number' &&
      typeof bounds.y === 'number' &&
      typeof bounds.width === 'number' &&
      typeof bounds.height === 'number'
    ) {
      video.style.left = `${bounds.x}%`;
      video.style.top = `${bounds.y}%`;
      video.style.width = `${bounds.width}%`;
      video.style.height = `${bounds.height}%`;
      return;
    }
    video.style.left = '0%';
    video.style.top = '0%';
    video.style.width = '100%';
    video.style.height = '100%';
  }

  function renderChapters() {
    if (!chaptersRow) return;
    chaptersRow.innerHTML = '';
    const t = playbackMode === 'VOD' ? liveSavedTimeSec : video?.currentTime || 0;
    const edge = liveEdgeSec();
    scenes.forEach((sc, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isLast = idx === scenes.length - 1;
      const isActive = isTimeInRange(t, sc.startSec, sc.endSec, isLast);
      const upcoming = sc.startSec > edge;
      btn.disabled = upcoming;
      if (chaptersRow.dataset.variant === 'list') {
        if (sc.programId !== scenes[idx - 1]?.programId) {
          const group = document.createElement('div');
          group.className = 'yt-chapter-group';
          group.textContent = sc.programTitle;
          chaptersRow.appendChild(group);
        }
        btn.className = `yt-chapter${isActive ? ' active' : ''}`;
        const time = document.createElement('span');
        time.className = 'yt-chapter-time';
        time.textContent = formatSec(sc.startSec);
        const label = document.createElement('span');
        label.className = 'yt-chapter-label';
        label.textContent = sc.chapter || sc.title;
        btn.append(time, label);
        if (upcoming) {
          const soon = document.createElement('span');
          soon.className = 'yt-chapter-soon';
          soon.textContent = 'Ainda vai ao ar';
          btn.append(soon);
        }
        if (isActive) btn.setAttribute('aria-current', 'true');
      } else {
        btn.className = `chapter-pill${isActive ? ' active' : ''}`;
        btn.textContent = `${formatSec(sc.startSec)} ${sc.badge}`;
      }
      btn.title = sc.title;
      btn.addEventListener('click', () => {
        seekTo(sc.startSec);
      });
      chaptersRow.appendChild(btn);
    });
  }

  function renderUpNext() {
    if (!upNextList) return;
    upNextList.innerHTML = '';
    catalog
      .filter((item) => item.mediaUrl)
      .forEach((item) => {
        const key = item.id || item.deepLink || item.mediaUrl;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `yt-upnext-item${playbackMode === 'VOD' && activeVodKey === key ? ' active' : ''}`;

        const thumb = document.createElement('div');
        thumb.className = 'yt-thumb';
        const preview = document.createElement('video');
        preview.src = `${item.mediaUrl}#t=2`; // primeiro quadro útil como miniatura
        preview.preload = 'metadata';
        preview.muted = true;
        preview.tabIndex = -1;
        preview.setAttribute('aria-hidden', 'true');
        const dur = document.createElement('span');
        dur.className = 'yt-thumb-duration';
        dur.textContent = item.duration || '';
        thumb.append(preview, dur);

        const info = document.createElement('div');
        info.className = 'yt-upnext-info';
        const title = document.createElement('div');
        title.className = 'yt-upnext-title';
        title.textContent = item.title;
        const meta = document.createElement('div');
        meta.className = 'yt-upnext-meta';
        meta.textContent = `Rede Sintonia · ${item.type || 'Sob demanda'}`;
        info.append(title, meta);

        btn.append(thumb, info);
        btn.addEventListener('click', () => showDeepLink(item, true));
        upNextList.appendChild(btn);
      });
  }

  function setTitle(text) {
    if (programTitleEl) programTitleEl.textContent = text;
  }

  function updateCaptionOverlay() {
    if (!video || !captionBox) return;
    if (playbackMode === 'VOD') {
      captionBox.classList.add('hidden');
      return;
    }
    const t = video.currentTime || 0;
    if (!captionsEnabled) {
      captionBox.classList.add('hidden');
    } else {
      const activeCue = ttmlCues.find((c, idx) =>
        isTimeInRange(t, c.beginSec, c.endSec, idx === ttmlCues.length - 1)
      );
      if (activeCue) {
        captionBox.textContent = `${activeCue.role}: ${activeCue.text}`;
        captionBox.classList.remove('hidden');
      } else {
        captionBox.classList.add('hidden');
      }
    }

    const activeScene = scenes.find((s, idx) =>
      isTimeInRange(t, s.startSec, s.endSec, idx === scenes.length - 1)
    );
    if (activeScene && sceneBadge) {
      sceneBadge.textContent = `${activeScene.chapter} (${formatSec(t)})`;
    }
    if (activeScene?.programTitle && activeScene.programTitle !== programTitle) {
      programTitle = activeScene.programTitle;
      setTitle(programTitle);
    }
    updateLiveBanner();
    renderChapters();
  }

  async function syncPlayback(force = false, extra = {}) {
    if (!video) return;
    if (isSwitchingSource && !force) return;
    const now = Date.now();
    if (!force && now - lastSyncSentAt < 900) return;
    lastSyncSentAt = now;
    try {
      await fetch('/tv/player/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentTimeSec: playbackMode === 'VOD' ? liveSavedTimeSec : video.currentTime || 0,
          paused: video.paused,
          mode: playbackMode,
          ...extra,
        }),
      });
    } catch {
      // Ignora falha transitória de rede
    }
  }

  function clearPendingMetadata() {
    if (video && pendingMetadataHandler) {
      video.removeEventListener('loadedmetadata', pendingMetadataHandler);
      pendingMetadataHandler = null;
    }
  }

  function returnToLive(timeSec, notifyServer = false) {
    clearPendingMetadata();
    const parsedTime =
      timeSec !== undefined && timeSec !== null && timeSec !== ''
        ? Number(timeSec)
        : Number.NaN;
    const targetSec = Number.isFinite(parsedTime) ? Math.max(0, parsedTime) : liveEdgeSec();

    playbackMode = 'LIVE';
    activeVodKey = null;
    setTitle(programTitle);
    renderUpNext();
    if (vodBanner) vodBanner.classList.add('hidden');
    if (deepLinkOverlay) deepLinkOverlay.classList.add('hidden');

    if (!video) return;
    isSwitchingSource = true;
    pendingMetadataHandler = () => {
      pendingMetadataHandler = null;
      isSwitchingSource = false;
      const landed = jumpTo(targetSec);
      playLive();
      updateCaptionOverlay();
      syncPlayback(
        true,
        notifyServer ? { mode: 'LIVE', activeVod: null, currentTimeSec: landed } : {}
      );
    };
    video.controls = false;
    video.loop = true; // fim da grade: a programação recomeça
    video.src = LIVE_SRC;
    video.addEventListener('loadedmetadata', pendingMetadataHandler, { once: true });
    video.load();
  }

  function seekTo(sec) {
    if (!video) return;
    if (deepLinkOverlay) deepLinkOverlay.classList.add('hidden');
    const targetSec = Math.max(0, Number(sec) || 0);
    if (playbackMode === 'VOD') {
      returnToLive(targetSec, true);
      return;
    }
    jumpTo(targetSec);
    playLive();
    updateCaptionOverlay();
    syncPlayback(true);
  }

  function showDeepLink(item, notifyServer = true) {
    clearPendingMetadata();
    if (item?.mediaUrl && video) {
      if (playbackMode === 'LIVE' && !isSwitchingSource) {
        liveSavedTimeSec = video.currentTime || 0;
      }
      playbackMode = 'VOD';
      activeVodKey = item.id || item.deepLink || item.mediaUrl;
      setTitle(item.title || 'Conteúdo Rede Sintonia');
      renderUpNext();
      if (deepLinkOverlay) deepLinkOverlay.classList.add('hidden');
      if (captionBox) captionBox.classList.add('hidden');
      if (vodBanner) {
        if (vodBannerText) {
          vodBannerText.textContent = `Sob demanda: ${item.title || 'Conteúdo Rede Sintonia'}`;
        }
        vodBanner.classList.remove('hidden');
      }
      if (sceneBadge) {
        sceneBadge.textContent = `Sob demanda: ${item.title || 'Sintonia'}`;
      }

      isSwitchingSource = true;
      pendingMetadataHandler = () => {
        pendingMetadataHandler = null;
        isSwitchingSource = false;
        video.play().catch(() => {});
        if (notifyServer) {
          syncPlayback(true, { mode: 'VOD', activeVod: item, liveSavedTimeSec });
        }
      };
      video.controls = true; // sob demanda pode pausar e avançar; ao vivo, não
      video.loop = false;
      video.src = item.mediaUrl;
      video.addEventListener('loadedmetadata', pendingMetadataHandler, { once: true });
      video.load();
      return;
    }

    if (!deepLinkOverlay) return;
    if (video && !video.paused) video.pause();
    if (deepLinkType) deepLinkType.textContent = item?.type || 'Sob demanda';
    if (deepLinkTitle) deepLinkTitle.textContent = item?.title || 'Conteúdo Rede Sintonia';
    if (deepLinkSynopsis) {
      deepLinkSynopsis.textContent =
        item?.synopsis || 'Conteúdo acionado diretamente pelo smartphone.';
    }
    deepLinkOverlay.classList.remove('hidden');
  }

  function renderState(state) {
    if (!state) return;

    if (connectPhoneBtn && connectPhoneLabel) {
      connectPhoneBtn.classList.remove('connected', 'pending');
      if (state.rdwfState === 'ACTIVE') {
        connectPhoneBtn.classList.add('connected');
        connectPhoneLabel.textContent = 'Conectado';
      } else if (state.rdwfState === 'PAIRING_PENDING') {
        connectPhoneBtn.classList.add('pending');
        connectPhoneLabel.textContent = 'Aguardando...';
      } else {
        connectPhoneLabel.textContent = 'Conectar celular';
      }
    }

    if (pairingOverlay) {
      if (state.rdwfState === 'PAIRING_PENDING') {
        if (pairingCodeEl) pairingCodeEl.textContent = state.pairingCode || '------';
        if (pairingDeviceEl) {
          pairingDeviceEl.textContent = state.pendingDevice?.deviceName || 'Smartphone';
        }
        pairingOverlay.classList.remove('hidden');
      } else {
        pairingOverlay.classList.add('hidden');
      }
    }

    if (state.qrSvg && qrContainer) {
      qrContainer.innerHTML = state.qrSvg;
    }
    if (state.phoneUrl && phoneUrlEl) {
      phoneUrlEl.textContent = state.phoneUrl;
    }

    if (state.playback) {
      if (state.playback.bounds) {
        applyVideoBounds(state.playback.bounds);
      }
      if (state.playback.liveEpochMs) liveEpochMs = state.playback.liveEpochMs;
      if (state.playback.liveDurationSec) liveDurationSec = state.playback.liveDurationSec;

      const targetMode = state.playback.mode || 'LIVE';
      const remoteSec =
        typeof state.playback.positionSec === 'number'
          ? state.playback.positionSec
          : state.playback.currentTimeSec;

      if (targetMode === 'VOD' && state.playback.activeVod) {
        const nextKey =
          state.playback.activeVod.id ||
          state.playback.activeVod.deepLink ||
          state.playback.activeVod.mediaUrl;
        if (playbackMode !== 'VOD' || activeVodKey !== nextKey) {
          if (typeof state.playback.liveSavedTimeSec === 'number') {
            liveSavedTimeSec = state.playback.liveSavedTimeSec;
          }
          showDeepLink(state.playback.activeVod, false);
        }
      } else if (targetMode === 'LIVE' && playbackMode === 'VOD') {
        returnToLive(remoteSec, false);
      } else if (targetMode === 'LIVE' && !startedAtEdge && liveDurationSec) {
        // Ao ligar a TV, ela entra no ponto em que o sinal está, como um canal de verdade.
        startedAtEdge = true;
        returnToLive(liveEdgeSec(), true);
      }
    }
  }

  async function refreshState() {
    try {
      const res = await fetch('/tv/state');
      if (!res.ok) return;
      const state = await res.json();
      renderState(state);
    } catch {
      // Ignora erro transitório
    }
  }

  async function loadMediaMetadata() {
    try {
      const [ttmlRes, overviewRes] = await Promise.all([
        fetch('/api/media/ttml'),
        fetch('/api/broadcaster/overview'),
      ]);
      const ttmlData = await ttmlRes.json();
      const overview = await overviewRes.json();
      ttmlCues = ttmlData.cues || [];
      scenes = overview.scenes || [];
      catalog = overview.catalog || [];
      if (overview.programTitle) programTitle = overview.programTitle;
      if (playbackMode === 'LIVE') setTitle(programTitle);
      renderUpNext();
      renderChapters();
      updateCaptionOverlay();
    } catch {
      // Ignora erro transitório
    }
  }

  if (toggleCcBtn) {
    toggleCcBtn.addEventListener('click', () => {
      captionsEnabled = !captionsEnabled;
      toggleCcBtn.classList.toggle('btn-pill-active', captionsEnabled);
      toggleCcBtn.setAttribute('aria-pressed', String(captionsEnabled));
      updateCaptionOverlay();
    });
  }

  if (connectPhoneBtn && qrPopover) {
    connectPhoneBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      qrPopover.classList.toggle('hidden');
    });
  }

  if (closeQrPopoverBtn && qrPopover) {
    closeQrPopoverBtn.addEventListener('click', () => {
      qrPopover.classList.add('hidden');
    });
  }

  document.addEventListener('click', (e) => {
    if (
      qrPopover &&
      !qrPopover.classList.contains('hidden') &&
      !qrPopover.contains(e.target) &&
      e.target !== connectPhoneBtn &&
      !connectPhoneBtn?.contains(e.target)
    ) {
      qrPopover.classList.add('hidden');
    }
  });

  if (btnApprovePairing) {
    btnApprovePairing.addEventListener('click', async () => {
      await fetch('/tv/pairing/approve', { method: 'POST' });
      if (qrPopover) qrPopover.classList.add('hidden');
      await refreshState();
    });
  }

  if (btnRejectPairing) {
    btnRejectPairing.addEventListener('click', async () => {
      await fetch('/tv/pairing/reject', { method: 'POST' });
      await refreshState();
    });
  }

  if (btnCloseDeepLink) {
    btnCloseDeepLink.addEventListener('click', () => {
      deepLinkOverlay?.classList.add('hidden');
      video?.play().catch(() => {});
    });
  }

  if (btnReturnLive) {
    btnReturnLive.addEventListener('click', () => {
      returnToLive(liveEdgeSec(), true);
    });
  }

  // Botão de som sempre visível: alterna entre ativar e desativar.
  function updateSoundButton() {
    if (!btnUnmute || !video) return;
    btnUnmute.textContent = video.muted ? 'Ativar som' : 'Desativar som';
    btnUnmute.setAttribute('aria-pressed', String(!video.muted));
    btnUnmute.classList.remove('hidden');
  }

  if (btnUnmute && video) {
    btnUnmute.addEventListener('click', () => {
      video.muted = !video.muted;
      updateSoundButton();
    });
    video.addEventListener('volumechange', updateSoundButton);
    updateSoundButton();
  }

  if (video) {
    video.addEventListener('timeupdate', () => {
      if (isSwitchingSource) return;
      updateCaptionOverlay();
      syncPlayback(false);
    });
    video.addEventListener('seeked', () => {
      if (!isSwitchingSource) syncPlayback(true);
    });
    video.addEventListener('play', () => {
      if (!isSwitchingSource) syncPlayback(true);
    });
    video.addEventListener('pause', () => {
      if (!isSwitchingSource) syncPlayback(true);
    });
    video.addEventListener('ended', () => {
      if (playbackMode === 'VOD') {
        returnToLive(liveEdgeSec(), true);
      }
    });
  }

  // WebSocket em tempo real
  const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
  function handleWsMessage(event) {
    try {
      const msg = JSON.parse(event.data);
      if (msg.type === 'TV_COMMAND') {
        if (msg.payload?.bounds) {
          applyVideoBounds(msg.payload.bounds);
        }
        if (msg.payload?.liveEpochMs) liveEpochMs = msg.payload.liveEpochMs;
        if (msg.payload?.action === 'seekTo' || msg.payload?.action === 'seek') {
          seekTo(msg.payload.timeSec ?? msg.payload.positionSec);
        } else if (msg.payload?.action === 'openDeepLink') {
          showDeepLink(msg.payload.item, false);
        } else if (msg.payload?.action === 'returnToLive') {
          returnToLive(msg.payload.timeSec, false);
        } else if (msg.payload?.action === 'setBounds') {
          applyVideoBounds(msg.payload.bounds);
        }
        refreshState();
      } else if (
        msg.type === 'STATE_SYNC' ||
        msg.type === 'PAIRING_REQUESTED' ||
        msg.type === 'PAIRING_APPROVED' ||
        msg.type === 'PAIRING_REJECTED' ||
        msg.type === 'DEVICE_REVOKED'
      ) {
        renderState(msg.payload);
      }
    } catch {
      // Ignora mensagens malformadas
    }
  }

  // Reabre o canal sozinho se o servidor reiniciar, e ressincroniza o estado.
  function connectWs() {
    const socket = new WebSocket(`${wsProto}://${location.host}`);
    socket.addEventListener('message', handleWsMessage);
    socket.addEventListener('open', refreshState);
    socket.addEventListener('close', () => setTimeout(connectWs, 1500));
  }
  connectWs();

  loadMediaMetadata().then(refreshState);

  // Atalho do apresentador: move o relógio da emissora (simula chegar com o programa em andamento).
  async function setLiveClock(edgeSec) {
    await fetch('/tv/live/clock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ edgeSec }),
    });
  }

  return {
    seekTo,
    setLiveClock,
    refreshState,
    applyVideoBounds,
  };
}
