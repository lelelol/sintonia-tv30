const THEME_KEY = 'sintonia_theme';
const GLASS_KEY = 'sintonia_glass_opacity';
const VALID_THEMES = new Set(['system', 'light', 'dark']);
const DEFAULT_GLASS_OPACITY = 0.55;

const TAB_TITLES = {
  catchup: 'Resumo',
  ask: 'Perguntar',
  privacy: 'Privacidade',
};

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

function normalizeTheme(value) {
  return VALID_THEMES.has(value) ? value : 'system';
}

function normalizeGlassOpacity(value) {
  const num = Number.parseFloat(value);
  if (!Number.isFinite(num)) return DEFAULT_GLASS_OPACITY;
  return Math.min(1, Math.max(0, Math.round(num * 100) / 100));
}

function applyTheme(theme) {
  const normalized = normalizeTheme(theme);
  const root = document.documentElement;
  root.classList.remove('theme-light', 'theme-dark');
  if (normalized === 'light') root.classList.add('theme-light');
  if (normalized === 'dark') root.classList.add('theme-dark');

  document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    const active = btn.dataset.themeChoice === normalized;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
}

function applyGlassOpacity(opacity) {
  const normalized = normalizeGlassOpacity(opacity);
  document.documentElement.style.setProperty('--glass-opacity', String(normalized));

  const pctText = `${Math.round(normalized * 100)}%`;
  document.querySelectorAll('[data-glass-slider]').forEach((input) => {
    if (input.value !== String(normalized)) {
      input.value = String(normalized);
    }
  });
  document.querySelectorAll('[data-glass-value]').forEach((label) => {
    label.textContent = pctText;
  });
}

function syncAppearanceFromStorage() {
  applyTheme(readStorage(THEME_KEY));
  applyGlassOpacity(readStorage(GLASS_KEY));
}

function updatePhoneTitle(titleText) {
  const inlineTitle = document.getElementById('phoneInlineTitle');
  const largeTitle = document.getElementById('phoneLargeTitle');
  if (inlineTitle) inlineTitle.textContent = titleText;
  if (largeTitle) largeTitle.textContent = titleText;
}

function syncPhoneTitleFromActiveState() {
  const viewApp = document.getElementById('viewApp');
  if (viewApp && viewApp.classList.contains('hidden')) {
    updatePhoneTitle('Sintonia');
    return;
  }
  const activeTab = document.querySelector('.tab-btn.active');
  const tabName = activeTab?.dataset?.tab;
  updatePhoneTitle(TAB_TITLES[tabName] || 'Sintonia');
}

function openSheet(sheetId) {
  const backdrop = document.getElementById(sheetId);
  if (!backdrop) return;
  backdrop.classList.remove('hidden');
  backdrop.setAttribute('aria-hidden', 'false');
}

function closeSheet(backdrop) {
  if (!backdrop) return;
  backdrop.classList.add('hidden');
  backdrop.setAttribute('aria-hidden', 'true');
}

function initAppearanceControls() {
  document.querySelectorAll('[data-theme-choice]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTheme = normalizeTheme(btn.dataset.themeChoice);
      writeStorage(THEME_KEY, nextTheme);
      applyTheme(nextTheme);
    });
  });

  document.querySelectorAll('[data-glass-slider]').forEach((input) => {
    const handleGlassInput = () => {
      const nextOpacity = normalizeGlassOpacity(input.value);
      writeStorage(GLASS_KEY, String(nextOpacity));
      applyGlassOpacity(nextOpacity);
    };
    input.addEventListener('input', handleGlassInput);
    input.addEventListener('change', handleGlassInput);
  });
}

// Projeção de momento (estilo iOS): distância extra que um arremesso percorreria.
function projectMomentum(velocityPxPerSec, decelerationRate = 0.998) {
  return ((velocityPxPerSec / 1000) * decelerationRate) / (1 - decelerationRate);
}

// Resistência elástica além do limite: cresce cada vez menos quanto mais se puxa.
function rubberBand(offset, limit = 120) {
  return (limit * offset) / (limit + Math.abs(offset));
}

