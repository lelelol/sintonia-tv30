import fs from 'node:fs';

function decodeXmlEntities(str) {
  return str
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : _;
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : _;
    })
    .replace(/&amp;/g, '&');
}

export function parseTtmlTimestamp(ts) {
  if (!ts) return 0;
  const trimmed = String(ts).trim();
  if (trimmed.endsWith('ms')) {
    return (Number.parseFloat(trimmed.slice(0, -2)) || 0) / 1000;
  }
  if (trimmed.endsWith('s')) {
    return Number.parseFloat(trimmed.slice(0, -1)) || 0;
  }
  if (trimmed.endsWith('m')) {
    return (Number.parseFloat(trimmed.slice(0, -1)) || 0) * 60;
  }
  if (trimmed.endsWith('h')) {
    return (Number.parseFloat(trimmed.slice(0, -1)) || 0) * 3600;
  }
  const parts = trimmed.split(':');
  if (parts.length === 3) {
    const hours = Number.parseFloat(parts[0]) || 0;
    const minutes = Number.parseFloat(parts[1]) || 0;
    const seconds = Number.parseFloat(parts[2]) || 0;
    return hours * 3600 + minutes * 60 + seconds;
  }
  return Number.parseFloat(trimmed) || 0;
}

export function parseAttr(attrString, attrName) {
  if (!attrString || !attrName) return '';
  const escaped = attrName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|\\s)${escaped}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i');
  const match = attrString.match(re);
  if (!match) return '';
  return decodeXmlEntities(match[1] ?? match[2] ?? '');
}

function extractAgents(xml) {
  const agents = new Map();
  const agentRegex = /<ttm:agent\b([^>]*)>([\s\S]*?)<\/ttm:agent>/gi;
  let match;
  while ((match = agentRegex.exec(xml)) !== null) {
    const id = parseAttr(match[1], 'xml:id');
    const nameMatch = match[2].match(/<ttm:name\b[^>]*>([\s\S]*?)<\/ttm:name>/i);
    if (id && nameMatch) {
      const name = decodeXmlEntities(nameMatch[1].replace(/<[^>]+>/g, '').trim());
      if (name) agents.set(id, name);
    }
  }
  return agents;
}

export function loadTTML(filePath) {
  const rawXml = fs.readFileSync(filePath, 'utf-8');
  const cleanedXml = rawXml.replace(/<!--[\s\S]*?-->/g, '');
  const titleMatch = cleanedXml.match(/<ttm:title[^>]*>([\s\S]*?)<\/ttm:title>/i);
  const title = titleMatch ? decodeXmlEntities(titleMatch[1].trim()) : 'Programa TV 3.0';
  const agents = extractAgents(cleanedXml);

  const cues = [];
  const pRegex = /<p(?:\s+([^>]*))?>([\s\S]*?)<\/p>/gi;
  let match;
  while ((match = pRegex.exec(cleanedXml)) !== null) {
    const attrs = match[1] || '';
    const body = decodeXmlEntities(
      match[2]
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/[^\S\n]+/g, ' ')
        .replace(/ *\n */g, '\n')
        .trim()
    );
    const id = parseAttr(attrs, 'xml:id') || `cue-${cues.length + 1}`;
    const beginStr = parseAttr(attrs, 'begin');
    const endStr = parseAttr(attrs, 'end');
    const durStr = parseAttr(attrs, 'dur');
    const agentId = parseAttr(attrs, 'ttm:agent');
    const roleAttr = parseAttr(attrs, 'ttm:role') || parseAttr(attrs, 'role');
    const role = (agentId && (agents.get(agentId) || agentId)) || roleAttr || 'Apresentação';
    const sceneId = parseAttr(attrs, 'sintonia:scene') || parseAttr(attrs, 'scene') || '';
    const beginSec = parseTtmlTimestamp(beginStr);
    const endSec = endStr
      ? parseTtmlTimestamp(endStr)
      : durStr
        ? beginSec + parseTtmlTimestamp(durStr)
        : 0;

    cues.push({
      id,
      beginStr,
      endStr,
      beginSec,
      endSec,
      role,
      sceneId,
      text: body,
    });
  }

  cues.sort((a, b) => a.beginSec - b.beginSec);
  return { title, cues, rawXml };
}

export function getCuesUpTo(cues, currentTimeSec) {
  const t = Math.max(0, Number(currentTimeSec) || 0);
  return cues.filter((cue) => cue.beginSec <= t + 0.25);
}

export function getCuesAround(cues, currentTimeSec, windowSec = 25) {
  const t = Math.max(0, Number(currentTimeSec) || 0);
  return cues.filter((cue) => cue.endSec >= t - windowSec && cue.beginSec <= t + 5);
}
