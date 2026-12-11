const DEFAULT_CONFIG = {
  provider: (process.env.AI_PROVIDER || 'gemini').toLowerCase(),
  geminiApiKey: process.env.GEMINI_API_KEY || '',
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  geminiEmbeddingModel: process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001',
  baseUrl: process.env.AI_BASE_URL || '',
  apiKey: process.env.AI_API_KEY || '',
  model: process.env.AI_MODEL || 'llama-3.1-8b-instant',
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL || 'http://localhost:11434',
  ollamaModel: process.env.OLLAMA_MODEL || 'gemma4:26b',
  ollamaEmbeddingModel: process.env.OLLAMA_EMBEDDING_MODEL || 'nomic-embed-text',
};

const runtimeConfig = { ...DEFAULT_CONFIG };

export class AIConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AIConfigError';
    this.code = 'AI_NOT_CONFIGURED';
    this.status = 503;
  }
}

export function getPublicAIConfig() {
  const active = isAIConfigured();
  let activeModel = runtimeConfig.geminiModel;
  if (runtimeConfig.provider === 'openai_compatible') activeModel = runtimeConfig.model;
  if (runtimeConfig.provider === 'ollama') activeModel = runtimeConfig.ollamaModel;

  return {
    configured: active,
    provider: runtimeConfig.provider,
    activeModel,
    geminiModel: runtimeConfig.geminiModel,
    geminiEmbeddingModel: runtimeConfig.geminiEmbeddingModel,
    hasGeminiKey: Boolean(runtimeConfig.geminiApiKey),
    baseUrl: runtimeConfig.baseUrl,
    hasBaseApiKey: Boolean(runtimeConfig.apiKey),
    model: runtimeConfig.model,
    ollamaBaseUrl: runtimeConfig.ollamaBaseUrl,
    ollamaModel: runtimeConfig.ollamaModel,
    ollamaEmbeddingModel: runtimeConfig.ollamaEmbeddingModel,
  };
}

export function updateRuntimeConfig(patch = {}) {
  if (patch.provider) runtimeConfig.provider = String(patch.provider).toLowerCase().trim();
  if (typeof patch.geminiApiKey === 'string' && patch.geminiApiKey.trim()) {
    runtimeConfig.geminiApiKey = patch.geminiApiKey.trim();
  }
  if (typeof patch.geminiModel === 'string' && patch.geminiModel.trim()) {
    runtimeConfig.geminiModel = patch.geminiModel.trim();
  }
  if (typeof patch.geminiEmbeddingModel === 'string' && patch.geminiEmbeddingModel.trim()) {
    runtimeConfig.geminiEmbeddingModel = patch.geminiEmbeddingModel.trim();
  }
  if (typeof patch.baseUrl === 'string') {
    const nextBaseUrl = patch.baseUrl.trim().replace(/\/+$/, '');
    if (nextBaseUrl !== runtimeConfig.baseUrl && !(typeof patch.apiKey === 'string' && patch.apiKey.trim())) {
      runtimeConfig.apiKey = '';
    }
    runtimeConfig.baseUrl = nextBaseUrl;
  }
  if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
    runtimeConfig.apiKey = patch.apiKey.trim();
  }
  if (typeof patch.model === 'string' && patch.model.trim()) {
    runtimeConfig.model = patch.model.trim();
  }
  if (typeof patch.ollamaBaseUrl === 'string' && patch.ollamaBaseUrl.trim()) {
    runtimeConfig.ollamaBaseUrl = patch.ollamaBaseUrl.trim().replace(/\/+$/, '');
  }
  if (typeof patch.ollamaModel === 'string' && patch.ollamaModel.trim()) {
    runtimeConfig.ollamaModel = patch.ollamaModel.trim();
  }
  if (typeof patch.ollamaEmbeddingModel === 'string' && patch.ollamaEmbeddingModel.trim()) {
    runtimeConfig.ollamaEmbeddingModel = patch.ollamaEmbeddingModel.trim();
  }
  return getPublicAIConfig();
}

export function isAIConfigured() {
  if (runtimeConfig.provider === 'gemini') {
    return Boolean(runtimeConfig.geminiApiKey);
  }
  if (runtimeConfig.provider === 'openai_compatible') {
    return Boolean(runtimeConfig.baseUrl);
  }
  if (runtimeConfig.provider === 'ollama') {
    return Boolean(runtimeConfig.ollamaBaseUrl && runtimeConfig.ollamaModel);
  }
  return false;
}

export function canUseEmbeddings() {
  if (runtimeConfig.provider === 'gemini' && Boolean(runtimeConfig.geminiApiKey)) {
    return true;
  }
  if (
    runtimeConfig.provider === 'ollama' &&
    Boolean(runtimeConfig.ollamaBaseUrl && runtimeConfig.ollamaEmbeddingModel)
  ) {
    return true;
  }
  return false;
}

export function getActiveEmbeddingModelName() {
  if (runtimeConfig.provider === 'gemini') return runtimeConfig.geminiEmbeddingModel;
  if (runtimeConfig.provider === 'ollama') return runtimeConfig.ollamaEmbeddingModel;
  return 'none';
}

function stripThinkTags(rawText) {
  return String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
}

function extractJsonObject(rawText) {
  const cleaned = stripThinkTags(rawText);
  try {
    return JSON.parse(cleaned);
  } catch {
    const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) {
      return JSON.parse(fenced[1].trim());
    }
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Modelo retornou texto fora do formato JSON esperado.');
  }
}

