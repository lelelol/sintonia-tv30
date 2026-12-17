import 'dotenv/config';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import QRCode from 'qrcode';
import { WebSocketServer } from 'ws';
import {
  AIConfigError,
  generateCompletion,
  getPublicAIConfig,
  updateRuntimeConfig,
} from './ai-provider.js';
import { verifyPrivacyReceipt } from './crypto-tokens.js';
import { BroadcasterRAG } from './rag-engine.js';
import {
  buildDeviceDescriptionXml,
  buildScpdXml,
  discoverSSDPActive,
  SSDP_MULTICAST_ADDR,
  SSDP_PORT,
  startSSDPResponder,
} from './ssdp-service.js';
import { TV30ProtocolState } from './tv30-protocol.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const SLIDES_DIR = path.join(ROOT_DIR, 'slides');

const PORT = Number(process.env.PORT || 3000);

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Servir frontend, mídia (com Range requests nativos, bloqueando .ttml direto) e slides
app.use(express.static(PUBLIC_DIR));
app.use(
  '/media',
  (req, res, next) => {
    if (req.path.toLowerCase().endsWith('.ttml')) {
      return res.status(403).json({
        code: 'PRIVACY_CONSENT_REQUIRED',
        error: 'Acesso direto a legendas TTML bloqueado. Utilize /api/media/ttml.',
      });
    }
    return next();
  },
  express.static(path.join(DATA_DIR, 'media'))
);
app.use('/slides', express.static(SLIDES_DIR));

app.get('/tv', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'tv.html')));
app.get('/phone', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'phone.html')));

const tvState = new TV30ProtocolState(path.join(DATA_DIR, 'state.json'));
const ragEngine = new BroadcasterRAG(DATA_DIR);

// Relógio da emissora: o sinal ao vivo anda com o tempo real, com ou sem alguém assistindo.
// Ao fim da grade gravada, a programação recomeça (reprise).
tvState.playback.liveEpochMs = Date.now();
tvState.playback.liveDurationSec = ragEngine.scenes.totalDurationSec;
tvState.playback.durationSec = ragEngine.scenes.totalDurationSec;

function liveEdgeSec() {
  const total = ragEngine.scenes.totalDurationSec;
  return Number((((Date.now() - tvState.playback.liveEpochMs) / 1000) % total).toFixed(2));
}

// No ao vivo só dá para voltar no tempo, nunca adiantar o que ainda não foi ao ar.
function clampToAired(sec) {
  return Math.min(Math.max(0, Number(sec) || 0), liveEdgeSec());
}

