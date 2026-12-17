import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  canUseEmbeddings,
  embedQuery,
  embedTexts,
  getActiveEmbeddingModelName,
} from './ai-provider.js';
import { getCuesUpTo, loadTTML } from './ttml-parser.js';

const STOPWORDS_PT = new Set([
  'a', 'ao', 'aos', 'as', 'ate', 'com', 'como', 'da', 'das', 'de', 'do', 'dos', 'e', 'ela',
  'ele', 'em', 'entre', 'era', 'essa', 'esse', 'esta', 'este', 'eu', 'foi', 'há', 'isso', 'ja',
  'lá', 'lhe', 'mais', 'mas', 'me', 'mesmo', 'meu', 'minha', 'na', 'nas', 'nao', 'nem', 'no',
  'nos', 'nossa', 'o', 'os', 'ou', 'para', 'pela', 'pelo', 'por', 'qual', 'quando', 'que',
  'quem', 'se', 'sem', 'ser', 'seu', 'sua', 'sao', 'ta', 'tambem', 'tem', 'ter', 'um', 'uma',
  'vai', 'voce', 'sobre', 'tv', 'aqui', 'agora', 'hoje', 'isso', 'essa', 'esta', 'qual'
]);

function normalizeText(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenize(str) {
  return normalizeText(str)
    .split(' ')
    .filter((tok) => tok.length >= 2 && !STOPWORDS_PT.has(tok));
}

function cosineSimilarity(vecA, vecB) {
  if (!vecA || !vecB || vecA.length !== vecB.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i += 1) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (!normA || !normB) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function formatSec(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export class BroadcasterRAG {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.cachePath = path.join(dataDir, '.embeddings-cache.json');
    this.ttml = null;
    this.scenes = null;
    this.epg = null;
    this.catalog = null;
    this.news = null;
    this.documents = [];
    this.idf = new Map();
    this.avgDocLen = 1;
    this.corpusHash = '';
    this.embeddingsById = new Map();
    this.reload();
  }

  reload() {
    const ttmlPath = path.join(this.dataDir, 'media', 'jornal_sintonia.ttml');
    const scenesPath = path.join(this.dataDir, 'broadcaster', 'scenes.json');
    const epgPath = path.join(this.dataDir, 'broadcaster', 'epg.json');
    const catalogPath = path.join(this.dataDir, 'broadcaster', 'catalog.json');
    const newsPath = path.join(this.dataDir, 'broadcaster', 'news.json');

    this.ttml = loadTTML(ttmlPath);
    this.scenes = JSON.parse(fs.readFileSync(scenesPath, 'utf-8'));
    this.epg = JSON.parse(fs.readFileSync(epgPath, 'utf-8'));
    this.catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf-8'));
    this.news = JSON.parse(fs.readFileSync(newsPath, 'utf-8'));

    const docs = [];

    for (const scene of this.scenes.scenes) {
      docs.push({
        id: `doc-${scene.id}`,
        sourceType: 'CENA',
        title: `${scene.chapter}: ${scene.title}`,
        text: [
          `Programa: ${scene.programTitle || this.scenes.programTitle}`,
          `Bloco: ${scene.chapter} (${formatSec(scene.startSec)} a ${formatSec(scene.endSec)})`,
          `Local: ${scene.location}`,
          `Descrição visual: ${scene.visualDescription}`,
          `Fala/Transcrição: ${scene.transcriptSummary}`,
          `Entidades: ${scene.entities.join(', ')}`,
        ].join(' | '),
        metadata: {
          sceneId: scene.id,
          startSec: scene.startSec,
          endSec: scene.endSec,
          relatedContentIds: scene.relatedContentIds,
        },
      });
    }

    for (const cue of this.ttml.cues) {
      docs.push({
        id: `doc-${cue.id}`,
        sourceType: 'TTML_LEGENDA',
        title: `Legenda TTML (${formatSec(cue.beginSec)}) · ${cue.role}`,
        text: `[${formatSec(cue.beginSec)} - ${formatSec(cue.endSec)}] ${cue.role}: ${cue.text}`,
        metadata: {
          cueId: cue.id,
          sceneId: cue.sceneId,
          startSec: cue.beginSec,
          endSec: cue.endSec,
        },
      });
    }

    for (const prog of this.epg.schedule) {
      docs.push({
        id: `doc-${prog.id}`,
        sourceType: 'EPG',
        title: `Grade EPG (${prog.startTime}–${prog.endTime}): ${prog.title}`,
        text: [
          `Horário: ${prog.startTime} às ${prog.endTime}`,
          `Gênero: ${prog.genre}`,
          `Status: ${prog.status}`,
          `Elenco/Participação: ${(prog.cast || []).join(', ')}`,
          `Sinopse: ${prog.synopsis}`,
          `Acessibilidade: ${(prog.accessibility || []).join(', ')}`,
        ].join(' | '),
        metadata: {
          programId: prog.programId,
          title: prog.title,
          deepLink: prog.deepLink,
          startTime: prog.startTime,
        },
      });
    }

    for (const item of this.catalog.items) {
      docs.push({
        id: `doc-${item.id}`,
        sourceType: 'CATALOGO',
        title: `${item.type}: ${item.title}`,
        text: [
          `Título: ${item.title}`,
          `Tipo: ${item.type} (${item.duration}, ${item.releaseYear})`,
          `Elenco/Pessoas: ${(item.cast || []).join(', ')}`,
          `Tags: ${(item.tags || []).join(', ')}`,
          `Sinopse: ${item.synopsis}`,
        ].join(' | '),
        metadata: {
          catalogId: item.id,
          deepLink: item.deepLink,
          sceneRef: item.sceneRef || null,
          title: item.title,
          type: item.type,
        },
      });
    }

    for (const art of this.news.articles) {
      docs.push({
        id: `doc-${art.id}`,
        sourceType: 'NOTICIA',
        title: `Notícia (${art.category}): ${art.title}`,
        text: [
          `Título: ${art.title}`,
          `Resumo: ${art.summary}`,
          `Matéria: ${art.body}`,
          `Entidades: ${(art.entities || []).join(', ')}`,
          `Fonte: ${art.sourceLabel}`,
        ].join(' | '),
        metadata: {
          articleId: art.id,
          sourceLabel: art.sourceLabel,
        },
      });
    }

    this.documents = docs.map((d) => {
      const tokens = tokenize(`${d.title} ${d.text}`);
      const tf = new Map();
      for (const tok of tokens) {
        tf.set(tok, (tf.get(tok) || 0) + 1);
      }
      return {
        ...d,
        normTitle: normalizeText(d.title),
        normText: normalizeText(d.text),
        tokens,
        tf,
        len: tokens.length || 1,
      };
    });

    const N = this.documents.length || 1;
    const df = new Map();
    let totalLen = 0;
    for (const d of this.documents) {
      totalLen += d.len;
      const seen = new Set(d.tokens);
      for (const tok of seen) {
        df.set(tok, (df.get(tok) || 0) + 1);
      }
    }
    this.avgDocLen = totalLen / N;
    this.idf = new Map();
    for (const [tok, count] of df.entries()) {
      this.idf.set(tok, Math.log(1 + (N - count + 0.5) / (count + 0.5)));
    }

    const hashInput = [
      `emb:${getActiveEmbeddingModelName()}`,
      ...this.documents.map((d) => `${d.id}:${d.text}`),
    ].join('\n');
    this.corpusHash = crypto.createHash('sha256').update(hashInput).digest('hex');
    this.loadEmbeddingsCache();
  }

  loadEmbeddingsCache() {
    this.embeddingsById.clear();
    if (!fs.existsSync(this.cachePath)) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.cachePath, 'utf-8'));
      if (raw?.corpusHash === this.corpusHash && raw?.vectors) {
        for (const [id, vec] of Object.entries(raw.vectors)) {
          this.embeddingsById.set(id, vec);
        }
      }
    } catch {
      // Cache corrompido é ignorado com segurança
    }
  }

  async ensureEmbeddings() {
    if (!canUseEmbeddings()) return false;
    const expectedHash = crypto
      .createHash('sha256')
      .update([`emb:${getActiveEmbeddingModelName()}`, ...this.documents.map((d) => `${d.id}:${d.text}`)].join('\n'))
      .digest('hex');

    if (this.corpusHash !== expectedHash) {
      this.corpusHash = expectedHash;
      this.loadEmbeddingsCache();
    }
    if (this.embeddingsById.size === this.documents.length) return true;

    const texts = this.documents.map((d) => `${d.sourceType} | ${d.title} | ${d.text}`);
    const vectors = await embedTexts(texts);
    if (!vectors) return false;

    const serializable = {};
    this.documents.forEach((doc, i) => {
      this.embeddingsById.set(doc.id, vectors[i]);
      serializable[doc.id] = vectors[i];
    });

    try {
      fs.writeFileSync(
        this.cachePath,
        JSON.stringify({ corpusHash: this.corpusHash, vectors: serializable }),
        'utf-8'
      );
    } catch {
      // Ignora erro de escrita de cache
    }
    return true;
  }

  scoreBM25(doc, queryTokens, normQuery) {
    const k1 = 1.5;
    const b = 0.75;
    let score = 0;

    for (const qTok of queryTokens) {
      const tf = doc.tf.get(qTok) || 0;
      if (!tf) continue;
      const idf = this.idf.get(qTok) || 0;
      const denom = tf + k1 * (1 - b + (b * doc.len) / this.avgDocLen);
      score += idf * ((tf * (k1 + 1)) / denom);
    }

    if (normQuery.length >= 4 && doc.normTitle.includes(normQuery)) {
      score += 3.5;
    } else if (normQuery.length >= 4 && doc.normText.includes(normQuery)) {
      score += 1.5;
    }

    return score;
  }

  getSceneAt(currentTimeSec) {
    const t = Math.max(0, Number(currentTimeSec) || 0);
    return (
      this.scenes.scenes.find((s) => t >= s.startSec && t < s.endSec) ||
      this.scenes.scenes[this.scenes.scenes.length - 1]
    );
  }

  async retrieve(query, { currentTimeSec = 0, topK = 6, allowCaptionsContext = true } = {}) {
    const queryTokens = tokenize(query);
    const normQuery = normalizeText(query);

    const hasDeicticSceneRef =
      /\b(essa cena|esta cena|agora|passando|passou|nesse momento|neste momento|quem e essa|quem e esse|nessa reportagem)\b/.test(
        normQuery
      );

    let queryVector = null;
    let usedEmbeddings = false;
    if (canUseEmbeddings()) {
      const ok = await this.ensureEmbeddings();
      if (ok) {
        queryVector = await embedQuery(query);
        usedEmbeddings = Boolean(queryVector);
      }
    }

    const currentScene = this.getSceneAt(currentTimeSec);
    // Legendas e cenas só valem até onde o sinal já passou: nada de adiantar o que ainda vai ao ar.
    const candidates = this.documents.filter((doc) => {
      if (doc.sourceType === 'TTML_LEGENDA' && !allowCaptionsContext) return false;
      if (doc.sourceType !== 'TTML_LEGENDA' && doc.sourceType !== 'CENA') return true;
      return Number(doc.metadata?.startSec ?? 0) <= currentTimeSec + 0.5;
    });

    const scored = candidates.map((doc) => {
      const bm25 = this.scoreBM25(doc, queryTokens, normQuery);
      let semantic = 0;
      if (usedEmbeddings && queryVector) {
        const docVec = this.embeddingsById.get(doc.id);
        semantic = Math.max(0, cosineSimilarity(queryVector, docVec));
      }

      // Se a pergunta menciona "nessa cena" / "agora", prioriza levemente a cena atual
      let sceneBoost = 0;
      if (hasDeicticSceneRef && currentScene && doc.metadata?.sceneId === currentScene.id) {
        sceneBoost = 2.2;
      }

      const combined = usedEmbeddings ? bm25 * 0.65 + semantic * 5.0 + sceneBoost : bm25 + sceneBoost;
      return {
        doc,
        bm25,
        semantic,
        score: Number(combined.toFixed(4)),
      };
    });

    scored.sort((a, b) => b.score - a.score);

    const minLexicalMatch = scored.some((item) => item.bm25 >= 0.85 || (hasDeicticSceneRef && item.score >= 2.0));
    const filtered = scored.filter((item) => item.score >= (usedEmbeddings ? 2.6 : 0.85)).slice(0, topK);

    const outOfScope = !minLexicalMatch && (!usedEmbeddings || filtered.length === 0 || filtered[0].semantic < 0.72);

    return {
      mode: usedEmbeddings
        ? `hybrid (BM25 + ${getActiveEmbeddingModelName()})`
        : 'BM25 lexical (pt-BR)',
      currentScene,
      outOfScope,
      results: outOfScope ? [] : filtered,
    };
  }

  /**
   * Programa cujo resumo faz sentido no instante t. No intervalo, é o que acabou de terminar.
   */
  getProgramSceneAt(t) {
    const current = this.getSceneAt(t);
    if (current.programId !== 'intervalo') return current;
    return [...this.scenes.scenes].reverse().find((s) => s.startSec <= t && s.programId !== 'intervalo') || current;
  }

  buildCatchupPayload(currentTimeSec) {
    const t = Math.max(0, Number(currentTimeSec) || 0);
    const currentScene = this.getSceneAt(t);
    const { programId, programTitle } = this.getProgramSceneAt(t);
    const scenesSeen = this.scenes.scenes.filter((s) => s.programId === programId && s.startSec <= t + 0.5);
    const seenIds = new Set(scenesSeen.map((s) => s.id));
    const cuesUpToNow = getCuesUpTo(this.ttml.cues, t).filter((c) => seenIds.has(c.sceneId));

    // Cada sugestão guarda o trecho perdido que a motivou ("porque você perdeu...").
    const catalogById = new Map(this.catalog.items.map((item) => [item.id, item]));
    const related = new Map();
    for (const sc of scenesSeen) {
      for (const id of sc.relatedContentIds || []) {
        if (!related.has(id) && catalogById.has(id)) {
          related.set(id, { ...catalogById.get(id), becauseOf: sc.chapter, becauseOfSec: sc.startSec });
        }
      }
    }

    // O que vem a seguir no canal, para a pessoa que acabou de chegar ficar.
    const epgIdx = this.epg.schedule.findIndex((p) => p.programId === programId);
    const nextEpg = epgIdx >= 0 ? this.epg.schedule[epgIdx + 1] : null;
    const nextScene = nextEpg && this.scenes.scenes.find((s) => s.programId === nextEpg.programId);
    const upNext = nextEpg
      ? {
          title: nextEpg.title,
          startTime: nextEpg.startTime,
          synopsis: nextEpg.synopsis,
          startsInSec: nextScene ? Math.max(0, Math.round(nextScene.startSec - t)) : null,
        }
      : null;

    return {
      programId,
      programTitle,
      channel: this.scenes.channel,
      currentTimeSec: Number(t.toFixed(2)),
      currentTimeFormatted: formatSec(t),
      currentScene,
      cuesCount: cuesUpToNow.length,
      cues: cuesUpToNow,
      scenesSeen,
      relatedCatalog: [...related.values()],
      upNext,
    };
  }

  /**
   * Pessoas e assuntos citados na pergunta: conteúdos em que a pessoa aparece e notícias sobre ela.
   */
  findByMention(question) {
    const q = ` ${normalizeText(question)} `;
    const mentioned = (name) => {
      const n = normalizeText(name);
      return n.length >= 4 && q.includes(` ${n} `);
    };
    return {
      catalog: this.catalog.items.filter((item) => (item.cast || []).some(mentioned)),
      news: this.news.articles.filter((art) => (art.entities || []).some(mentioned)),
    };
  }

  getOverview() {
    return {
      programTitle: this.scenes.programTitle,
      totalDurationSec: this.scenes.totalDurationSec,
      scenes: this.scenes.scenes,
      epg: this.epg.schedule,
      catalog: this.catalog.items,
      news: this.news.articles,
      documentsIndexed: this.documents.length,
      ttmlCuesCount: this.ttml.cues.length,
    };
  }
}
