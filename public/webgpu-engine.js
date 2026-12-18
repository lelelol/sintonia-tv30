/**
 * Motor de inferência local no navegador via WebGPU (@mlc-ai/web-llm).
 * Carrega a biblioteca sob demanda apenas quando o usuário ativa o modo Edge.
 */

export const EDGE_MODELS = {
  'qwen25-1.5b': {
    label: 'Qwen2.5 1.5B (Recomendado celular, ~1.6 GB)',
    f16: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
    f32: 'Qwen2.5-1.5B-Instruct-q4f32_1-MLC',
    isQwen3: false,
  },
  'qwen3-1.7b': {
    label: 'Qwen3 1.7B (Compacto celular, ~2.0 GB)',
    f16: 'Qwen3-1.7B-q4f16_1-MLC',
    f32: 'Qwen3-1.7B-q4f32_1-MLC',
    isQwen3: true,
  },
  'qwen3-4b': {
    label: 'Qwen3 4B (Pesado, ~3.4 GB)',
    f16: 'Qwen3-4B-q4f16_1-MLC',
    f32: 'Qwen3-4B-q4f32_1-MLC',
    isQwen3: true,
  },
};

let webllmModule = null;
let cachedEngine = null;
let loadedModelId = null;
let loadedModelKey = null;

/**
 * Verifica se o navegador e o contexto atual suportam WebGPU e shader-f16.
 */
export async function checkWebGPUSupport() {
  const secureContext = Boolean(window.isSecureContext);
  if (!secureContext) {
    return {
      supported: false,
      secureContext: false,
      hasF16: false,
      reason: 'Contexto não seguro (HTTP). WebGPU exige HTTPS ou origem liberada no Chrome.',
    };
  }

  if (!navigator.gpu) {
    return {
      supported: false,
      secureContext: true,
      hasF16: false,
      reason: 'Navegador não possui suporte a WebGPU (navigator.gpu ausente).',
    };
  }

  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      return {
        supported: false,
        secureContext: true,
        hasF16: false,
        reason: 'Nenhum adaptador GPU WebGPU disponível neste aparelho.',
      };
    }

    const hasF16 = Boolean(adapter?.features?.has('shader-f16'));
    return {
      supported: true,
      secureContext: true,
      hasF16,
      reason: hasF16
        ? 'WebGPU disponível (shader-f16 suportado).'
        : 'WebGPU disponível (usando fallback f32).',
    };
  } catch (err) {
    return {
      supported: false,
      secureContext: true,
      hasF16: false,
      reason: `Falha ao inicializar WebGPU: ${err?.message || String(err)}`,
    };
  }
}

/**
 * Retorna o modelId atualmente carregado na GPU ou null.
 */
export function getLoadedModelId() {
  return loadedModelId;
}

/**
 * Retorna a chave do modelo (EDGE_MODELS) atualmente carregado na GPU ou null.
 */
export function getLoadedModelKey() {
  return loadedModelKey;
}

/**
 * Carrega o modelo escolhido no WebLLM sob demanda e mantém cache da instância ativa.
 */
export async function loadEdgeModel(modelKey, onProgress) {
  const spec = EDGE_MODELS[modelKey];
  if (!spec) {
    throw new Error(`Modelo Edge desconhecido: ${modelKey}`);
  }

  const support = await checkWebGPUSupport();
  if (!support.supported) {
    throw new Error(support.reason);
  }

  const modelId = support.hasF16 ? spec.f16 : spec.f32;
  if (cachedEngine && loadedModelId === modelId) {
    return { modelId, hasF16: support.hasF16 };
  }

  if (!webllmModule) {
    webllmModule = await import('https://esm.run/@mlc-ai/web-llm');
  }

  if (cachedEngine && typeof cachedEngine.unload === 'function') {
    try {
      await cachedEngine.unload();
    } catch {
      // Ignora erro ao descarregar modelo anterior
    }
    cachedEngine = null;
    loadedModelId = null;
    loadedModelKey = null;
  }

  const engine = await webllmModule.CreateMLCEngine(modelId, {
    initProgressCallback: typeof onProgress === 'function' ? onProgress : undefined,
  });

  cachedEngine = engine;
  loadedModelId = modelId;
  loadedModelKey = modelKey;

  return { modelId, hasF16: support.hasF16 };
}

function stripThinkTags(rawText) {
  return String(rawText || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
}

function tryExtractJson(rawText) {
  const cleaned = stripThinkTags(rawText);
  if (!cleaned) return null;

  try {
    return JSON.parse(cleaned);
  } catch {
    const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) {
      try {
        return JSON.parse(fenced[1].trim());
      } catch {
        // Continua para extração por chaves
      }
    }
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Executa inferência local no modelo WebGPU carregado.
 */
export async function runEdgeCompletion({
  systemPrompt,
  userPrompt,
  expectJson = false,
  temperature = 0.2,
}) {
  if (!cachedEngine || !loadedModelId) {
    throw new Error('Nenhum modelo WebGPU carregado. Carregue um modelo antes de executar.');
  }

  const isQwen3 = Boolean(EDGE_MODELS[loadedModelKey]?.isQwen3);
  const finalSystem = isQwen3 ? `/no_think\n${systemPrompt || ''}` : String(systemPrompt || '');

  const startedAt = performance.now();
  const completion = await cachedEngine.chat.completions.create({
    messages: [
      { role: 'system', content: finalSystem },
      { role: 'user', content: String(userPrompt || '') },
    ],
    temperature,
    max_tokens: expectJson ? 520 : 280,
  });

  const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
  const rawContent = completion?.choices?.[0]?.message?.content || '';
  const text = stripThinkTags(rawContent);
  if (!text) {
    throw new Error('O modelo local retornou uma resposta vazia. Tente novamente ou altere o modelo em Avançado.');
  }
  const json = expectJson ? tryExtractJson(text) : null;

  return {
    text,
    json,
    modelId: loadedModelId,
    latencyMs,
  };
}