function livePatch(sec) {
  const scene = ragEngine.getSceneAt(sec);
  return {
    mode: 'LIVE',
    activeVod: null,
    url: '/media/jornal_sintonia.mp4',
    programId: scene.programId,
    programTitle: scene.programTitle,
    currentTimeSec: sec,
    paused: false,
  };
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

function broadcast(type, payload) {
  const msg = JSON.stringify({ type, payload });
  for (const client of wss.clients) {
    if (client.readyState === 1) {
      client.send(msg);
    }
  }
}

function isLocalTvRequest(req) {
  const addr = req.socket?.remoteAddress || req.ip || '';
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function isVirtualInterfaceName(name) {
  return /(vethernet|wsl|docker|vmware|virtualbox|vbox|hyper-v)/i.test(String(name || ''));
}

function isDockerOrVirtualSubnet(ip) {
  const match = String(ip || '').match(/^172\.(\d+)\./);
  if (!match) return false;
  const second = Number(match[1]);
  return second >= 17 && second <= 31;
}

function getLocalLanIp() {
  const nets = os.networkInterfaces();
  for (const [ifaceName, ifaceList] of Object.entries(nets)) {
    if (isVirtualInterfaceName(ifaceName)) continue;
    for (const net of ifaceList || []) {
      if (net.family === 'IPv4' && !net.internal && !isDockerOrVirtualSubnet(net.address)) {
        return net.address;
      }
    }
  }
  return '127.0.0.1';
}

function formatSec(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

// Canais abertos por handle: o celular pode reabrir o canal antes de o anterior terminar de fechar.
const openDeviceSockets = new Map();

wss.on('connection', (ws, req) => {
  const reqUrl = String(req?.url || '');
  const wsMatch = reqUrl.match(/^\/dtv\/remote-device\/ws\/([^/?#]+)/);
  let companionHandle = null;

  if (wsMatch) {
    companionHandle = decodeURIComponent(wsMatch[1]);
    if (!tvState.markWsConnected(companionHandle)) {
      ws.close(4003, 'Handle de dispositivo remoto inválido ou inativo.');
      return;
    }
    openDeviceSockets.set(companionHandle, (openDeviceSockets.get(companionHandle) || 0) + 1);
    broadcast('STATE_SYNC', {
      ...tvState.getSnapshot(),
      currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
    });
  }

  ws.send(
    JSON.stringify({
      type: 'STATE_SYNC',
      payload: {
        ...tvState.getSnapshot(),
        currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
      },
    })
  );

  if (companionHandle) {
    ws.on('close', () => {
      const remaining = (openDeviceSockets.get(companionHandle) || 1) - 1;
      if (remaining > 0) {
        openDeviceSockets.set(companionHandle, remaining);
        return; // ainda há um canal aberto: continua ACTIVE
      }
      openDeviceSockets.delete(companionHandle);
      tvState.markWsDisconnected(companionHandle);
      broadcast('STATE_SYNC', {
        ...tvState.getSnapshot(),
        currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
      });
    });
  }
});

// ==========================================
// 1. Endpoints Protocolo TV 3.0 (NBR 25608)
// ==========================================

app.get('/tv/device-description.xml', (_req, res) => {
  const xml = buildDeviceDescriptionXml({
    receiverUuid: tvState.receiverUuid,
    receiverId: tvState.receiverId,
    receiverName: tvState.receiverName,
    baseUrl: `http://${getLocalLanIp()}:${PORT}`,
  });
  res.type('application/xml').send(xml);
});

app.get('/tv/scpd.xml', (_req, res) => {
  res.type('application/xml').send(buildScpdXml());
});

app.get('/tv/prrd.xml', (_req, res) => {
  const prrdPath = path.join(DATA_DIR, 'broadcaster', 'prrd.xml');
  if (!fs.existsSync(prrdPath)) {
    return res.status(404).type('text/plain').send('prrd.xml não encontrado.');
  }
  const xml = fs.readFileSync(prrdPath, 'utf-8');
  return res.type('application/xml').send(xml);
});

app.get('/tv/ssdp-discover', async (_req, res) => {
  try {
    const ssdp = await discoverSSDPActive({ timeoutMs: 1500 });
    tvState.markDiscovered({
      transport: ssdp.transport,
      rttMs: ssdp.rttMs,
      xmlLocation: ssdp.xmlLocation,
    });
    broadcast('STATE_SYNC', {
      ...tvState.getSnapshot(),
      currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
    });
    return res.json({
      receiverName: tvState.receiverName,
      st: ssdp.st,
      usn: ssdp.usn,
      server: ssdp.server,
      transport: ssdp.transport,
      rttMs: ssdp.rttMs,
      xmlLocation: ssdp.xmlLocation,
      headers: ssdp.headers,
      rawRequest: ssdp.rawRequest,
      rawResponse: ssdp.rawResponse,
    });
  } catch (err) {
    return res.status(502).json({
      error: `Falha na descoberta SSDP UDP: ${err.message}`,
    });
  }
});

function handlePairingRequest(req, res) {
  const result = tvState.requestPairing(req.body?.deviceName || 'Smartphone Sintonia');
  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }
  broadcast('PAIRING_REQUESTED', {
    ...tvState.getSnapshot(),
    currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
  });
  return res.json(result);
}

app.post('/tv/pairing/request', handlePairingRequest);
app.post('/dtv/authorize', handlePairingRequest);

app.post('/tv/pairing/approve', (req, res) => {
  if (!isLocalTvRequest(req)) {
    return res.status(403).json({ error: 'Aprovação permitida apenas na interface local da TV.' });
  }
  const approved = tvState.approvePairing();
  if (!approved.ok) {
    return res.status(approved.status).json({ error: approved.error });
  }
  broadcast('PAIRING_APPROVED', {
    ...tvState.getSnapshot(),
    pairingSessionId: approved.pairingSessionId,
    currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
  });
  return res.json(approved);
});

app.post('/tv/pairing/reject', (req, res) => {
  if (!isLocalTvRequest(req)) {
    return res.status(403).json({ error: 'Recusa permitida apenas na interface local da TV.' });
  }
  const rejected = tvState.rejectPairing();
  if (!rejected.ok) {
    return res.status(rejected.status).json({ error: rejected.error });
  }
  broadcast('PAIRING_REJECTED', {
    ...rejected,
    currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
  });
  return res.json(rejected);
});

function handleClaimPairingTokens(req, res) {
  const pairingSessionId =
    req.body?.pairingSessionId || req.query?.pairingSessionId || req.headers['x-pairing-session-id'];
  const pairingSecret =
    req.body?.pairingSecret || req.query?.pairingSecret || req.headers['x-pairing-secret'];

  const claimed = tvState.claimPairingTokens({ pairingSessionId, pairingSecret });
  if (!claimed.ok) {
    return res.status(claimed.status).json({ error: claimed.error });
  }
  return res.json(claimed);
}

app.post('/tv/pairing/claim', handleClaimPairingTokens);
app.get('/dtv/token', handleClaimPairingTokens);

function handleRegisterRemoteDevice(req, res) {
  const { accessToken: headerAccess, bindToken: headerBind } = tvState.extractTokens(req);
  const accessToken = headerAccess || req.body?.accessToken;
  const bindToken = headerBind || req.body?.bindToken;
  const result = tvState.registerRemoteDevice({
    accessToken,
    bindToken,
    deviceName: req.body?.deviceName,
    deviceClass: req.body?.deviceClass,
    supportedFormats: req.body?.supportedFormats,
    recognizableEvents: req.body?.recognizableEvents,
    capabilities: req.body?.capabilities,
  });

  if (!result.ok) {
    return res.status(result.status).json({ error: result.error });
  }

  broadcast('STATE_SYNC', {
    ...tvState.getSnapshot(),
    currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
  });

  const lanIp = getLocalLanIp();
  const wsUrl = `ws://${lanIp}:${PORT}/dtv/remote-device/ws/${result.handle}`;
  return res
    .status(201)
    .location(`/dtv/remote-device/${result.handle}`)
    .json({
      ok: true,
      handle: result.handle,
      url: wsUrl,
      rdwfState: result.rdwfState,
      registeredDevice: result.registeredDevice,
    });
}

app.post('/dtv/remote-device', handleRegisterRemoteDevice);
app.post('/tv/remote-device', handleRegisterRemoteDevice);

app.get('/dtv/remote-device', (req, res) => {
  if (!isLocalTvRequest(req)) {
    const auth = tvState.validateAuthorizedRequest(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ code: auth.code, error: auth.error });
    }
  }
  return res.json({
    rdwfState: tvState.rdwfState,
    registeredDevice: tvState.registeredDevice,
  });
});

app.delete('/dtv/remote-device/:handle', (req, res) => {
  if (!isLocalTvRequest(req)) {
    const auth = tvState.validateAuthorizedRequest(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ code: auth.code, error: auth.error });
    }
  }
  if (!tvState.registeredDevice?.handle || req.params.handle !== tvState.registeredDevice.handle) {
    return res.status(404).json({ error: 'Handle de dispositivo remoto não encontrado.' });
  }
  const snapshot = tvState.revokeDevice();
  broadcast('DEVICE_REVOKED', {
    ...snapshot,
    currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
  });
  return res.json({ ok: true, ...snapshot });
});

app.post('/tv/remote-device/revoke', (req, res) => {
  const auth = tvState.validateAuthorizedRequest(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ code: auth.code, error: auth.error });
  }
  const snapshot = tvState.revokeDevice();
  broadcast('DEVICE_REVOKED', {
    ...snapshot,
    currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
  });
  return res.json(snapshot);
});

