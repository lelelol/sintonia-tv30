import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  decodeJwtClaims,
  generateSecretHex,
  signJwt,
  signPrivacyReceipt,
  verifyJwt,
  verifyPrivacyReceipt,
} from './crypto-tokens.js';

function computePrrdSha256(stateFilePath) {
  const candidates = [];
  if (stateFilePath) {
    candidates.push(path.join(path.dirname(stateFilePath), 'broadcaster', 'prrd.xml'));
  }
  candidates.push(path.resolve(process.cwd(), 'data', 'broadcaster', 'prrd.xml'));
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
      }
    } catch {
      // Ignora erro de leitura
    }
  }
  return null;
}

export class TV30ProtocolState {
  constructor(stateFilePath = null) {
    this.stateFilePath = stateFilePath;
    this.receiverId = 'dtvplus-rx-sintonia-01';
    this.receiverUuid = crypto.randomUUID();
    this.receiverName = 'Smart TV 3.0 · Rede Sintonia DTV+';
    this.broadcasterId = 'urn:broadcaster:rede-sintonia';
    this.standard = 'ABNT NBR 25608 (Anexo C)';
    this.prrdSha256 = computePrrdSha256(stateFilePath);

    this.receiverSecret = process.env.TV_RECEIVER_SECRET || generateSecretHex(32);
    this.broadcasterSecret = process.env.TV_BROADCASTER_SECRET || generateSecretHex(32);

    this.rdwfState = 'IDLE'; // IDLE | DISCOVERED | PAIRING_PENDING | PAIRED | REGISTERED | ACTIVE | DISCONNECTED | REVOKED
    this.pairingCode = null;
    this.pairingSessionId = null;
    this.pairingSecret = null;
    this.pairingExpiresAt = null;
    this.pairingClaimed = false;
    this.pendingDevice = null;
    this.registeredDevice = null;
    this.accessToken = null;
    this.bindToken = null;
    this.bindContext = null;

    this.privacy = {
      allowCaptionsContext: true,
      allowHistoryRecommendations: true,
      allowBroadcasterRAG: true,
      microphonePolicy: 'NEVER_USED',
    };
    this.privacyReceipts = [];

    this.playback = {
      id: 1,
      persistent: true,
      mode: 'LIVE', // LIVE | VOD
      state: 'paused',
      url: '/media/jornal_sintonia.mp4',
      programId: 'prog-jornal-sintonia',
      programTitle: 'Jornal Sintonia 3.0 — Edição da Noite',
      currentTimeSec: 0,
      positionSec: 0,
      durationSec: 157.64,
      liveSavedTimeSec: 0,
      paused: true,
      bounds: { x: 0, y: 0, width: 100, height: 100 },
      captionsEnabled: true,
      activeVod: null,
    };

    this.logs = [];
    this.loadState();

    if (this.privacyReceipts.length === 0) {
      this.createPrivacyReceipt('INIT_CONSENT');
    }
    if (this.logs.length === 0) {
      this.addLog(
        'SYSTEM',
        'INIT',
        'NBR 25608',
        'Receptor DTV+ inicializado com chaves JWT independentes e PRRD ativo.'
      );
    }
  }

