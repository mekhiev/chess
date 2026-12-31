const STORAGE_KEY = 'portal_ui_state_v1';

const loadState = () => {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY)) || {};
  } catch {
    return {};
  }
};

const saveState = (patch) => {
  try {
    const next = { ...loadState(), ...patch };
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {}
};

const burger = document.querySelector('.burger');
const nav = document.querySelector('[data-nav]');
const links = [...document.querySelectorAll('.nav-link, .bottom-nav__link')];
const tickerEl = document.querySelector('[data-ticker]');

const setActiveHref = (href) => {
  links.forEach((a) => {
    a.classList.toggle('is-active', a.getAttribute('href') === href);
  });
};

const state = loadState();
if (state.activeHref) {
  setActiveHref(state.activeHref);
}

burger?.addEventListener('click', () => {
  const expanded = burger.getAttribute('aria-expanded') === 'true';
  burger.setAttribute('aria-expanded', String(!expanded));
  nav?.classList.toggle('is-open', !expanded);
});

links.forEach((link) => {
  link.addEventListener('click', () => {
    const href = link.getAttribute('href');
    setActiveHref(href);
    saveState({ activeHref: href });
    burger?.setAttribute('aria-expanded', 'false');
    nav?.classList.remove('is-open');
  });
});

const tickerItems = [
  'Обновлен разбор последнего тура — читайте в ленте',
  'Синхронизация состояния между переходами активна',
  'Адаптивная сетка проверена для 360px и 1440px'
];
let idx = Number.isInteger(state.tickerIdx) ? state.tickerIdx : 0;

const renderTicker = () => {
  if (!tickerEl) return;
  tickerEl.textContent = tickerItems[idx % tickerItems.length];
  idx = (idx + 1) % tickerItems.length;
  saveState({ tickerIdx: idx });
};

renderTicker();
setInterval(renderTicker, 5000);