app.post('/tv/admin/revoke', (req, res) => {
  if (!isLocalTvRequest(req)) {
    return res.status(403).json({ error: 'Revogação administrativa permitida apenas na interface local da TV.' });
  }
  const snapshot = tvState.revokeDevice();
  broadcast('DEVICE_REVOKED', {
    ...snapshot,
    currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
  });
  return res.json(snapshot);
});

app.get('/tv/state', async (req, res) => {
  const lanIp = getLocalLanIp();
  const phoneUrl = `http://${lanIp}:${PORT}/phone`;
  const qrSvg = await QRCode.toString(phoneUrl, {
    type: 'svg',
    margin: 1,
    color: { dark: '#0E1626', light: '#FFFFFF' },
  });

  res.json({
    ...tvState.getSnapshot(),
    currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
    phoneUrl,
    tvUrl: `http://${lanIp}:${PORT}/tv`,
    prrdUrl: '/tv/prrd.xml',
    deviceXmlUrl: '/tv/device-description.xml',
    ssdpEndpoint: `${SSDP_MULTICAST_ADDR}:${SSDP_PORT}`,
    qrSvg,
  });
});

app.get('/tv/privacy', (_req, res) => {
  res.json(tvState.privacy);
});

app.get('/tv/privacy/receipts', (req, res) => {
  if (!isLocalTvRequest(req)) {
    const auth = tvState.validateAuthorizedRequest(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ code: auth.code, error: auth.error });
    }
  }
  const receipts = tvState.privacyReceipts.map((receipt) => ({
    ...receipt,
    verified: verifyPrivacyReceipt(receipt, tvState.receiverSecret),
  }));
  return res.json({
    count: receipts.length,
    prrdSha256: tvState.prrdSha256,
    receipts,
  });
});

app.get('/dtv/bind-context', (req, res) => {
  if (!isLocalTvRequest(req)) {
    const auth = tvState.validateAuthorizedRequest(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ code: auth.code, error: auth.error });
    }
  }
  return res.json({ ok: true, bindContext: tvState.bindContext });
});

app.post('/dtv/bind-context', (req, res) => {
  const auth = tvState.validateAuthorizedRequest(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ code: auth.code, error: auth.error });
  }
  tvState.bindContext = req.body && typeof req.body === 'object' ? req.body : {};
  return res.json({ ok: true, bindContext: tvState.bindContext });
});

app.delete('/dtv/bind-context', (req, res) => {
  const auth = tvState.validateAuthorizedRequest(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ code: auth.code, error: auth.error });
  }
  tvState.bindContext = null;
  return res.json({ ok: true, bindContext: null });
});

app.put('/tv/privacy', (req, res) => {
  const auth = tvState.validateAuthorizedRequest(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ code: auth.code, error: auth.error });
  }
  const updated = tvState.updatePrivacy(req.body || {});
  broadcast('PRIVACY_UPDATED', updated);
  broadcast('STATE_SYNC', {
    ...tvState.getSnapshot(),
    currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
  });
  res.json(updated);
});

app.post('/tv/player/sync', (req, res) => {
  if (!isLocalTvRequest(req)) {
    return res.status(403).json({ error: 'Sincronização direta do player permitida apenas na interface local da TV.' });
  }
  tvState.updatePlayback(req.body || {});
  const currentScene = ragEngine.getSceneAt(tvState.playback.currentTimeSec);
  if (tvState.playback.mode === 'LIVE') {
    tvState.updatePlayback({ programId: currentScene.programId, programTitle: currentScene.programTitle });
  }
  // Quanto a TV está atrás do sinal ao vivo (o celular mostra "Voltar ao ao vivo" quando passa de alguns segundos).
  tvState.playback.behindLiveSec = Math.max(0, Math.round(liveEdgeSec() - tvState.playback.currentTimeSec));
  broadcast('PLAYBACK_SYNC', {
    playback: tvState.playback,
    currentScene,
  });
  return res.json({ playback: tvState.playback, currentScene });
});

// Atalho do apresentador: coloca o relógio da emissora num ponto da grade (simula chegar atrasado).
app.post('/tv/live/clock', (req, res) => {
  if (!isLocalTvRequest(req)) {
    return res.status(403).json({ error: 'Ajuste do relógio permitido apenas na interface local da TV.' });
  }
  const total = ragEngine.scenes.totalDurationSec;
  const edgeSec = Math.min(total - 1, Math.max(0, Number(req.body?.edgeSec) || 0));
  tvState.playback.liveEpochMs = Date.now() - edgeSec * 1000;
  tvState.updatePlayback(livePatch(edgeSec));
  broadcast('TV_COMMAND', { action: 'returnToLive', timeSec: edgeSec, liveEpochMs: tvState.playback.liveEpochMs });
  broadcast('PLAYBACK_SYNC', {
    playback: tvState.playback,
    currentScene: ragEngine.getSceneAt(edgeSec),
  });
  return res.json({ ok: true, edgeSec, playback: tvState.playback });
});

function resolveDeepLink(uri, contentId) {
  const rawUri = String(uri || '').trim();
  if (rawUri.startsWith('sintonia://live/')) {
    let timeSec = null;
    try {
      const parsed = new URL(rawUri);
      const tParam = parsed.searchParams.get('t');
      if (tParam !== null && !Number.isNaN(Number(tParam))) {
        timeSec = Math.max(0, Number(tParam));
      }
    } catch {
      // Ignora erro de parse
    }
    return { kind: 'LIVE', timeSec, deepLink: rawUri };
  }

  const foundItem =
    ragEngine.catalog.items.find(
      (c) => (contentId && c.id === contentId) || (rawUri && c.deepLink === rawUri)
    ) || null;
  return { kind: 'VOD', item: foundItem, deepLink: rawUri || foundItem?.deepLink || null };
}