  loadState() {
    if (!this.stateFilePath || !fs.existsSync(this.stateFilePath)) return;
    try {
      const saved = JSON.parse(fs.readFileSync(this.stateFilePath, 'utf-8'));
      if (saved.receiverUuid) {
        this.receiverUuid = saved.receiverUuid;
      }
      if (!process.env.TV_RECEIVER_SECRET && saved.receiverSecret) {
        this.receiverSecret = saved.receiverSecret;
      }
      if (!process.env.TV_BROADCASTER_SECRET && saved.broadcasterSecret) {
        this.broadcasterSecret = saved.broadcasterSecret;
      }
      if (saved.privacy) {
        this.privacy = { ...this.privacy, ...saved.privacy };
      }
      if (Array.isArray(saved.privacyReceipts)) {
        this.privacyReceipts = saved.privacyReceipts.filter((receipt) =>
          verifyPrivacyReceipt(receipt, this.receiverSecret)
        );
      }
      if (saved.rdwfState === 'REVOKED') {
        this.rdwfState = 'REVOKED';
      } else if (
        ['REGISTERED', 'DISCONNECTED', 'ACTIVE'].includes(saved.rdwfState) &&
        saved.accessToken &&
        saved.bindToken
      ) {
        const accCheck = verifyJwt(saved.accessToken, this.receiverSecret, { expectedType: 'access_token' });
        const bndCheck = verifyJwt(saved.bindToken, this.broadcasterSecret, { expectedType: 'bind_token' });
        if (accCheck.valid && bndCheck.valid) {
          this.rdwfState = 'DISCONNECTED';
          this.accessToken = saved.accessToken;
          this.bindToken = saved.bindToken;
          this.registeredDevice = saved.registeredDevice || null;
          this.pairingClaimed = true;
        }
      }
    } catch {
      // Ignora estado corrompido
    }
  }

  saveState() {
    if (!this.stateFilePath) return;
    try {
      fs.mkdirSync(path.dirname(this.stateFilePath), { recursive: true });
      fs.writeFileSync(
        this.stateFilePath,
        JSON.stringify(
          {
            receiverUuid: this.receiverUuid,
            receiverSecret: this.receiverSecret,
            broadcasterSecret: this.broadcasterSecret,
            rdwfState: this.rdwfState,
            registeredDevice: this.registeredDevice,
            accessToken: this.accessToken,
            bindToken: this.bindToken,
            privacy: this.privacy,
            privacyReceipts: this.privacyReceipts.slice(0, 20),
          },
          null,
          2
        ),
        'utf-8'
      );
    } catch {
      // Ignora erro de escrita
    }
  }

  createPrivacyReceipt(eventType = 'CONSENT_UPDATED') {
    const previous = this.privacyReceipts[0] || null;
    const seq = previous ? (Number(previous.seq) || 0) + 1 : 1;
    const prevReceiptHash = previous
      ? crypto.createHash('sha256').update(JSON.stringify(previous)).digest('hex')
      : null;

    const receipt = signPrivacyReceipt(
      {
        id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
        seq,
        prevReceiptHash,
        prrdSha256: this.prrdSha256,
        eventType,
        issuedAt: new Date().toISOString(),
        prrdVersion: '1.0',
        broadcaster: this.broadcasterId,
        receiver: this.receiverId,
        receiverUuid: this.receiverUuid,
        purposes: {
          captions_catchup_llm: this.privacy.allowCaptionsContext,
          engagement_recommendations: this.privacy.allowHistoryRecommendations,
          broadcaster_rag_qa: this.privacy.allowBroadcasterRAG,
        },
        microphoneCapture: 'PROHIBITED',
      },
      this.receiverSecret
    );
    this.privacyReceipts.unshift(receipt);
    if (this.privacyReceipts.length > 20) {
      this.privacyReceipts.length = 20;
    }
    this.saveState();
    return receipt;
  }

  addLog(direction, endpoint, normRef, summary, payload = null) {
    this.logs.unshift({
      id: crypto.randomUUID().slice(0, 8),
      timestamp: new Date().toISOString(),
      direction,
      endpoint,
      normRef,
      summary,
      payload,
    });
    if (this.logs.length > 80) {
      this.logs.length = 80;
    }
  }

  markDiscovered(ssdpDetails = null) {
    if (this.rdwfState === 'IDLE' || this.rdwfState === 'REVOKED') {
      this.rdwfState = 'DISCOVERED';
    }
    this.addLog(
      'PHONE -> TV',
      'SSDP M-SEARCH (UDP 1900)',
      'Anexo C.3.4',
      ssdpDetails?.rttMs != null
        ? `Descoberta UDP multicast real concluída em ${ssdpDetails.rttMs}ms (${ssdpDetails.xmlLocation}).`
        : 'App Sintonia descobriu o receptor TV 3.0 na rede local.',
      ssdpDetails
    );
  }

