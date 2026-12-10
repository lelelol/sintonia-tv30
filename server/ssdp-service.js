import dgram from 'node:dgram';

export const SSDP_MULTICAST_ADDR = '239.255.255.250';
export const SSDP_PORT = 1900;
export const GINGA_SERVICE_TYPE = 'urn:schemas-sbtvd-org:service:GingaCCWebServices:1';
export const GINGA_SERVICE_ID = 'urn:sbtvd-org:serviceId:GingaCCWebServices';
export const DTV_SERVICE_TYPE = 'urn:abnt-org:service:dtvplus-webservices:1';

const ACCEPTED_SEARCH_TARGETS = new Set([
  GINGA_SERVICE_TYPE,
  GINGA_SERVICE_ID,
  DTV_SERVICE_TYPE,
  'ssdp:all',
  'upnp:rootdevice',
]);

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildDeviceDescriptionXml({ receiverUuid, receiverId, receiverName, baseUrl }) {
  const udn = receiverUuid || receiverId;
  return `<?xml version="1.0" encoding="UTF-8"?>
<root xmlns="urn:schemas-upnp-org:device-1-0">
  <specVersion>
    <major>1</major>
    <minor>0</minor>
  </specVersion>
  <URLBase>${escapeXml(baseUrl)}</URLBase>
  <device>
    <deviceType>urn:abnt-org:device:dtvplus-receiver:1</deviceType>
    <friendlyName>${escapeXml(receiverName)}</friendlyName>
    <manufacturer>Rede Sintonia TV 3.0 Lab</manufacturer>
    <modelName>Sintonia DTV+ Emulator (ABNT NBR 25608 Anexo C)</modelName>
    <UDN>uuid:${escapeXml(udn)}</UDN>
    <serviceList>
      <service>
        <serviceType>${GINGA_SERVICE_TYPE}</serviceType>
        <serviceId>${GINGA_SERVICE_ID}</serviceId>
        <SCPDURL>/tv/scpd.xml</SCPDURL>
        <controlURL>/dtv/remote-device</controlURL>
        <eventSubURL>/dtv/events</eventSubURL>
      </service>
    </serviceList>
  </device>
</root>
`;
}

export function buildScpdXml() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<scpd xmlns="urn:schemas-upnp-org:service-1-0">
  <specVersion>
    <major>1</major>
    <minor>0</minor>
  </specVersion>
  <actionList>
    <action>
      <name>AuthorizePairing</name>
    </action>
    <action>
      <name>ClaimToken</name>
    </action>
    <action>
      <name>RegisterRemoteDevice</name>
    </action>
    <action>
      <name>ControlMediaPlayer</name>
    </action>
    <action>
      <name>BindContext</name>
    </action>
  </actionList>
  <serviceStateTable>
    <stateVariable sendEvents="yes">
      <name>RDWFState</name>
      <dataType>string</dataType>
    </stateVariable>
  </serviceStateTable>