function handleMediaPlayerCommand(req, res) {
  const auth = tvState.validateAuthorizedRequest(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ code: auth.code, error: auth.error });
  }

  const body = req.body || {};
  const { action, timeSec, positionSec, deepLink, url, title, contentId, bounds, state, captionsEnabled } = body;

  if (action === 'seekTo' || (action === undefined && typeof (positionSec ?? timeSec) === 'number' && !deepLink && !url)) {
    const targetSec = clampToAired(positionSec ?? timeSec);
    tvState.updatePlayback({
      ...livePatch(targetSec),
      ...(bounds ? { bounds } : {}),
      ...(typeof captionsEnabled === 'boolean' ? { captionsEnabled } : {}),
    });
    tvState.addLog(
      'PHONE -> TV',
      'MediaPlayer 1 (seekTo)',
      'Anexo C · Player',
      `Segunda tela direcionou TV para ${formatSec(targetSec)}.`,
      { timeSec: targetSec }
    );
    broadcast('TV_COMMAND', { action: 'seekTo', timeSec: targetSec });
    broadcast('PLAYBACK_SYNC', {
      playback: tvState.playback,
      currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
    });
    return res.json({ ok: true, action: 'seekTo', timeSec: targetSec, player: tvState.playback });
  }

  if (action === 'openDeepLink' || deepLink || (url && String(url).startsWith('sintonia://'))) {
    const targetUri = deepLink || url;
    const resolved = resolveDeepLink(targetUri, contentId);

    if (resolved.kind === 'LIVE') {
      const resumeSec = resolved.timeSec !== null ? clampToAired(resolved.timeSec) : liveEdgeSec();
      tvState.updatePlayback({
        ...livePatch(resumeSec),
        ...(bounds ? { bounds } : {}),
      });
      tvState.addLog(
        'PHONE -> TV',
        'MediaPlayer 1 (DeepLink LIVE)',
        'TV 3.0 Deep Linking',
        `Deep link ao vivo acionado (${resolved.deepLink}) em ${formatSec(resumeSec)}.`,
        { deepLink: resolved.deepLink, timeSec: resumeSec }
      );
      broadcast('TV_COMMAND', { action: 'returnToLive', timeSec: resumeSec, deepLink: resolved.deepLink });
      broadcast('PLAYBACK_SYNC', {
        playback: tvState.playback,
        currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
      });
      return res.json({ ok: true, action: 'returnToLive', timeSec: resumeSec, player: tvState.playback });
    }

    const foundItem = resolved.item;
    const item = foundItem || { title, deepLink: targetUri, type: 'CONTEÚDO' };
    const playbackPatch = {
      mode: item?.mediaUrl ? 'VOD' : tvState.playback.mode,
      activeVod: foundItem,
      paused: false,
      ...(item?.mediaUrl ? { url: item.mediaUrl } : {}),
      ...(item?.title ? { programTitle: item.title } : {}),
      ...(item?.id ? { programId: item.id } : {}),
      ...(bounds ? { bounds } : {}),
    };
    if (tvState.playback.mode === 'LIVE') {
      playbackPatch.liveSavedTimeSec = tvState.playback.currentTimeSec;
    }
    tvState.updatePlayback(playbackPatch);
    tvState.addLog(
      'PHONE -> TV',
      'MediaPlayer 1 (DeepLink VOD)',
      'TV 3.0 Deep Linking',
      `Segunda tela abriu conteúdo "${item?.title || title || targetUri}" na TV.`,
      { deepLink: item?.deepLink || targetUri }
    );
    broadcast('TV_COMMAND', { action: 'openDeepLink', item });
    broadcast('PLAYBACK_SYNC', {
      playback: tvState.playback,
      currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
    });
    return res.json({ ok: true, action: 'openDeepLink', item, player: tvState.playback });
  }

  if (action === 'returnToLive') {
    const resumeSec = liveEdgeSec();
    tvState.updatePlayback({
      ...livePatch(resumeSec),
      ...(bounds ? { bounds } : {}),
    });
    tvState.addLog(
      'PHONE -> TV',
      'MediaPlayer 1 (returnToLive)',
      'Anexo C · Player',
      `Segunda tela retornou a TV para transmissão ao vivo em ${formatSec(resumeSec)}.`,
      { timeSec: resumeSec }
    );
    broadcast('TV_COMMAND', { action: 'returnToLive', timeSec: resumeSec });
    broadcast('PLAYBACK_SYNC', {
      playback: tvState.playback,
      currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
    });
    return res.json({ ok: true, action: 'returnToLive', timeSec: resumeSec, player: tvState.playback });
  }

  if (state || bounds || typeof captionsEnabled === 'boolean' || url) {
    tvState.updatePlayback({ state, bounds, captionsEnabled, url });
    broadcast('PLAYBACK_SYNC', {
      playback: tvState.playback,
      currentScene: ragEngine.getSceneAt(tvState.playback.currentTimeSec),
    });
    return res.json({ ok: true, player: tvState.playback });
  }

  return res.status(400).json({ error: 'Comando inválido. Use seekTo, openDeepLink, returnToLive ou propriedades do player.' });
}

app.get('/dtv/mediaplayers', (req, res) => {
  if (!isLocalTvRequest(req)) {
    const auth = tvState.validateAuthorizedRequest(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ code: auth.code, error: auth.error });
    }
  }
  return res.json({ mediaPlayers: [tvState.playback] });
});

app.get('/dtv/mediaplayers/1', (req, res) => {
  if (!isLocalTvRequest(req)) {
    const auth = tvState.validateAuthorizedRequest(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ code: auth.code, error: auth.error });
    }
  }
  return res.json(tvState.playback);
});

app.put('/dtv/mediaplayers/1', handleMediaPlayerCommand);
app.post('/dtv/mediaplayers/1', handleMediaPlayerCommand);
app.post('/tv/player/command', handleMediaPlayerCommand);

// ==========================================
// 2. Mídia Real & Base da Emissora
// ==========================================