  clearPairingSession() {
    this.pairingCode = null;
    this.pairingSessionId = null;
    this.pairingSecret = null;
    this.pairingExpiresAt = null;
    this.pairingClaimed = false;
    this.pendingDevice = null;
  }

  requestPairing(deviceName = 'Smartphone Sintonia') {
    const isExpiredPending =
      this.rdwfState === 'PAIRING_PENDING' &&
      this.pairingExpiresAt &&
      Date.now() > this.pairingExpiresAt;

    if (!['IDLE', 'DISCOVERED', 'REVOKED'].includes(this.rdwfState) && !isExpiredPending) {
      return {
        ok: false,
        status: 409,
        error: 'Já existe um dispositivo conectado ou pareamento em andamento.',
      };
    }

    this.pairingCode = String(crypto.randomInt(100000, 1000000));
    this.pairingSessionId = `pair_${crypto.randomUUID().slice(0, 12)}`;
    this.pairingSecret = generateSecretHex(24);
    this.pairingExpiresAt = Date.now() + 120_000;
    this.pairingClaimed = false;
    this.rdwfState = 'PAIRING_PENDING';
    this.pendingDevice = {
      deviceName,
      deviceClass: 'companion-screen',
      requestedAt: new Date().toISOString(),
    };
    this.addLog(
      'PHONE -> TV',
      'POST /tv/pairing/request',
      'Anexo C.4.3',
      `Solicitação de pareamento recebida de "${deviceName}". Aguardando confirmação nativa na TV.`,
      { pairingCode: this.pairingCode, pairingSessionId: this.pairingSessionId }
    );
    return {
      ok: true,
      rdwfState: this.rdwfState,
      pairingSessionId: this.pairingSessionId,
      pairingSecret: this.pairingSecret,
      pairingCode: this.pairingCode,
      pairingExpiresAt: this.pairingExpiresAt,
      message: 'Confirme o pareamento na tela da TV 3.0.',
    };
  }

  approvePairing() {
    if (this.rdwfState !== 'PAIRING_PENDING') {
      return { ok: false, status: 409, error: 'Nenhum pareamento pendente.' };
    }
    if (this.pairingExpiresAt && Date.now() > this.pairingExpiresAt) {
      this.rdwfState = 'DISCOVERED';
      this.clearPairingSession();
      return { ok: false, status: 410, error: 'Solicitação de pareamento expirada.' };
    }

    const deviceName = this.pendingDevice?.deviceName || 'Smartphone Sintonia';

    this.accessToken = signJwt(
      {
        token_type: 'access_token',
        iss: `urn:receiver:${this.receiverUuid}`,
        sub: deviceName,
        scope: 'companion-device:control companion-device:ttml',
        pairing_code: this.pairingCode,
        pairing_session_id: this.pairingSessionId,
      },
      this.receiverSecret,
      { expiresInSec: 60 * 60 * 6 }
    );

    this.bindToken = signJwt(
      {
        token_type: 'bind_token',
        iss: this.broadcasterId,
        aud: `urn:receiver:${this.receiverUuid}`,
        channel: '10.1-dtvplus',
        scope: 'broadcaster:rag broadcaster:epg broadcaster:vod',
      },
      this.broadcasterSecret,
      { expiresInSec: 60 * 60 * 6 }
    );

    this.pairingClaimed = false;
    this.rdwfState = 'PAIRED';
    this.saveState();

    this.addLog(
      'TV -> PHONE',
      'PAIRING_APPROVED (JWT HS256)',
      'Anexo C.4.3',
      'TV aprovou pareamento. Emissora assinou bind_token (JWT) e Receptor assinou access_token (JWT).',
      {
        accessTokenIssuer: `urn:receiver:${this.receiverUuid}`,
        bindTokenIssuer: this.broadcasterId,
        pairingSessionId: this.pairingSessionId,
      }
    );

    return {
      ok: true,
      rdwfState: this.rdwfState,
      pairingSessionId: this.pairingSessionId,
      pairingCode: this.pairingCode,
    };
  }

