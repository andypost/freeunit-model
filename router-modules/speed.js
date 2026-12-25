'use strict';
/*
 * One speed button for all pages of the game that move.
 *
 *   const speed = createSpeed({button: $('speed'), t: I18N.t, onchange: () => {}});
 *   dt = speed.scale(dt);        for the time of the story; snow, smoke and the camera keep the plain dt
 *   speed.relabel();             after a change of the language
 *   speed.enable(false);         where time is real (live numbers): hides the button, the speed is 1
 *
 * The button goes ×1, ×2, ×4 and back to ×1, so does the key S (by its place on the keyboard, so also in Cyrillic).
 * The choice is kept in localStorage "fu-speed" and is the same on every page, also in other open tabs.
 * With prefers-reduced-motion a page starts at ×1 whatever was kept: nobody gets fast motion without asking on this page.
 * hideWhenStill: true is for a page that shows no walk at all with reduced motion: there the button is hidden.
 * Several buttons may be given as an array, all show the same speed.
 * Pause and play stay with the page: its button #play and the space key.
 * The markup is an empty <button class="btn" id="speed" type="button" data-raw></button>, the texts are in texts.json.
 */
function createSpeed({button, t = s => s, onchange = () => {}, hideWhenStill = false, key = 'fu-speed'} = {}) {
  const STEPS = [1, 2, 4], still = matchMedia('(prefers-reduced-motion: reduce)');
  const known = v => STEPS.includes(+v) ? +v : 1;
  let value = 1, on = true, active = true;
  if (!still.matches) try { value = known(localStorage.getItem(key)); } catch (e) { /* no storage */ }

  const buttons = [button].flat(), texts = buttons.map(b => {
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS(icon.namespaceURI, 'path');
    icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true'); icon.style.cssText = 'width:20px;height:20px;fill:currentColor;flex:none';
    path.setAttribute('d', 'M3 5l9 7-9 7zM12 5l9 7-9 7z'); icon.append(path);
    const box = document.createElement('span'), text = document.createElement('span');
    box.style.cssText = 'display:inline-flex;vertical-align:middle;align-items:center;gap:6px'; text.style.cssText = 'min-width:1.5em;text-align:left;font-variant-numeric:tabular-nums';
    box.append(icon, text); b.replaceChildren(box); b.addEventListener('click', () => next(false)); return text;
  });
  /* A screen reader hears the new speed also when the key was used and the button has no focus. */
  const status = document.createElement('span'); status.setAttribute('role', 'status');
  status.style.cssText = 'position:fixed;bottom:0;left:0;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
  document.body.append(status);

  function draw() {
    const name = t('Speed ×{n}', {n: value});
    on = active && !(hideWhenStill && still.matches);
    buttons.forEach((b, i) => { texts[i].textContent = '×' + value; b.hidden = !on; b.setAttribute('aria-label', name); b.title = name + ' (S)'; });
  }
  function set(v, say) {
    value = known(v); draw();
    if (say) status.textContent = t('Speed ×{n}', {n: value});
    onchange(value);
  }
  function next(say) {
    set(STEPS[(STEPS.indexOf(value) + 1) % STEPS.length], say);
    try { localStorage.setItem(key, String(value)); } catch (e) { /* no storage */ }
  }
  document.addEventListener('keydown', e => {
    if (!on || e.code !== 'KeyS' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input,select,textarea,[contenteditable]')) return;
    next(true);
  });
  addEventListener('storage', e => { if (e.key === key && !still.matches) set(e.newValue, false); });
  still.addEventListener('change', draw);
  draw();
  return {
    get value() { return on ? value : 1; },
    scale: dt => on ? dt * value : dt,
    relabel: draw,
    enable(v) { active = v; draw(); }
  };
}