app.get('/api/media/ttml', (req, res) => {
  if (!isLocalTvRequest(req)) {
    const auth = tvState.validateAuthorizedRequest(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ code: auth.code, error: auth.error });
    }
    if (!tvState.privacy.allowCaptionsContext) {
      return res.status(403).json({
        code: 'PRIVACY_CONSENT_REQUIRED',
        error: 'Privacy Manager bloqueou o acesso às legendas TTML.',
      });
    }
  }
  if (req.query.format === 'xml') {
    res.type('application/ttml+xml; charset=utf-8').send(ragEngine.ttml.rawXml);
    return;
  }
  return res.json({
    title: ragEngine.ttml.title,
    cuesCount: ragEngine.ttml.cues.length,
    cues: ragEngine.ttml.cues,
  });
});

app.get('/api/broadcaster/overview', (req, res) => {
  if (!isLocalTvRequest(req)) {
    const auth = tvState.validateAuthorizedRequest(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ code: auth.code, error: auth.error });
    }
    if (!tvState.privacy.allowBroadcasterRAG) {
      return res.status(403).json({
        code: 'PRIVACY_CONSENT_REQUIRED',
        error: 'Privacy Manager bloqueou o acesso à base da emissora.',
      });
    }
  }
  return res.json(ragEngine.getOverview());
});

app.get('/api/rag/search', async (req, res) => {
  if (!isLocalTvRequest(req)) {
    const auth = tvState.validateAuthorizedRequest(req);
    if (!auth.ok) {
      return res.status(auth.status).json({ code: auth.code, error: auth.error });
    }
    if (!tvState.privacy.allowBroadcasterRAG) {
      return res.status(403).json({
        code: 'PRIVACY_CONSENT_REQUIRED',
        error: 'Privacy Manager bloqueou consultas ao RAG da emissora.',
      });
    }
  }
  const q = String(req.query.q || '').trim();
  const t = Number(req.query.t ?? tvState.playback.currentTimeSec) || 0;
  if (!q) {
    return res.status(400).json({ error: 'Informe o parâmetro ?q=' });
  }
  const retrieval = await ragEngine.retrieve(q, {
    currentTimeSec: t,
    topK: 6,
    allowCaptionsContext: tvState.privacy.allowCaptionsContext,
  });
  return res.json({
    query: q,
    mode: retrieval.mode,
    outOfScope: retrieval.outOfScope,
    currentScene: retrieval.currentScene,
    results: retrieval.results.map((r) => ({
      id: r.doc.id,
      sourceType: r.doc.sourceType,
      title: r.doc.title,
      score: r.score,
      text: r.doc.text,
      metadata: r.doc.metadata,
    })),
  });
});

// ==========================================
// 3. Configuração & Endpoints de IA Real
// ==========================================

app.get('/api/config/ai', (_req, res) => {
  res.json(getPublicAIConfig());
});

app.post('/api/config/ai', (req, res) => {
  if (!isLocalTvRequest(req)) {
    return res.status(403).json({ error: 'Configuração de IA permitida apenas na interface local da TV.' });
  }
  const updated = updateRuntimeConfig(req.body || {});
  tvState.addLog(
    'SYSTEM',
    'AI_CONFIG',
    'Motor de IA',
    `Provedor de IA configurado: ${updated.provider} (${updated.activeModel}).`
  );
  broadcast('AI_CONFIG_UPDATED', updated);
  return res.json(updated);
});