  rejectPairing() {
    if (this.rdwfState !== 'PAIRING_PENDING') {
      return { ok: false, status: 409, error: 'Nenhum pareamento pendente.' };
    }
    if (this.pairingExpiresAt && Date.now() > this.pairingExpiresAt) {
      this.rdwfState = 'DISCOVERED';
      this.clearPairingSession();
      return { ok: false, status: 410, error: 'Solicitação de pareamento expirada.' };
    }

    this.rdwfState = 'DISCOVERED';
    this.clearPairingSession();
    this.addLog(
      'TV -> PHONE',
      'PAIRING_REJECTED',
      'Anexo C.4.3',
      'Pareamento recusado na tela nativa da TV.'
    );
    return { ok: true, ...this.getSnapshot() };
  }

  claimPairingTokens({ pairingSessionId, pairingSecret } = {}) {
    if (this.rdwfState !== 'PAIRED' || !this.accessToken || !this.bindToken) {
      return { ok: false, status: 409, error: 'Nenhuma sessão pareada disponível para resgate.' };
    }
    if (this.pairingExpiresAt && Date.now() > this.pairingExpiresAt) {
      return { ok: false, status: 410, error: 'Sessão de pareamento expirada.' };
    }
    if (
      !pairingSessionId ||
      !pairingSecret ||
      pairingSessionId !== this.pairingSessionId ||
      pairingSecret !== this.pairingSecret
    ) {
      return { ok: false, status: 403, error: 'Credenciais de sessão de pareamento inválidas.' };
    }
    if (this.pairingClaimed) {
      return { ok: false, status: 409, error: 'Tokens já resgatados para esta sessão.' };
    }

    this.pairingClaimed = true;
    this.saveState();
    return {
      ok: true,
      rdwfState: this.rdwfState,
      accessToken: this.accessToken,
      bindToken: this.bindToken,
    };
  }

  registerRemoteDevice({
    accessToken,
    bindToken,
    deviceName = 'App Sintonia',
    deviceClass = 'companion-screen',
    supportedFormats = ['text/html', 'application/ttml+xml', 'audio/mpeg'],
    recognizableEvents = ['selection', 'seek', 'openDeepLink', 'returnToLive'],
    capabilities = [],
  }) {
    if (!['PAIRED', 'REGISTERED', 'DISCONNECTED'].includes(this.rdwfState)) {
      return { ok: false, status: 409, error: 'Estado RDWF inválido para registro de dispositivo.' };
    }

    const accCheck = verifyJwt(accessToken, this.receiverSecret, { expectedType: 'access_token' });
    if (!accCheck.valid) {
      return { ok: false, status: 401, error: `access_token JWT inválido: ${accCheck.error}` };
    }
    const bndCheck = verifyJwt(bindToken, this.broadcasterSecret, { expectedType: 'bind_token' });
    if (!bndCheck.valid) {
      return { ok: false, status: 401, error: `bind_token JWT inválido: ${bndCheck.error}` };
    }
    if (accessToken !== this.accessToken || bindToken !== this.bindToken) {
      return { ok: false, status: 403, error: 'Tokens não correspondem à sessão ativa.' };
    }

    const handle = `rdm_${crypto.randomBytes(6).toString('hex')}`;
    this.registeredDevice = {
      id: `dev_${crypto.randomBytes(4).toString('hex')}`,
      handle,
      deviceName,
      deviceClass,
      supportedFormats,
      recognizableEvents,
      capabilities,
      registeredAt: new Date().toISOString(),
    };
    this.rdwfState = 'REGISTERED';
    this.saveState();

    this.addLog(
      'PHONE -> TV',
      'POST /dtv/remote-device',
      'Anexo C.6.15',
      `Dispositivo "${deviceName}" registrado como classe ${deviceClass} (RDWF: REGISTERED).`,
      this.registeredDevice
    );
    return {
      ok: true,
      handle,
      rdwfState: this.rdwfState,
      registeredDevice: this.registeredDevice,
    };
  }

