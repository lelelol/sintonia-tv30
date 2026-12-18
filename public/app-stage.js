import { initTVController } from '/tv-controller.js';

const tv = initTVController();

const btnPresenterMenu = document.getElementById('btnPresenterMenu');
const presenterDrawer = document.getElementById('presenterDrawer');
const btnDemoLate = document.getElementById('btnDemoLate');
const btnAdminRevoke = document.getElementById('btnAdminRevoke');
const btnOpenAiModal = document.getElementById('btnOpenAiModal');
const btnCloseAiModal = document.getElementById('btnCloseAiModal');
const aiModalBackdrop = document.getElementById('aiModalBackdrop');
const aiProviderSelect = document.getElementById('aiProviderSelect');
const fieldsGemini = document.getElementById('fieldsGemini');
const fieldsOpenAI = document.getElementById('fieldsOpenAI');
const fieldsOllama = document.getElementById('fieldsOllama');
const btnSaveAiConfig = document.getElementById('btnSaveAiConfig');
const aiModalMsg = document.getElementById('aiModalMsg');

function togglePresenterDrawer(forceOpen) {
  if (!presenterDrawer) return;
  if (typeof forceOpen === 'boolean') {
    presenterDrawer.classList.toggle('hidden', !forceOpen);
  } else {
    presenterDrawer.classList.toggle('hidden');
  }
}

function syncProviderFields() {
  if (!aiProviderSelect) return;
  const val = aiProviderSelect.value;
  if (fieldsGemini) fieldsGemini.style.display = val === 'gemini' ? 'block' : 'none';
  if (fieldsOpenAI) fieldsOpenAI.style.display = val === 'openai_compatible' ? 'block' : 'none';
  if (fieldsOllama) fieldsOllama.style.display = val === 'ollama' ? 'block' : 'none';
}

async function refreshAiConfig() {
  try {
    const res = await fetch('/api/config/ai');
    if (!res.ok) return;
    const cfg = await res.json();
    if (aiProviderSelect) aiProviderSelect.value = cfg.provider || 'gemini';
    const geminiModel = document.getElementById('geminiModel');
    const aiBaseUrl = document.getElementById('aiBaseUrl');
    const aiModel = document.getElementById('aiModel');
    const ollamaBaseUrl = document.getElementById('ollamaBaseUrl');
    const ollamaModel = document.getElementById('ollamaModel');
    if (geminiModel) geminiModel.value = cfg.geminiModel || 'gemini-2.5-flash';
    if (aiBaseUrl) aiBaseUrl.value = cfg.baseUrl || '';
    if (aiModel) aiModel.value = cfg.model || 'llama-3.1-8b-instant';
    if (ollamaBaseUrl) ollamaBaseUrl.value = cfg.ollamaBaseUrl || 'http://localhost:11434';
    if (ollamaModel) ollamaModel.value = cfg.ollamaModel || 'gemma4:26b';
    syncProviderFields();
  } catch {
    // Ignora falha transitória
  }
}

if (btnPresenterMenu) {
  btnPresenterMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePresenterDrawer();
  });
}

document.addEventListener('keydown', (e) => {
  if (e.shiftKey && (e.key === 'D' || e.key === 'd')) {
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    e.preventDefault();
    togglePresenterDrawer();
  }
});

document.addEventListener('click', (e) => {
  if (
    presenterDrawer &&
    !presenterDrawer.classList.contains('hidden') &&
    !presenterDrawer.contains(e.target) &&
    e.target !== btnPresenterMenu &&
    !btnPresenterMenu?.contains(e.target)
  ) {
    togglePresenterDrawer(false);
  }
});

if (btnDemoLate) {
  btnDemoLate.addEventListener('click', () => {
    togglePresenterDrawer(false);
    tv.setLiveClock(245);
  });
}

if (btnAdminRevoke) {
  btnAdminRevoke.addEventListener('click', async () => {
    togglePresenterDrawer(false);
    try {
      await fetch('/tv/admin/revoke', { method: 'POST' });
    } catch {
      // Ignora erro de rede
    }
    await tv.refreshState();
  });
}

if (btnOpenAiModal) {
  btnOpenAiModal.addEventListener('click', async () => {
    togglePresenterDrawer(false);
    if (aiModalMsg) aiModalMsg.textContent = '';
    await refreshAiConfig();
    aiModalBackdrop?.classList.remove('hidden');
  });
}

if (btnCloseAiModal) {
  btnCloseAiModal.addEventListener('click', () => {
    aiModalBackdrop?.classList.add('hidden');
  });
}

if (aiProviderSelect) {
  aiProviderSelect.addEventListener('change', syncProviderFields);
}

if (btnSaveAiConfig) {
  btnSaveAiConfig.addEventListener('click', async () => {
    if (aiModalMsg) aiModalMsg.textContent = 'Salvando...';
    const body = {
      provider: aiProviderSelect?.value || 'gemini',
      geminiApiKey: document.getElementById('geminiApiKey')?.value || '',
      geminiModel: document.getElementById('geminiModel')?.value || '',
      baseUrl: document.getElementById('aiBaseUrl')?.value || '',
      apiKey: document.getElementById('aiApiKey')?.value || '',
      model: document.getElementById('aiModel')?.value || '',
      ollamaBaseUrl: document.getElementById('ollamaBaseUrl')?.value || '',
      ollamaModel: document.getElementById('ollamaModel')?.value || '',
    };

    try {
      const res = await fetch('/api/config/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const updated = await res.json();
      if (aiModalMsg) {
        aiModalMsg.textContent = updated.configured
          ? 'Configuração salva com sucesso.'
          : 'Preencha a chave ou URL do provedor.';
      }
      if (updated.configured) {
        setTimeout(() => aiModalBackdrop?.classList.add('hidden'), 650);
      }
    } catch {
      if (aiModalMsg) aiModalMsg.textContent = 'Erro ao salvar configuração.';
    }
  });
}

refreshAiConfig();