app.post('/api/ai/catchup', async (req, res) => {
  const auth = tvState.validateAuthorizedRequest(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ code: auth.code, error: auth.error });
  }

  if (!tvState.privacy.allowCaptionsContext) {
    return res.status(403).json({
      code: 'PRIVACY_CONSENT_REQUIRED',
      error:
        'Privacy Manager bloqueou o acesso às legendas TTML. Ative "Permitir leitura de legendas" na aba Privacidade.',
    });
  }

  const requestedTimeSec = Number(req.body?.currentTimeSec ?? tvState.playback.currentTimeSec) || 0;
  const currentTimeSec =
    tvState.playback.currentTimeSec > 0
      ? Math.min(requestedTimeSec, tvState.playback.currentTimeSec)
      : requestedTimeSec;
  const payload = ragEngine.buildCatchupPayload(currentTimeSec);

  if (payload.cues.length === 0) {
    return res.status(400).json({
      code: 'NO_CAPTIONS_YET',
      error: 'O programa acabou de começar. Peça o resumo de novo daqui a alguns segundos.',
    });
  }

  const cuesText = payload.cues
    .map((c) => `[${formatSec(c.beginSec)} - ${formatSec(c.endSec)}] (${c.role}): ${c.text}`)
    .join('\n');

  const scenesList = payload.scenesSeen
    .map((s) => `- ${s.id} | início: ${s.startSec}s (${formatSec(s.startSec)}) | ${s.chapter}: ${s.title}`)
    .join('\n');

  const catalogCandidates = tvState.privacy.allowHistoryRecommendations
    ? payload.relatedCatalog
        .map((c) => `- id: "${c.id}" | tipo: ${c.type} | titulo: "${c.title}" | deepLink: "${c.deepLink}" | ligado ao trecho perdido: ${c.becauseOf} | sinopse: ${c.synopsis}`)
        .join('\n')
    : 'RECOMENDACOES_DESABILITADAS_PELO_USUARIO';

  const systemPrompt = `Você é o copiloto de segunda tela "Sintonia" integrado a um receptor TV 3.0 (DTV+).
Sua tarefa é gerar o recurso "O que eu perdi?" estritamente a partir das legendas TTML e metadados reais da emissora fornecidos abaixo.
REGRAS:
1. Nunca invente fatos que não estejam nas legendas ou metadados fornecidos.
2. Escreva em português do Brasil, claro, objetivo e acolhedor.
3. Responda EXCLUSIVAMENTE em JSON válido com o esquema exato:
{
  "resumoGeral": "parágrafo curto resumindo o que já passou até o momento atual",
  "topicosPerdidos": ["tópico 1", "tópico 2"],
  "momentosChave": [
    { "titulo": "título curto do trecho", "startSec": 0, "motivo": "por que vale rever" }
  ],
  "recomendacoesEngajamento": [
    { "catalogId": "id exato da lista", "titulo": "título", "tipo": "ESPECIAL|NOVELA|DOCUMENTÁRIO|ESPORTE|FILME|DEBATE", "deepLink": "deepLink exato", "motivo": "uma frase ligando o conteúdo ao trecho que a pessoa perdeu" }
  ]
}
4. Use apenas os valores de startSec presentes nas cenas listadas e apenas os catalogId/deepLink exatos da lista fornecida.
5. O objetivo é fazer quem chegou atrasado continuar assistindo: em "momentosChave", escolha os trechos mais interessantes para rever; em "recomendacoesEngajamento", sugira até 3 conteúdos da emissora, cada um com um "motivo" que cite o trecho perdido.
6. Se as recomendações estiverem desabilitadas pelo usuário, retorne "recomendacoesEngajamento": [].`;

  const userPrompt = `Programa: ${payload.programTitle} (${payload.channel})
Momento atual da TV: ${payload.currentTimeFormatted} (${payload.currentTimeSec}s)

LEGENDAS TTML CAPTURADAS ATÉ AGORA:
${cuesText}

CENAS JÁ EXIBIDAS:
${scenesList}

CONTEÚDOS RELACIONADOS DO CATÁLOGO DA EMISSORA PARA ENGAJAMENTO:
${catalogCandidates}`;

  try {
    const aiResult = await generateCompletion({
      systemPrompt,
      userPrompt,
      expectJson: true,
      temperature: 0.2,
    });

    const parsed = aiResult.json || {};
    const safeRecommendations = tvState.privacy.allowHistoryRecommendations
      ? buildCatchupRecommendations(payload.relatedCatalog, parsed.recomendacoesEngajamento)
      : [];

    const safeMoments = (Array.isArray(parsed.momentosChave) ? parsed.momentosChave : [])
      .slice(0, 3)
      .map((m) => ({
        titulo: m.titulo || 'Trecho do programa',
        startSec: Math.max(0, Math.min(payload.currentTimeSec, Number(m.startSec) || 0)),
        motivo: m.motivo || '',
      }));

    tvState.addLog(
      'IA -> PHONE',
      'POST /api/ai/catchup',
      'O que eu perdi? (LLM)',
      `Resumo gerado em ${aiResult.latencyMs}ms via ${aiResult.model} com ${payload.cuesCount} cues TTML.`
    );

    return res.json({
      currentTimeSec: payload.currentTimeSec,
      currentTimeFormatted: payload.currentTimeFormatted,
      cuesProcessed: payload.cuesCount,
      recommendationsEnabled: tvState.privacy.allowHistoryRecommendations,
      programTitle: payload.programTitle,
      aSeguir: payload.upNext,
      resumoGeral: parsed.resumoGeral || '',
      topicosPerdidos: Array.isArray(parsed.topicosPerdidos) ? parsed.topicosPerdidos : [],
      momentosChave: safeMoments,
      recomendacoesEngajamento: safeRecommendations,
      telemetry: {
        provider: aiResult.provider,
        model: aiResult.model,
        latencyMs: aiResult.latencyMs,
      },
    });
  } catch (err) {
    if (err instanceof AIConfigError) {
      return res.status(503).json({ code: err.code, error: err.message });
    }
    return res.status(500).json({ code: 'AI_EXECUTION_ERROR', error: err.message });
  }
});

app.post('/api/ai/ask', async (req, res) => {
  const auth = tvState.validateAuthorizedRequest(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ code: auth.code, error: auth.error });
  }

  if (!tvState.privacy.allowBroadcasterRAG) {
    return res.status(403).json({
      code: 'PRIVACY_CONSENT_REQUIRED',
      error:
        'Privacy Manager bloqueou consultas ao RAG da emissora. Ative "Permitir busca na base da emissora" na aba Privacidade.',
    });
  }

  const question = String(req.body?.question || '').trim();
  const currentTimeSec = Number(req.body?.currentTimeSec ?? tvState.playback.currentTimeSec) || 0;
  if (!question) {
    return res.status(400).json({ error: 'Digite uma pergunta.' });
  }

  try {
    const retrieval = await ragEngine.retrieve(question, {
      currentTimeSec,
      topK: 6,
      allowCaptionsContext: tvState.privacy.allowCaptionsContext,
    });

    if (retrieval.outOfScope || retrieval.results.length === 0) {
      tvState.addLog(
        'RAG -> PHONE',
        'POST /api/ai/ask',
        'Pergunte à TV (Guardrail)',
        `Pergunta fora da base da emissora bloqueada pelo RAG: "${question.slice(0, 60)}".`
      );
      return res.json({
        question,
        grounded: false,
        answer:
          'Não encontrei informações sobre isso na base oficial da Rede Sintonia.',
        sources: [],
        actions: [],
        telemetry: {
          provider: 'rag-guardrail',
          model: 'broadcaster-only-filter',
          ragMode: retrieval.mode,
          latencyMs: 2,
        },
      });
    }

    const contextBlock = retrieval.results
      .map(
        (r, i) =>
          `[FONTE ${i + 1} | ${r.doc.sourceType} | score=${r.score}] ${r.doc.title}\n${r.doc.text}`
      )
      .join('\n\n');

    const systemPrompt = `Você é o assistente "Pergunte à TV" do aplicativo Sintonia (TV 3.0).
REGRAS ESTRITAS DE RAG:
1. Responda EXCLUSIVAMENTE com base nas FONTES DA EMISSORA fornecidas abaixo.
2. Nunca use conhecimento externo e nunca invente dados, horários, nomes ou resultados.
3. Se as fontes não responderem à pergunta, diga claramente que a informação não consta na base da emissora.
4. Responda em português do Brasil, de forma direta e amigável (máximo 4 frases), citando naturalmente as fontes quando útil.`;

    const userPrompt = `CENA ATUAL NA TV (${formatSec(currentTimeSec)}): ${retrieval.currentScene.chapter} — ${retrieval.currentScene.title}

PERGUNTA DO TELESPECTADOR:
${question}

FONTES DA EMISSORA RECUPERADAS PELO RAG:
${contextBlock}`;

    const aiResult = await generateCompletion({
      systemPrompt,
      userPrompt,
      expectJson: false,
      temperature: 0.1,
    });

    // Gerar ações clicáveis reais baseadas nos documentos recuperados
    const actions = buildRagActions(retrieval.results, {
      allowHistoryRecommendations: tvState.privacy.allowHistoryRecommendations,
      question,
    });

    tvState.addLog(
      'RAG + IA -> PHONE',
      'POST /api/ai/ask',
      'Pergunte à TV (RAG)',
      `Pergunta respondida via ${aiResult.model} com ${retrieval.results.length} fontes (${retrieval.mode}) em ${aiResult.latencyMs}ms.`
    );

    return res.json({
      question,
      grounded: true,
      answer: aiResult.text,
      sources: mapRagSources(retrieval.results),
      actions,
      news: buildRelatedNews(retrieval.results, question),
      telemetry: {
        provider: aiResult.provider,
        model: aiResult.model,
        ragMode: retrieval.mode,
        latencyMs: aiResult.latencyMs,
      },
    });
  } catch (err) {
    if (err instanceof AIConfigError) {
      return res.status(503).json({ code: err.code, error: err.message });
    }
    return res.status(500).json({ code: 'AI_EXECUTION_ERROR', error: err.message });
  }
});