  markWsConnected(handle) {
    if (!handle || !this.registeredDevice?.handle || handle !== this.registeredDevice.handle) {
      return false;
    }
    if (this.rdwfState === 'REGISTERED' || this.rdwfState === 'DISCONNECTED') {
      this.rdwfState = 'ACTIVE';
      this.saveState();
      this.addLog(
        'PHONE <-> TV',
        `WS /dtv/remote-device/ws/${handle}`,
        'Anexo C.6.15',
        `Canal WebSocket conectado para handle ${handle} (RDWF: ACTIVE).`
      );
    }
    return true;
  }

  markWsDisconnected(handle) {
    if (!handle || !this.registeredDevice?.handle || handle !== this.registeredDevice.handle) {
      return false;
    }
    if (this.rdwfState === 'ACTIVE') {
      this.rdwfState = 'DISCONNECTED';
      this.saveState();
      this.addLog(
        'PHONE <-> TV',
        `WS CLOSE /dtv/remote-device/ws/${handle}`,
        'Anexo C.6.15',
        `Canal WebSocket desconectado para handle ${handle} (RDWF: DISCONNECTED).`
      );
    }
    return true;
  }

  revokeDevice() {
    this.rdwfState = 'REVOKED';
    this.accessToken = null;
    this.bindToken = null;
    this.clearPairingSession();
    this.registeredDevice = null;
    this.bindContext = null;
    this.createPrivacyReceipt('DEVICE_REVOKED');
    this.addLog(
      'PHONE -> TV',
      'DELETE /dtv/remote-device',
      'Privacy Manager',
      'JWTs e handle revogados e recibo assinado emitido (RDWF: REVOKED).'
    );
    return this.getSnapshot();
  }

  updatePrivacy(patch = {}) {
    if (typeof patch.allowCaptionsContext === 'boolean') {
      this.privacy.allowCaptionsContext = patch.allowCaptionsContext;
    }
    if (typeof patch.allowHistoryRecommendations === 'boolean') {
      this.privacy.allowHistoryRecommendations = patch.allowHistoryRecommendations;
    }
    if (typeof patch.allowBroadcasterRAG === 'boolean') {
      this.privacy.allowBroadcasterRAG = patch.allowBroadcasterRAG;
    }
    const receipt = this.createPrivacyReceipt('CONSENT_UPDATED');
    this.addLog(
      'PHONE -> TV',
      'PUT /tv/privacy',
      'PRRD / Privacy Manager',
      `Preferências atualizadas. Recibo assinado ${receipt.id} emitido.`,
      { ...this.privacy, receiptId: receipt.id }
    );
    return { ...this.privacy, latestReceipt: receipt };
  }

