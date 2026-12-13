export function initTVController(options = {}) {
  const video = document.getElementById(options.videoId || 'tvVideo');
  const captionBox = document.getElementById(options.captionId || 'tvCaptionBox');
  const toggleCcBtn = document.getElementById(options.toggleCcId || 'btnToggleCc');
  const chaptersRow = document.getElementById(options.chaptersId || 'tvChaptersRow');
  const sceneBadge = document.getElementById(options.sceneBadgeId || 'tvSceneBadge');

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

  const LIVE_SRC = '/media/jornal_sintonia.mp4';
  let playbackMode = 'LIVE';
  let activeVodKey = null;
  let liveSavedTimeSec = 0;
  let captionsEnabled = true;
  let ttmlCues = [];
  let scenes = [];
  let lastSyncSentAt = 0;
  let pendingMetadataHandler = null;
  let isSwitchingSource = false;

  function formatSec(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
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
    scenes.forEach((sc, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isLast = idx === scenes.length - 1;
      const isActive = isTimeInRange(t, sc.startSec, sc.endSec, isLast);
      btn.className = `chapter-pill${isActive ? ' active' : ''}`;
      btn.textContent = `${formatSec(sc.startSec)} ${sc.badge}`;
      btn.title = sc.title;
      btn.addEventListener('click', () => {
        seekTo(sc.startSec);
      });
      chaptersRow.appendChild(btn);
    });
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
    const targetSec = Number.isFinite(parsedTime) ? Math.max(0, parsedTime) : liveSavedTimeSec;

    playbackMode = 'LIVE';
    activeVodKey = null;
    if (vodBanner) vodBanner.classList.add('hidden');
    if (deepLinkOverlay) deepLinkOverlay.classList.add('hidden');

    if (!video) return;
    isSwitchingSource = true;
    pendingMetadataHandler = () => {
      pendingMetadataHandler = null;
      isSwitchingSource = false;
      video.currentTime = targetSec;
      video.play().catch(() => {});
      updateCaptionOverlay();
      syncPlayback(
        true,
        notifyServer ? { mode: 'LIVE', activeVod: null, currentTimeSec: targetSec } : {}
      );
    };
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
    video.currentTime = targetSec;
    video.play().catch(() => {});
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
      } else if (
        targetMode === 'LIVE' &&
        video &&
        !isSwitchingSource &&
        typeof remoteSec === 'number' &&
        Math.abs((video.currentTime || 0) - remoteSec) > 2.5 &&
        video.readyState >= 1
      ) {
        video.currentTime = Math.max(0, remoteSec);
        updateCaptionOverlay();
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
      returnToLive(liveSavedTimeSec, true);
    });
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
        returnToLive(liveSavedTimeSec, true);
      }
    });
  }

  // WebSocket em tempo real
  const wsProto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${wsProto}://${location.host}`);
  ws.addEventListener('message', (event) => {
    try {
      const msg = JSON.parse(event.data);
      if (msg.type === 'TV_COMMAND') {
        if (msg.payload?.bounds) {
          applyVideoBounds(msg.payload.bounds);
        }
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
  });

  loadMediaMetadata().then(refreshState);

  return {
    seekTo,
    refreshState,
    applyVideoBounds,
  };
}