/**
 * Monta ações clicáveis (seekTo / openDeepLink) a partir dos documentos recuperados pelo RAG.
 */
function buildRagActions(results, { allowHistoryRecommendations = true, question = '' } = {}) {
  const actions = [];
  const seenActions = new Set();
  // Pergunta sobre uma pessoa: primeiro, os conteúdos da emissora em que ela aparece.
  if (allowHistoryRecommendations) {
    for (const item of ragEngine.findByMention(question).catalog.slice(0, 2)) {
      seenActions.add(`dl:${item.deepLink}`);
      actions.push({
        type: 'openDeepLink',
        label: `Assistir na TV: ${item.title}`,
        deepLink: item.deepLink,
        contentId: item.id,
        title: item.title,
      });
    }
  }
  for (const r of results) {
    const m = r.doc.metadata || {};
    if (allowHistoryRecommendations && m.deepLink && !seenActions.has(`dl:${m.deepLink}`)) {
      seenActions.add(`dl:${m.deepLink}`);
      actions.push({
        type: 'openDeepLink',
        label: `Abrir na TV: ${m.title || r.doc.title}`,
        deepLink: m.deepLink,
        contentId: m.catalogId || m.programId || null,
        title: m.title || r.doc.title,
      });
    }
    if (actions.length >= 4) break;
  }
  return actions.slice(0, 4);
}

/**
 * Notícias da emissora sobre o assunto ou a pessoa da pergunta (ex.: um político).
 */
function buildRelatedNews(results, question) {
  const byId = new Map(ragEngine.news.articles.map((a) => [a.id, a]));
  const ids = [
    ...ragEngine.findByMention(question).news.map((a) => a.id),
    ...results.filter((r) => r.doc.sourceType === 'NOTICIA').map((r) => r.doc.metadata.articleId),
  ];
  return [...new Set(ids)].slice(0, 3).map((id) => {
    const a = byId.get(id);
    return { id: a.id, category: a.category, title: a.title, summary: a.summary };
  });
}

/**
 * Sugestões do "O que eu perdi?": as escolhidas pela IA (só ids válidos do catálogo) e,
 * se vierem menos de 2, completa com os conteúdos ligados aos trechos perdidos.
 */
function buildCatchupRecommendations(relatedCatalog, aiPicks) {
  const byId = new Map(relatedCatalog.map((c) => [c.id, c]));
  const picks = (Array.isArray(aiPicks) ? aiPicks : []).filter((r) => byId.has(r?.catalogId));
  const chosen = new Map(picks.map((r) => [r.catalogId, r.motivo]));
  if (chosen.size < 2) {
    for (const c of relatedCatalog) if (!chosen.has(c.id)) chosen.set(c.id, '');
  }
  return [...chosen.entries()].slice(0, 3).map(([id, motivo]) => {
    const c = byId.get(id);
    return {
      catalogId: c.id,
      titulo: c.title,
      tipo: c.type,
      deepLink: c.deepLink,
      origem: c.becauseOf,
      motivo: motivo || c.synopsis,
    };
  });
}

/**
 * Formata os documentos do RAG para exibição de fontes no app do celular.
 */
function mapRagSources(results) {
  return results.map((r) => ({
    id: r.doc.id,
    sourceType: r.doc.sourceType,
    title: r.doc.title,
    score: r.score,
    excerpt: r.doc.text.slice(0, 180) + (r.doc.text.length > 180 ? '...' : ''),
  }));
}