  extractTokens(req) {
    const authHeader = req?.headers?.authorization;
    let accessToken = null;
    if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
      accessToken = authHeader.slice(7).trim();
    }
    if (!accessToken) {
      accessToken = req?.headers?.['x-access-token'] || null;
    }
    const bindToken = req?.headers?.['x-bind-token'] || req?.headers?.['bind-token'] || null;
    return {
      accessToken: typeof accessToken === 'string' ? accessToken.trim() : null,
      bindToken: typeof bindToken === 'string' ? bindToken.trim() : null,
    };
  }

  validateAuthorizedRequest(req) {
    const { accessToken, bindToken } = this.extractTokens(req);
    if (!accessToken || !bindToken) {
      return { ok: false, status: 401, code: 'MISSING_TOKENS', error: 'Tokens de acesso ausentes.' };
    }
    if (this.rdwfState === 'REVOKED') {
      return { ok: false, status: 403, code: 'DEVICE_REVOKED', error: 'Dispositivo revogado.' };
    }

    const accCheck = verifyJwt(accessToken, this.receiverSecret, { expectedType: 'access_token' });
    if (!accCheck.valid) {
      return { ok: false, status: 401, code: 'INVALID_TOKENS', error: `access_token JWT inválido: ${accCheck.error}` };
    }
    const bndCheck = verifyJwt(bindToken, this.broadcasterSecret, { expectedType: 'bind_token' });
    if (!bndCheck.valid) {
      return { ok: false, status: 401, code: 'INVALID_TOKENS', error: `bind_token JWT inválido: ${bndCheck.error}` };
    }
    if (accessToken !== this.accessToken || bindToken !== this.bindToken) {
      return { ok: false, status: 403, code: 'TOKENS_REVOKED', error: 'Tokens revogados ou substituídos.' };
    }
    if (!['REGISTERED', 'ACTIVE', 'DISCONNECTED'].includes(this.rdwfState)) {
      return { ok: false, status: 401, code: 'DEVICE_NOT_ACTIVE', error: 'Dispositivo não está pareado/ativo na TV 3.0.' };
    }
    return { ok: true, accessClaims: accCheck.claims, bindClaims: bndCheck.claims };
  }

  updatePlayback({
    currentTimeSec,
    positionSec,
    paused,
    state,
    mode,
    url,
    programId,
    programTitle,
    durationSec,
    bounds,
    captionsEnabled,
    activeVod,
    liveSavedTimeSec,
  } = {}) {
    const nextTime = typeof positionSec === 'number' ? positionSec : currentTimeSec;
    if (typeof nextTime === 'number' && !Number.isNaN(nextTime)) {
      const clamped = Math.max(0, Number(nextTime.toFixed(2)));
      this.playback.currentTimeSec = clamped;
      this.playback.positionSec = clamped;
    }
    if (typeof paused === 'boolean') {
      this.playback.paused = paused;
      this.playback.state = paused ? 'paused' : 'playing';
    } else if (state === 'paused' || state === 'playing') {
      this.playback.state = state;
      this.playback.paused = state === 'paused';
    }
    if (mode === 'LIVE' || mode === 'VOD') {
      this.playback.mode = mode;
    }
    if (typeof url === 'string' && url.trim()) {
      this.playback.url = url.trim();
    }
    if (typeof programId === 'string' && programId.trim()) {
      this.playback.programId = programId.trim();
    }
    if (typeof programTitle === 'string' && programTitle.trim()) {
      this.playback.programTitle = programTitle.trim();
    }
    if (typeof durationSec === 'number' && !Number.isNaN(durationSec)) {
      this.playback.durationSec = Math.max(0, Number(durationSec.toFixed(2)));
    }
    if (bounds && typeof bounds === 'object') {
      this.playback.bounds = { ...this.playback.bounds, ...bounds };
    }
    if (typeof captionsEnabled === 'boolean') {
      this.playback.captionsEnabled = captionsEnabled;
    }
    if (activeVod !== undefined) {
      this.playback.activeVod = activeVod;
    }
    if (typeof liveSavedTimeSec === 'number' && !Number.isNaN(liveSavedTimeSec)) {
      this.playback.liveSavedTimeSec = Math.max(0, Number(liveSavedTimeSec.toFixed(2)));
    }
  }

  getSnapshot() {
    const hasActiveTokens = Boolean(this.accessToken && this.bindToken);
    return {
      receiverId: this.receiverId,
      receiverUuid: this.receiverUuid,
      receiverName: this.receiverName,
      broadcasterId: this.broadcasterId,
      standard: this.standard,
      prrdSha256: this.prrdSha256,
      rdwfState: this.rdwfState,
      pairingCode: this.pairingCode,
      pairingSessionId: this.pairingSessionId,
      pairingExpiresAt: this.pairingExpiresAt,
      pendingDevice: this.pendingDevice,
      registeredDevice: this.registeredDevice,
      hasActiveTokens,
      jwtClaims: hasActiveTokens
        ? {
            accessToken: decodeJwtClaims(this.accessToken),
            bindToken: decodeJwtClaims(this.bindToken),
          }
        : null,
      privacy: { ...this.privacy },
      latestPrivacyReceipt: this.privacyReceipts[0] || null,
      privacyReceiptsCount: this.privacyReceipts.length,
      playback: { ...this.playback },
      logs: this.logs,
    };
  }
}
