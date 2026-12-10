import { discoverSSDPActive, GINGA_SERVICE_TYPE } from '../server/ssdp-service.js';

const searchTarget = process.argv[2] || GINGA_SERVICE_TYPE;

try {
  console.log(`Enviando pacote SSDP M-SEARCH UDP Multicast para 239.255.255.250:1900 (ST: ${searchTarget})...`);
  const res = await discoverSSDPActive({ timeoutMs: 2500, searchTarget });
  console.log('\n=== RESPOSTA UDP REAL RECEBIDA ===');
  console.log('Transporte:', res.transport);
  console.log('RTT:', `${res.rttMs}ms`);
  console.log('Responder:', `${res.responderIp}:${res.responderPort}`);
  console.log('ST:', res.st);
  console.log('USN:', res.usn);
  console.log('LOCATION XML:', res.xmlLocation);
  console.log('Ginga-CC-Server-BaseURL:', res.headers?.['ginga-cc-server-baseurl'] || '(não informado)');
  console.log('Ginga-CC-Server-PairingMethods:', res.headers?.['ginga-cc-server-pairingmethods'] || '(não informado)');
  console.log('\n--- Pacote HTTP/UDP ---');
  console.log(res.rawResponse.trim());
  if (res.deviceXml) {
    console.log('\n--- XML obtido via LOCATION ---');
    console.log(res.deviceXml.trim());
  }
} catch (err) {
  console.error('Falha na descoberta SSDP UDP:', err.message);
  process.exit(1);
}
