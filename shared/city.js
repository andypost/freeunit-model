'use strict';
/* The way back to the map of the city, for the pages of the game. Copy the file into the page folder and put
   <script src="city.js"></script> after the markup: a round link appears before the choice of the language. */
(() => {
  const MAP = '../index.html', NAME = {en: 'Map of the city', ru: 'Карта города', uk: 'Мапа міста', de: 'Stadtplan', fr: 'Plan de la ville', es: 'Mapa de la ciudad'};
  const lang = document.getElementById('lang'); if (!lang) return;
  const a = document.createElement('a'), box = document.createElement('span'), root = document.documentElement;
  a.href = MAP; a.target = '_blank'; a.rel = 'noopener'; a.id = 'city'; a.dataset.raw = '';
  a.style.cssText = 'display:inline-flex;align-items:center;min-height:44px;padding:0 12px;color:inherit;font-size:15px;font-weight:500;text-decoration:underline;text-underline-offset:3px;white-space:nowrap';
  const inRow = lang.parentElement.matches('.tools');              /* a row of buttons: no box, and only a sign on a narrow screen */
  box.style.cssText = inRow ? 'display:contents' : 'display:flex;flex-wrap:wrap;align-items:center;gap:4px;' + (getComputedStyle(lang).marginTop === 'auto' ? 'margin-top:auto;' : '');
  lang.before(box); box.append(a, lang);
  const head = box.parentElement, h1 = head.matches('.head') && head.querySelector('h1'); if (h1) { head.style.flexWrap = 'wrap'; h1.style.minWidth = 'min-content'; }   /* a long name keeps its words whole */
  /* a panel with a result is long: the way back stands at its end too */
  const aside = document.querySelector('aside'), low = aside && a.cloneNode(); if (low) { low.id = ''; low.style.margin = '4px 6px 16px'; aside.append(low); }
  const narrow = matchMedia('(max-width: 760px)');
  const name = () => { const n = NAME[root.lang] || NAME.en; if (low) low.textContent = n; const sign = inRow && narrow.matches; a.textContent = sign ? '⌂' : n; a.setAttribute('aria-label', n); a.title = n; a.style.padding = sign ? '0 4px' : '0 12px'; a.style.fontSize = sign ? '24px' : '15px'; a.style.textDecoration = sign ? 'none' : 'underline'; };
  narrow.addEventListener('change', name);
  new MutationObserver(name).observe(root, {attributes: true, attributeFilter: ['lang']}); name();
})();