</scpd>
`;
}

function isPrivateOrLoopbackHost(hostname, responderIp) {
  if (!hostname) return false;
  const h = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (responderIp && h === responderIp.toLowerCase()) return true;
  if (h === 'localhost' || h === '127.0.0.1' || h === '::1') return true;
  if (/^10\./.test(h) || /^192\.168\./.test(h)) return true;
  const match172 = h.match(/^172\.(\d+)\./);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function isSafeLocationUrl(xmlLocation, responderIp) {
  try {
    const parsed = new URL(xmlLocation);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    return isPrivateOrLoopbackHost(parsed.hostname, responderIp);
  } catch {
    return false;
  }
}

function parseSsdpHeaders(raw) {
  const lines = String(raw || '').split(/\r?\n/);
  const statusLine = lines.shift() || '';
  const headers = {};
  for (const line of lines) {
    const idx = line.indexOf(':');
    if (idx > 0) {
      const k = line.slice(0, idx).trim().toLowerCase();
      const v = line.slice(idx + 1).trim();
      headers[k] = v;
    }
  }
  return { statusLine, headers };
}

export function startSSDPResponder({ receiverUuid, receiverId, receiverName, locationUrl, baseUrl }) {
  const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  const udn = receiverUuid || receiverId;
  const resolvedBaseUrl = baseUrl || (locationUrl ? new URL(locationUrl).origin : '');

  socket.on('message', (msg, rinfo) => {
    const text = msg.toString('utf-8');
    if (!text.startsWith('M-SEARCH')) return;

    const { headers } = parseSsdpHeaders(text);
    if ((headers.man || '').toLowerCase() !== '"ssdp:discover"') {
      return;
    }

    const st = headers.st || '';
    if (!ACCEPTED_SEARCH_TARGETS.has(st)) {
      return;
    }

    const responseSt = st === 'ssdp:all' ? GINGA_SERVICE_TYPE : st;
    const usn = `uuid:${udn}::${responseSt}`;

    const response = [
      'HTTP/1.1 200 OK',
      'CACHE-CONTROL: max-age=1800',
      `DATE: ${new Date().toUTCString()}`,
      'EXT:',
      `LOCATION: ${locationUrl}`,
      'SERVER: Node/24 UPnP/1.1 Ginga-CC-WebServices/1.0 DTVPlus/3.0',
      `ST: ${responseSt}`,
      `USN: ${usn}`,
      `Ginga-CC-Server-BaseURL: ${resolvedBaseUrl}`,
      'Ginga-CC-Server-PairingMethods: qrcode,pin',
      '',
      '',
    ].join('\r\n');

    const buf = Buffer.from(response, 'utf-8');
    socket.send(buf, 0, buf.length, rinfo.port, rinfo.address);
  });

  socket.on('error', (err) => {
    console.warn(`[SSDP] Aviso no socket UDP ${SSDP_PORT}: ${err.message}`);
  });

  socket.bind(SSDP_PORT, () => {
    try {
      socket.addMembership(SSDP_MULTICAST_ADDR);
      socket.setMulticastTTL(2);
      console.log(
        `[SSDP] Responder UDP Multicast ativo em ${SSDP_MULTICAST_ADDR}:${SSDP_PORT} -> ${locationUrl}`
      );
    } catch (err) {
      console.warn(`[SSDP] Falha ao entrar no grupo multicast: ${err.message}`);
    }
  });

  return {
    close: () => {
      try {
        socket.close();
      } catch {
        // Ignora
      }
    },
  };
}

export function discoverSSDPActive({ timeoutMs = 1500, searchTarget = GINGA_SERVICE_TYPE } = {}) {
  return new Promise((resolve, reject) => {
    const client = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    const startedAt = Date.now();
    let settled = false;

    const rawRequest = [
      'M-SEARCH * HTTP/1.1',
      `HOST: ${SSDP_MULTICAST_ADDR}:${SSDP_PORT}`,
      'MAN: "ssdp:discover"',
      'MX: 1',
      `ST: ${searchTarget}`,
      '',
      '',
    ].join('\r\n');

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        client.close();
      } catch {
        // Ignora
      }
      reject(new Error(`Timeout (${timeoutMs}ms) aguardando resposta SSDP UDP em ${SSDP_MULTICAST_ADDR}:${SSDP_PORT}`));
    }, timeoutMs);

    client.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        client.close();
      } catch {
        // Ignora
      }
      reject(err);
    });

    client.on('message', async (msg, rinfo) => {
      const rawResponse = msg.toString('utf-8');
      if (!rawResponse.startsWith('HTTP/1.1 200 OK')) return;

      const { headers } = parseSsdpHeaders(rawResponse);
      const st = headers.st || '';
      if (searchTarget !== 'ssdp:all' && st !== searchTarget && !ACCEPTED_SEARCH_TARGETS.has(st)) {
        return;
      }

      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const rttMs = Date.now() - startedAt;
      try {
        client.close();
      } catch {
        // Ignora
      }

      let deviceXml = null;
      const xmlLocation = headers.location || null;
      if (xmlLocation && isSafeLocationUrl(xmlLocation, rinfo.address)) {
        try {
          const xmlRes = await fetch(xmlLocation, { signal: AbortSignal.timeout(2000) });
          if (xmlRes.ok) {
            deviceXml = await xmlRes.text();
          }
        } catch {
          // Mantém null se fetch falhar
        }
      }

      resolve({
        transport: `UDP_MULTICAST_${SSDP_MULTICAST_ADDR}:${SSDP_PORT}`,
        responderIp: rinfo.address,
        responderPort: rinfo.port,
        rttMs,
        st: st || searchTarget,
        usn: headers.usn || '',
        server: headers.server || '',
        xmlLocation,
        headers,
        rawRequest,
        rawResponse,
        deviceXml,
      });
    });

    client.bind(0, () => {
      const buf = Buffer.from(rawRequest, 'utf-8');
      client.send(buf, 0, buf.length, SSDP_PORT, SSDP_MULTICAST_ADDR);
    });
  });
}