app.post('/api/edge/catchup-context', (req, res) => {
  const auth = tvState.validateAuthorizedRequest(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ code: auth.code, error: auth.error });
  }

  if (!tvState.privacy.allowCaptionsContext) {
    return res.status(403).json({
      code: 'PRIVACY_CONSENT_REQUIRED',
      error:
        'Privacy Manager bloqueou o acesso às legendas TTML. Ative "Permitir leitura de legendas" na aba Privacidade.',
    });
  }

  const requestedTimeSec = Number(req.body?.currentTimeSec ?? tvState.playback.currentTimeSec) || 0;
  const currentTimeSec =
    tvState.playback.currentTimeSec > 0
      ? Math.min(requestedTimeSec, tvState.playback.currentTimeSec)
      : requestedTimeSec;
  const payload = ragEngine.buildCatchupPayload(currentTimeSec);

  if (payload.cues.length === 0) {
    return res.status(400).json({
      code: 'NO_CAPTIONS_YET',
      error: 'O programa acabou de começar. Peça o resumo de novo daqui a alguns segundos.',
    });
  }

  const cuesText = payload.cues
    .map((c) => `[${formatSec(c.beginSec)}] (${c.role}): ${c.text}`)
    .join('\n');

  const scenesList = payload.scenesSeen
    .map((s) => `- ${formatSec(s.startSec)} | ${s.chapter}: ${s.title}`)
    .join('\n');

  const systemPrompt = `Você é o copiloto "Sintonia" (TV 3.0) rodando localmente no celular.
Resuma o que já passou no programa usando APENAS as legendas TTML e cenas abaixo.
Regras:
- Não invente fatos fora do texto fornecido.
- Responda EXCLUSIVAMENTE em JSON válido compacto com o esquema exato:
{
  "resumoGeral": "parágrafo curto resumindo o que já passou",
  "topicosPerdidos": ["tópico 1", "tópico 2"]
}`;

  const userPrompt = `Programa: ${payload.programTitle} (${payload.currentTimeFormatted})

CENAS EXIBIDAS:
${scenesList}

LEGENDAS TTML ATÉ ${payload.currentTimeFormatted}:
${cuesText}`;

  tvState.addLog(
    'EDGE -> PHONE',
    'POST /api/edge/catchup-context',
    'Edge WebGPU (TTML)',
    `Contexto TTML (${payload.cuesCount} cues até ${payload.currentTimeFormatted}) enviado para inferência local WebGPU.`
  );

  return res.json({
    programTitle: payload.programTitle,
    currentTimeSec: payload.currentTimeSec,
    currentTimeFormatted: payload.currentTimeFormatted,
    cuesProcessed: payload.cuesCount,
    recommendationsEnabled: tvState.privacy.allowHistoryRecommendations,
    scenesSeen: payload.scenesSeen,
    recomendacoesEngajamento: tvState.privacy.allowHistoryRecommendations
      ? buildCatchupRecommendations(payload.relatedCatalog, [])
      : [],
    aSeguir: payload.upNext,
    systemPrompt,
    userPrompt,
  });
});

app.post('/api/edge/ask-context', async (req, res) => {
  const auth = tvState.validateAuthorizedRequest(req);
  if (!auth.ok) {
    return res.status(auth.status).json({ code: auth.code, error: auth.error });
  }

  if (!tvState.privacy.allowBroadcasterRAG) {
    return res.status(403).json({
      code: 'PRIVACY_CONSENT_REQUIRED',
      error:
        'Privacy Manager bloqueou consultas ao RAG da emissora. Ative "Permitir busca na base da emissora" na aba Privacidade.',
    });
  }

  const question = String(req.body?.question || '').trim();
  const currentTimeSec = Number(req.body?.currentTimeSec ?? tvState.playback.currentTimeSec) || 0;
  if (!question) {
    return res.status(400).json({ error: 'Digite uma pergunta.' });
  }

  try {
    const retrieval = await ragEngine.retrieve(question, {
      currentTimeSec,
      topK: 4,
      allowCaptionsContext: tvState.privacy.allowCaptionsContext,
    });

    if (retrieval.outOfScope || retrieval.results.length === 0) {
      tvState.addLog(
        'RAG -> PHONE',
        'POST /api/edge/ask-context',
        'Edge WebGPU (Guardrail)',
        `Pergunta fora da base da emissora bloqueada pelo RAG: "${question.slice(0, 60)}".`
      );
      return res.json({
        outOfScope: true,
        grounded: false,
        answer:
          'Não encontrei informações sobre isso na base oficial da Rede Sintonia.',
        sources: [],
        actions: [],
        ragMode: retrieval.mode,
      });
    }

    const sources = mapRagSources(retrieval.results);
    const actions = buildRagActions(retrieval.results, {
      allowHistoryRecommendations: tvState.privacy.allowHistoryRecommendations,
      question,
    });

    const contextBlock = retrieval.results
      .map((r, i) => `[FONTE ${i + 1} | ${r.doc.sourceType}] ${r.doc.title}: ${r.doc.text}`)
      .join('\n\n');

    const systemPrompt = `Você é o assistente "Pergunte à TV" (Sintonia TV 3.0) rodando localmente no celular.
Responda em português do Brasil, em até 3 frases diretas, usando APENAS as fontes da emissora abaixo.
Se a resposta não estiver nas fontes, diga que a informação não consta na base da emissora.`;

    const userPrompt = `Cena atual (${formatSec(currentTimeSec)}): ${retrieval.currentScene.chapter} — ${retrieval.currentScene.title}
Pergunta: ${question}

FONTES DA EMISSORA:
${contextBlock}`;

    tvState.addLog(
      'EDGE -> PHONE',
      'POST /api/edge/ask-context',
      'Edge WebGPU (RAG)',
      `${retrieval.results.length} fontes RAG (${retrieval.mode}) enviadas para inferência local WebGPU.`
    );

    return res.json({
      outOfScope: false,
      grounded: true,
      ragMode: retrieval.mode,
      sources,
      actions,
      news: buildRelatedNews(retrieval.results, question),
      systemPrompt,
      userPrompt,
    });
  } catch (err) {
    return res.status(500).json({ code: 'RAG_EXECUTION_ERROR', error: err.message });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  const lanIp = getLocalLanIp();
  const baseUrl = `http://${lanIp}:${PORT}`;
  if (process.env.DISABLE_SSDP !== '1') {
    startSSDPResponder({
      receiverUuid: tvState.receiverUuid,
      receiverId: tvState.receiverId,
      receiverName: tvState.receiverName,
      locationUrl: `${baseUrl}/tv/device-description.xml`,
      baseUrl,
    });
  }
  console.log(`\n[Sintonia TV 3.0 PoC] Servidor rodando!`);
  console.log(`  - Palco integrado (TV + Celular): http://localhost:${PORT}`);
  console.log(`  - Tela TV 3.0 standalone:        http://localhost:${PORT}/tv`);
  console.log(`  - App Segunda Tela (LAN/Celular):http://${lanIp}:${PORT}/phone`);
  console.log(`  - Slides Seminário 3:            http://localhost:${PORT}/slides/apresentacao-seminario3.html\n`);
});