export async function generateCompletion({ systemPrompt, userPrompt, expectJson = false, temperature = 0.2 }) {
  if (!isAIConfigured()) {
    throw new AIConfigError(
      'Provedor de IA não configurado. Clique em "Configurar IA" no topo da tela ou preencha GEMINI_API_KEY / AI_BASE_URL no arquivo .env.'
    );
  }

  const startedAt = Date.now();

  if (runtimeConfig.provider === 'gemini') {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      runtimeConfig.geminiModel
    )}:generateContent?key=${encodeURIComponent(runtimeConfig.geminiApiKey)}`;

    const body = {
      systemInstruction: {
        parts: [{ text: systemPrompt }],
      },
      contents: [
        {
          role: 'user',
          parts: [{ text: userPrompt }],
        },
      ],
      generationConfig: {
        temperature,
        ...(expectJson ? { responseMimeType: 'application/json' } : {}),
      },
    };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = data?.error?.message || `HTTP ${res.status}`;
      throw new Error(`Erro na Gemini API (${res.status}): ${detail}`);
    }

    const text =
      data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join('')
        .trim() || '';

    if (!text) {
      throw new Error('Gemini API retornou resposta vazia.');
    }

    return {
      text,
      json: expectJson ? extractJsonObject(text) : null,
      provider: 'gemini',
      model: runtimeConfig.geminiModel,
      latencyMs: Date.now() - startedAt,
      usage: data?.usageMetadata || null,
    };
  }

  if (runtimeConfig.provider === 'openai_compatible') {
    const base = runtimeConfig.baseUrl.replace(/\/+$/, '');
    const endpoint = base.endsWith('/v1') ? `${base}/chat/completions` : `${base}/v1/chat/completions`;
    const headers = { 'Content-Type': 'application/json' };
    if (runtimeConfig.apiKey) {
      headers.Authorization = `Bearer ${runtimeConfig.apiKey}`;
    }

    const body = {
      model: runtimeConfig.model,
      temperature,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      ...(expectJson ? { response_format: { type: 'json_object' } } : {}),
    };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = data?.error?.message || JSON.stringify(data).slice(0, 200);
      throw new Error(`Erro no endpoint OpenAI-compatible (${res.status}): ${detail}`);
    }

    const text = stripThinkTags(data?.choices?.[0]?.message?.content || '');
    if (!text) {
      throw new Error('Endpoint OpenAI-compatible retornou resposta vazia.');
    }

    return {
      text,
      json: expectJson ? extractJsonObject(text) : null,
      provider: 'openai_compatible',
      model: runtimeConfig.model,
      latencyMs: Date.now() - startedAt,
      usage: data?.usage || null,
    };
  }

  if (runtimeConfig.provider === 'ollama') {
    const endpoint = `${runtimeConfig.ollamaBaseUrl}/api/chat`;
    const body = {
      model: runtimeConfig.ollamaModel,
      stream: false,
      think: false,
      options: { temperature, num_ctx: 8192 },
      ...(expectJson ? { format: 'json' } : {}),
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    };

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`Erro no Ollama (${res.status}): ${data?.error || 'Falha de comunicação'}`);
    }

    const text = stripThinkTags(data?.message?.content || '');
    if (!text) {
      throw new Error('Ollama retornou resposta vazia.');
    }

    return {
      text,
      json: expectJson ? extractJsonObject(text) : null,
      provider: 'ollama',
      model: runtimeConfig.ollamaModel,
      latencyMs: Date.now() - startedAt,
      usage: null,
    };
  }

  throw new AIConfigError(`Provedor desconhecido: ${runtimeConfig.provider}`);
}

export async function embedTexts(texts) {
  if (!canUseEmbeddings()) {
    return null;
  }

  try {
    if (runtimeConfig.provider === 'ollama') {
      const endpoint = `${runtimeConfig.ollamaBaseUrl}/api/embed`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: runtimeConfig.ollamaEmbeddingModel,
          input: texts.map((t) => String(t).slice(0, 2000)),
        }),
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      const embeddings = data?.embeddings || null;
      return Array.isArray(embeddings) && embeddings.length === texts.length ? embeddings : null;
    }

    const modelPath = `models/${runtimeConfig.geminiEmbeddingModel}`;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/${modelPath}:batchEmbedContents?key=${encodeURIComponent(
      runtimeConfig.geminiApiKey
    )}`;

    const requests = texts.map((text) => ({
      model: modelPath,
      content: {
        parts: [{ text: String(text).slice(0, 2000) }],
      },
    }));

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ requests }),
    });

    if (!res.ok) {
      return null;
    }

    const data = await res.json().catch(() => null);
    const embeddings = data?.embeddings?.map((item) => item.values) || null;
    return Array.isArray(embeddings) && embeddings.length === texts.length ? embeddings : null;
  } catch {
    return null;
  }
}

export async function embedQuery(queryText) {
  if (!canUseEmbeddings()) {
    return null;
  }

  try {
    if (runtimeConfig.provider === 'ollama') {
      const endpoint = `${runtimeConfig.ollamaBaseUrl}/api/embed`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: runtimeConfig.ollamaEmbeddingModel,
          input: String(queryText).slice(0, 1500),
        }),
      });
      if (!res.ok) return null;
      const data = await res.json().catch(() => null);
      return data?.embeddings?.[0] || null;
    }

    const modelPath = `models/${runtimeConfig.geminiEmbeddingModel}`;
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/${modelPath}:embedContent?key=${encodeURIComponent(
      runtimeConfig.geminiApiKey
    )}`;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelPath,
        content: { parts: [{ text: String(queryText).slice(0, 1500) }] },
      }),
    });

    if (!res.ok) {
      return null;
    }

    const data = await res.json().catch(() => null);
    return data?.embedding?.values || null;
  } catch {
    return null;
  }
}