function initSheetDrag(handle, sheet, onDragState) {
  let pointerId = null;
  let startY = 0;
  let offset = 0;
  let samples = [];

  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  handle.addEventListener('pointerdown', (event) => {
    if (pointerId !== null || (event.pointerType === 'mouse' && event.button !== 0)) return;
    pointerId = event.pointerId; // um dedo por vez: ignora multi-touch
    startY = event.clientY;
    offset = 0;
    samples = [{ y: event.clientY, t: event.timeStamp }];
    onDragState(false);
    handle.setPointerCapture(pointerId);
    sheet.style.transition = 'none';
  });

  handle.addEventListener('pointermove', (event) => {
    if (event.pointerId !== pointerId) return;
    const raw = event.clientY - startY;
    if (Math.abs(raw) > 6) onDragState(true);
    // Para baixo segue o dedo 1:1; para cima, só elástico (o painel não cresce além do máximo).
    offset = raw > 0 ? raw : rubberBand(raw);
    sheet.style.transform = `translateY(${offset}px)`;
    samples.push({ y: event.clientY, t: event.timeStamp });
    if (samples.length > 5) samples.shift();
  });

  const finish = (event) => {
    if (event.pointerId !== pointerId) return;
    pointerId = null;
    const first = samples[0];
    const last = samples[samples.length - 1];
    const dt = Math.max(1, last.t - first.t);
    const velocity = ((last.y - first.y) / dt) * 1000;
    const projected = offset + projectMomentum(velocity);
    const height = sheet.getBoundingClientRect().height;
    const detent = sheet.getAttribute('data-detent');

    sheet.style.transition = reduceMotion()
      ? 'none'
      : 'transform 420ms cubic-bezier(0.32, 0.72, 0, 1)';

    if (projected > height * 0.5) {
      const backdrop = sheet.closest('.ios-sheet-backdrop, .modal-backdrop');
      sheet.style.transform = `translateY(${height}px)`;
      const done = () => {
        closeSheet(backdrop);
        sheet.style.transform = '';
        sheet.style.transition = '';
      };
      if (reduceMotion()) done();
      else setTimeout(done, 300);
      return;
    }
    if (projected < -60) sheet.setAttribute('data-detent', 'large');
    else if (projected > 60 && detent === 'large') sheet.setAttribute('data-detent', 'medium');
    sheet.style.transform = '';
  };

  handle.addEventListener('pointerup', finish);
  handle.addEventListener('pointercancel', finish);
}

function initSheets() {
  document.querySelectorAll('[data-open-sheet]').forEach((trigger) => {
    trigger.addEventListener('click', () => {
      if (trigger.dataset.openSheet) {
        openSheet(trigger.dataset.openSheet);
      }
    });
  });

  document.querySelectorAll('[data-close-sheet]').forEach((closer) => {
    closer.addEventListener('click', () => {
      const targetId = closer.dataset.closeSheet;
      const backdrop = targetId
        ? document.getElementById(targetId)
        : closer.closest('.ios-sheet-backdrop, .modal-backdrop');
      closeSheet(backdrop);
    });
  });

  document.querySelectorAll('.ios-sheet-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) {
        closeSheet(backdrop);
      }
    });
  });

  document.querySelectorAll('.ios-sheet-grabber').forEach((grabber) => {
    const sheet = grabber.closest('.ios-sheet, .modal-card');
    if (!sheet) return;
    let dragged = false;

    grabber.addEventListener('click', () => {
      if (dragged) return; // o arraste já decidiu o destino
      const current = sheet.getAttribute('data-detent');
      sheet.setAttribute('data-detent', current === 'large' ? 'medium' : 'large');
    });

    initSheetDrag(grabber, sheet, (moved) => {
      dragged = moved;
    });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    document.querySelectorAll('.ios-sheet-backdrop:not(.hidden)').forEach((backdrop) => {
      closeSheet(backdrop);
    });
  });
}

function initPhoneShell() {
  const navbar = document.getElementById('phoneNavbar');
  const bottomTabs = document.getElementById('bottomTabs');
  const contentEl = document.querySelector('.content');

  if (navbar || bottomTabs) {
    let lastScrollTop = 0;
    let rafId = null;

    const updateOnScroll = () => {
      rafId = null;
      const winScroll = window.scrollY || document.documentElement.scrollTop || 0;
      const boxScroll = contentEl ? contentEl.scrollTop : 0;
      const scrollTop = Math.max(winScroll, boxScroll);

      if (navbar) {
        navbar.setAttribute('data-scrolled', scrollTop > 28 ? 'true' : 'false');
      }

      if (bottomTabs) {
        if (scrollTop <= 48) {
          bottomTabs.setAttribute('data-compact', 'false');
        } else if (scrollTop > lastScrollTop + 2) {
          bottomTabs.setAttribute('data-compact', 'true');
        } else if (scrollTop < lastScrollTop - 2) {
          bottomTabs.setAttribute('data-compact', 'false');
        }
      }

      lastScrollTop = scrollTop;
    };

    const scheduleScrollUpdate = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateOnScroll);
    };

    window.addEventListener('scroll', scheduleScrollUpdate, { passive: true });
    if (contentEl) {
      contentEl.addEventListener('scroll', scheduleScrollUpdate, { passive: true });
    }
    updateOnScroll();
  }

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTitle = TAB_TITLES[btn.dataset.tab] || 'Sintonia';
      updatePhoneTitle(nextTitle);
    });
  });

  const viewApp = document.getElementById('viewApp');
  if (viewApp && typeof MutationObserver === 'function') {
    const observer = new MutationObserver(() => {
      syncPhoneTitleFromActiveState();
    });
    observer.observe(viewApp, { attributes: true, attributeFilter: ['class'] });
  }

  syncPhoneTitleFromActiveState();
}

function initUiShell() {
  if (new URLSearchParams(location.search).get('embedded') === '1') {
    document.body.classList.add('is-embedded');
  }

  syncAppearanceFromStorage();
  initAppearanceControls();
  initSheets();
  initPhoneShell();
}

// Apply theme & glass opacity immediately before DOMContentLoaded to minimize FOUC
syncAppearanceFromStorage();

window.addEventListener('storage', (event) => {
  if (event.key === THEME_KEY || event.key === GLASS_KEY || event.key === null) {
    syncAppearanceFromStorage();
  }
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initUiShell);
} else {
  initUiShell();
}
