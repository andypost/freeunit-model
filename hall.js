'use strict';
/* The town hall: the house of the Elder, on trial (?try=hall). Plans of the next version, what comes after it, the order of decisions,
   and a first piece of work: read one change and send what you saw through a link to GitHub. Nothing is sent by the page itself.
   Facts: data/hall.json (node collect.mjs), and the public state of the project when the browser can reach it. */
const Hall = (() => {
  const LIVE = 'https://raw.githubusercontent.com/andypost/freeunit-model/state/state.json';
  const REPO = 'https://github.com/freeunitorg/freeunit';
  const ASK = 'https://github.com/freeunitorg/freeunit-harness/issues/new';
  /* state.json -> what the hall shows. hide: numbers that a maintainer keeps out of the page */
  function compact(s, hide = []) {
    const next = s.next_release || {}, m = (s.milestones || []).find(m => m.title === next.milestone) || {open: []};
    return {
      at: s.generated_at, stale: s.stale_after, released: s.latest_release && s.latest_release.tag,
      next: {title: next.milestone, due: next.due, open: next.open_items, closed: next.closed_items, checks: next.candidate && next.candidate.checks, url: m.url},
      open: (m.open || []).filter(i => !hide.includes(i.number)).map(i => ({n: i.number, title: i.title, draft: !!i.draft, kind: i.type})),
      later: (s.milestones || []).filter(x => x.title !== next.milestone).map(x => ({title: x.title, due: x.due || null, open: (x.open || []).length}))
    };
  }
  const QUESTIONS = [
    ['what', 'Do you understand what changes?', ['Yes', 'Partly', 'No']],
    ['why', 'Do you understand why it is needed?', ['Yes', 'Partly', 'No']],
    ['test', 'Is there a test for it?', ['Yes', 'No', 'I cannot tell']]
  ];
  /* the link that the reader opens and submits under their own name; only the fixed answers go into it */
  function report(n, answers) {
    const body = ['fu-reading/1', 'change: freeunitorg/freeunit#' + n, ...QUESTIONS.map(([key, , options]) => key + ': ' + options[answers[key]])].join('\n');
    return ASK + '?title=' + encodeURIComponent('Reading of freeunit#' + n) + '&body=' + encodeURIComponent(body + '\n');
  }
  const WORDS = {
   "ru": {
    "Title on GitHub": "Название на GitHub",
    "Below is the Elder’s book, an old copy for practice. Its numbers are not today’s.": "Ниже книга Старосты: старая копия для тренировки. Числа в ней не сегодняшние.",
    "All residents and houses": "Все жители и дома",
    "Town hall": "Ратуша",
    "Plans and work of the project. Facts from GitHub, {date}.": "Планы и работа проекта. Факты с GitHub, {date}.",
    "These facts are old. Look on GitHub.": "Эти факты устарели. Посмотрите на GitHub.",
    "Now": "Сейчас",
    "Next": "Дальше",
    "Principles": "Принципы",
    "Version {v}, planned for {due}": "Версия {v}, намечена на {due}",
    "Done: {closed}. Open: {open}.": "Готово: {closed}. Открыто: {open}.",
    "Checks of the trial version: passed {passed}, failed {failed}.": "Проверки пробной версии: прошло {passed}, не прошло {failed}.",
    "Given out last: {v}.": "Последняя вышедшая: {v}.",
    "Still open": "Ещё открыто",
    "Nothing is open.": "Открытого нет.",
    "Version {v}: {open} open": "Версия {v}: открыто {open}",
    "no date": "без срока",
    "When two goals conflict, the first one wins:": "Когда две цели спорят, побеждает та, что выше:",
    "Safety": "Безопасность",
    "Compatibility": "Совместимость",
    "Correctness": "Правильность",
    "Simplicity": "Простота",
    "Delivery speed": "Скорость выпуска",
    "The ten principles, as they are written (in English):": "Десять принципов дословно (на английском):",
    "Read one change": "Прочитать одно изменение",
    "Open the change on GitHub, look at it, then answer the three questions.": "Откройте изменение на GitHub, посмотрите его и ответьте на три вопроса.",
    "Open #{n}": "Открыть #{n}",
    "Do you understand what changes?": "Понятно ли, что меняется?",
    "Do you understand why it is needed?": "Понятно ли, зачем это нужно?",
    "Is there a test for it?": "Есть ли на это тест?",
    "Yes": "Да",
    "Partly": "Частично",
    "No": "Нет",
    "I cannot tell": "Не могу сказать",
    "Send through GitHub": "Отправить через GitHub",
    "GitHub opens with your answers filled in. Nothing is sent until you press the button there, under your own name. You need a GitHub account.": "GitHub откроется с вашими ответами. Ничего не уйдёт, пока вы не нажмёте кнопку там, под своим именем. Нужна учётная запись GitHub.",
    "Answer all three questions.": "Ответьте на все три вопроса.",
    "Opened from this browser: {list}. A reading counts when somebody else reads the same change.": "Открыто из этого браузера: {list}. Чтение засчитывается, когда то же изменение прочтёт кто-то ещё."
   },
   "es": {
    "Title on GitHub": "Título en GitHub",
    "Below is the Elder’s book, an old copy for practice. Its numbers are not today’s.": "Abajo está el libro del Anciano: una copia antigua para practicar. Sus cifras no son de hoy.",
    "All residents and houses": "Todos los habitantes y casas",
    "Town hall": "Ayuntamiento",
    "Plans and work of the project. Facts from GitHub, {date}.": "Planes y trabajo del proyecto. Datos de GitHub, {date}.",
    "These facts are old. Look on GitHub.": "Estos datos son antiguos. Míralo en GitHub.",
    "Now": "Ahora",
    "Next": "Después",
    "Principles": "Principios",
    "Version {v}, planned for {due}": "Versión {v}, prevista para el {due}",
    "Done: {closed}. Open: {open}.": "Hecho: {closed}. Abierto: {open}.",
    "Checks of the trial version: passed {passed}, failed {failed}.": "Pruebas de la versión de ensayo: superadas {passed}, fallidas {failed}.",
    "Given out last: {v}.": "La última publicada: {v}.",
    "Still open": "Aún abierto",
    "Nothing is open.": "No queda nada abierto.",
    "Version {v}: {open} open": "Versión {v}: {open} abiertos",
    "no date": "sin fecha",
    "When two goals conflict, the first one wins:": "Cuando dos objetivos chocan, gana el primero:",
    "Safety": "Seguridad",
    "Compatibility": "Compatibilidad",
    "Correctness": "Corrección",
    "Simplicity": "Sencillez",
    "Delivery speed": "Rapidez de entrega",
    "The ten principles, as they are written (in English):": "Los diez principios, tal como están escritos (en inglés):",
    "Read one change": "Leer un cambio",
    "Open the change on GitHub, look at it, then answer the three questions.": "Abre el cambio en GitHub, míralo y contesta las tres preguntas.",
    "Open #{n}": "Abrir #{n}",
    "Do you understand what changes?": "¿Entiendes qué cambia?",
    "Do you understand why it is needed?": "¿Entiendes por qué hace falta?",
    "Is there a test for it?": "¿Hay una prueba para ello?",
    "Yes": "Sí",
    "Partly": "En parte",
    "No": "No",
    "I cannot tell": "No lo sé",
    "Send through GitHub": "Enviar por GitHub",
    "GitHub opens with your answers filled in. Nothing is sent until you press the button there, under your own name. You need a GitHub account.": "GitHub se abre con tus respuestas. No se envía nada hasta que pulses allí el botón, con tu nombre. Necesitas una cuenta de GitHub.",
    "Answer all three questions.": "Contesta las tres preguntas.",
    "Opened from this browser: {list}. A reading counts when somebody else reads the same change.": "Abierto desde este navegador: {list}. Una lectura cuenta cuando otra persona lee el mismo cambio."
   },
   "de": {
    "Title on GitHub": "Titel auf GitHub",
    "Below is the Elder’s book, an old copy for practice. Its numbers are not today’s.": "Unten liegt das Buch des Ältesten: eine alte Kopie zum Üben. Seine Zahlen sind nicht von heute.",
    "All residents and houses": "Alle Bewohner und Häuser",
    "Town hall": "Rathaus",
    "Plans and work of the project. Facts from GitHub, {date}.": "Pläne und Arbeit des Projekts. Stand auf GitHub: {date}.",
    "These facts are old. Look on GitHub.": "Diese Angaben sind alt. Sieh auf GitHub nach.",
    "Now": "Jetzt",
    "Next": "Danach",
    "Principles": "Grundsätze",
    "Version {v}, planned for {due}": "Version {v}, geplant für {due}",
    "Done: {closed}. Open: {open}.": "Erledigt: {closed}. Offen: {open}.",
    "Checks of the trial version: passed {passed}, failed {failed}.": "Prüfungen der Probeversion: {passed} bestanden, {failed} fehlgeschlagen.",
    "Given out last: {v}.": "Zuletzt erschienen: {v}.",
    "Still open": "Noch offen",
    "Nothing is open.": "Nichts ist offen.",
    "Version {v}: {open} open": "Version {v}: {open} offen",
    "no date": "ohne Termin",
    "When two goals conflict, the first one wins:": "Wenn zwei Ziele sich widersprechen, gewinnt das obere:",
    "Safety": "Sicherheit",
    "Compatibility": "Kompatibilität",
    "Correctness": "Korrektheit",
    "Simplicity": "Einfachheit",
    "Delivery speed": "Liefertempo",
    "The ten principles, as they are written (in English):": "Die zehn Grundsätze im Wortlaut (auf Englisch):",
    "Read one change": "Eine Änderung lesen",
    "Open the change on GitHub, look at it, then answer the three questions.": "Öffne die Änderung auf GitHub, sieh sie an und beantworte die drei Fragen.",
    "Open #{n}": "#{n} öffnen",
    "Do you understand what changes?": "Verstehst du, was sich ändert?",
    "Do you understand why it is needed?": "Verstehst du, warum das nötig ist?",
    "Is there a test for it?": "Gibt es einen Test dafür?",
    "Yes": "Ja",
    "Partly": "Teilweise",
    "No": "Nein",
    "I cannot tell": "Kann ich nicht sagen",
    "Send through GitHub": "Über GitHub senden",
    "GitHub opens with your answers filled in. Nothing is sent until you press the button there, under your own name. You need a GitHub account.": "GitHub öffnet sich mit deinen Antworten. Nichts wird gesendet, bis du dort unter deinem Namen auf den Knopf drückst. Du brauchst ein GitHub-Konto.",
    "Answer all three questions.": "Beantworte alle drei Fragen.",
    "Opened from this browser: {list}. A reading counts when somebody else reads the same change.": "Aus diesem Browser geöffnet: {list}. Eine Lektüre zählt, wenn jemand anderes dieselbe Änderung liest."
   },
   "fr": {
    "Title on GitHub": "Titre sur GitHub",
    "Below is the Elder’s book, an old copy for practice. Its numbers are not today’s.": "Plus bas, le livre de l’Ancien : une vieille copie pour s’exercer. Ses chiffres ne sont pas ceux d’aujourd’hui.",
    "All residents and houses": "Tous les habitants et maisons",
    "Town hall": "Mairie",
    "Plans and work of the project. Facts from GitHub, {date}.": "Plans et travail du projet. Données de GitHub, {date}.",
    "These facts are old. Look on GitHub.": "Ces données sont anciennes. Regardez sur GitHub.",
    "Now": "Maintenant",
    "Next": "Ensuite",
    "Principles": "Principes",
    "Version {v}, planned for {due}": "Version {v}, prévue le {due}",
    "Done: {closed}. Open: {open}.": "Fait : {closed}. Ouvert : {open}.",
    "Checks of the trial version: passed {passed}, failed {failed}.": "Contrôles de la version d’essai : {passed} réussis, {failed} en échec.",
    "Given out last: {v}.": "Dernière parue : {v}.",
    "Still open": "Encore ouvert",
    "Nothing is open.": "Rien n’est ouvert.",
    "Version {v}: {open} open": "Version {v} : {open} ouverts",
    "no date": "sans date",
    "When two goals conflict, the first one wins:": "Quand deux buts s’opposent, le premier l’emporte :",
    "Safety": "Sécurité",
    "Compatibility": "Compatibilité",
    "Correctness": "Exactitude",
    "Simplicity": "Simplicité",
    "Delivery speed": "Rapidité de livraison",
    "The ten principles, as they are written (in English):": "Les dix principes tels qu’ils sont écrits (en anglais) :",
    "Read one change": "Lire une modification",
    "Open the change on GitHub, look at it, then answer the three questions.": "Ouvrez la modification sur GitHub, regardez-la, puis répondez aux trois questions.",
    "Open #{n}": "Ouvrir #{n}",
    "Do you understand what changes?": "Comprenez-vous ce qui change ?",
    "Do you understand why it is needed?": "Comprenez-vous pourquoi c’est nécessaire ?",
    "Is there a test for it?": "Y a-t-il un test pour cela ?",
    "Yes": "Oui",
    "Partly": "En partie",
    "No": "Non",
    "I cannot tell": "Je ne sais pas",
    "Send through GitHub": "Envoyer par GitHub",
    "GitHub opens with your answers filled in. Nothing is sent until you press the button there, under your own name. You need a GitHub account.": "GitHub s’ouvre avec vos réponses. Rien n’est envoyé tant que vous n’appuyez pas là-bas sur le bouton, sous votre nom. Il faut un compte GitHub.",
    "Answer all three questions.": "Répondez aux trois questions.",
    "Opened from this browser: {list}. A reading counts when somebody else reads the same change.": "Ouvert depuis ce navigateur : {list}. Une lecture compte quand une autre personne lit la même modification."
   },
   "uk": {
    "Title on GitHub": "Назва на GitHub",
    "Below is the Elder’s book, an old copy for practice. Its numbers are not today’s.": "Нижче книга Старости: стара копія для тренування. Числа в ній не сьогоднішні.",
    "All residents and houses": "Усі мешканці та будинки",
    "Town hall": "Ратуша",
    "Plans and work of the project. Facts from GitHub, {date}.": "Плани та робота проєкту. Факти з GitHub, {date}.",
    "These facts are old. Look on GitHub.": "Ці факти застаріли. Подивіться на GitHub.",
    "Now": "Зараз",
    "Next": "Далі",
    "Principles": "Принципи",
    "Version {v}, planned for {due}": "Версія {v}, запланована на {due}",
    "Done: {closed}. Open: {open}.": "Готово: {closed}. Відкрито: {open}.",
    "Checks of the trial version: passed {passed}, failed {failed}.": "Перевірки пробної версії: пройшло {passed}, не пройшло {failed}.",
    "Given out last: {v}.": "Остання випущена: {v}.",
    "Still open": "Ще відкрито",
    "Nothing is open.": "Відкритого немає.",
    "Version {v}: {open} open": "Версія {v}: відкрито {open}",
    "no date": "без терміну",
    "When two goals conflict, the first one wins:": "Коли дві цілі суперечать, перемагає вища:",
    "Safety": "Безпека",
    "Compatibility": "Сумісність",
    "Correctness": "Правильність",
    "Simplicity": "Простота",
    "Delivery speed": "Швидкість випуску",
    "The ten principles, as they are written (in English):": "Десять принципів дослівно (англійською):",
    "Read one change": "Прочитати одну зміну",
    "Open the change on GitHub, look at it, then answer the three questions.": "Відкрийте зміну на GitHub, перегляньте її та дайте відповідь на три запитання.",
    "Open #{n}": "Відкрити #{n}",
    "Do you understand what changes?": "Чи зрозуміло, що змінюється?",
    "Do you understand why it is needed?": "Чи зрозуміло, навіщо це потрібно?",
    "Is there a test for it?": "Чи є на це тест?",
    "Yes": "Так",
    "Partly": "Частково",
    "No": "Ні",
    "I cannot tell": "Не можу сказати",
    "Send through GitHub": "Надіслати через GitHub",
    "GitHub opens with your answers filled in. Nothing is sent until you press the button there, under your own name. You need a GitHub account.": "GitHub відкриється з вашими відповідями. Нічого не піде, доки ви не натиснете кнопку там, під своїм іменем. Потрібен обліковий запис GitHub.",
    "Answer all three questions.": "Дайте відповідь на всі три запитання.",
    "Opened from this browser: {list}. A reading counts when somebody else reads the same change.": "Відкрито з цього браузера: {list}. Читання зараховується, коли ту саму зміну прочитає хтось інший."
   }
  };
  const PRIORITY = ['Safety', 'Compatibility', 'Correctness', 'Simplicity', 'Delivery speed'];
  const KEY = 'fu-hall-read';

  /* newer facts, if this browser can reach them; the list of hidden numbers comes with the build */
  async function newer(facts) {
    try {
      const r = await fetch(LIVE), s = r.ok && await r.json();
      if (s && s.version === 1 && Date.parse(s.generated_at) > Date.parse(facts.at)) return {...facts, ...compact(s, facts.hide)};
    } catch (e) { /* the copy of the build stays */ }
    return facts;
  }

  /* on the map the panel gets shorter: one row leads to the hall, the long list of residents folds up */
  async function map(list) {
    await I18N.start();
    let facts; try { facts = await (await fetch('data/hall.json')).json(); } catch (e) { console.warn(e); return; }
    const T = words(), all = document.createElement('details'), sum = document.createElement('summary'), row = document.createElement('a');
    row.id = 'hall-row'; row.className = 'btn'; row.href = 'elder/index.html'; row.style.cssText = 'display:block;width:auto;margin:12px 18px';
    all.id = 'all'; all.style.margin = '0 0 12px'; sum.style.cssText = 'cursor:pointer;margin:0 18px;min-height:44px;font-weight:600';
    const pick = document.getElementById('pick'); (document.getElementById('welcome') || pick).before(row); pick.before(all); all.append(sum, pick, list);
    const open = card => { if (!all.open) { all.open = true; card.scrollIntoView({block: 'nearest'}); } };
    new MutationObserver(l => { const card = l.map(m => m.target).find(t => t.matches('details.who') && t.open); if (card) open(card); }).observe(list, {attributes: true, attributeFilter: ['open'], subtree: true});
    const name = () => { row.textContent = T('Town hall') + ' · ' + T('Version {v}: {open} open', {v: facts.next.title, open: facts.next.open}); sum.textContent = T('All residents and houses'); };
    I18N.on(name); name();
    facts = await newer(facts); name();   /* the row and the hall count from the same facts */
  }
  const words = () => (s, v) => { const w = WORDS[I18N.code], x = w && w[s] || s; return v ? x.replace(/\{(\w+)\}/g, (m, k) => k in v ? v[k] : m) : x; };

  async function start() {
    if (typeof Flags === 'undefined' || !Flags.trying('hall')) return;
    const list = document.getElementById('list');
    if (list && document.getElementById('walk')) return map(list);
    const aside = document.querySelector('aside'), top = aside && aside.querySelector('.top');
    if (!top) return;   /* the hall stands at the top of the panel, the book of the Elder follows */
    await I18N.start();
    let facts;
    try { const r = await fetch('data/hall.json'); if (!r.ok) throw new Error(String(r.status)); facts = await r.json(); if (facts.format !== 'fu-hall/1') throw new Error(facts.format); }
    catch (e) { console.warn(e); return; }   /* without facts there is no hall, the book of the Elder stays as it was */
    const T = words();
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
    const link = (href, text, cls) => { const a = el('a', cls, text); a.href = href; a.target = '_blank'; a.rel = 'noopener'; a.style.color = 'var(--gold)'; return a; };
    const day = d => d ? new Date(d).toLocaleDateString(I18N.code, {dateStyle: 'long', timeZone: 'UTC'}) : T('no date');
    const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } };

    const box = el('section'); box.id = 'hall'; box.style.cssText = 'margin:12px 0;padding:12px;border:2px solid var(--gold);border-radius:14px'; (top.querySelector('#hello') || top.lastElementChild).after(box);
    const old = el('p', 'small'); old.id = 'hall-old'; box.after(old);   /* the book below counts an old copy */
    let tab = 'now', pick = 0, answers = {};

    function now() {
      const n = facts.next, out = [el('h2', '', T('Version {v}, planned for {due}', {v: n.title, due: day(n.due)})), el('p', '', T('Done: {closed}. Open: {open}.', {closed: n.closed, open: n.open}))];
      if (n.checks) out.push(el('p', 'small', T('Checks of the trial version: passed {passed}, failed {failed}.', n.checks)));
      out.push(el('p', 'small', T('Given out last: {v}.', {v: facts.released})), el('h2', '', T('Still open')));
      if (!facts.open.length) out.push(el('p', 'small', T('Nothing is open.')));
      for (const i of facts.open) { const p = el('p', 'row'), t = el('span', '', ' ' + (i.title || T('Title on GitHub'))); if (i.title) t.lang = 'en';   /* the public state leaves out titles by outside authors */
         p.append(link(REPO + (i.kind === 'issue' ? '/issues/' : '/pull/') + i.n, '#' + i.n), t); out.push(p); }
      return [...out, ...reading()];
    }
    function reading() {
      const pulls = facts.open.filter(i => i.kind !== 'issue' && !/^release:/.test(i.title));
      if (!pulls.length) return [];
      const d = el('details'), s = el('summary', '', T('Read one change')); d.append(s); d.open = pick > 0;
      const which = el('select'); which.setAttribute('aria-label', T('Read one change'));
      for (const i of pulls) { const o = el('option', '', '#' + i.n + ' ' + (i.title || T('Title on GitHub'))); o.value = i.n; which.append(o); }
      if (pick && !pulls.some(i => i.n === pick)) { pick = pulls[0].n; answers = {}; }   /* newer facts dropped the change: the answers were about that one */
      which.value = pick || pulls[0].n;
      const open = link(REPO + '/pull/' + which.value, T('Open #{n}', {n: which.value}));
      which.addEventListener('change', () => { pick = +which.value; answers = {}; draw(); });
      d.append(el('p', 'small', T('Open the change on GitHub, look at it, then answer the three questions.')), which, el('p', '', ''), open);
      for (const [key, question, options] of QUESTIONS) {
        const label = el('label', '', T(question)), sel = el('select'); label.htmlFor = sel.id = 'hall-' + key;
        sel.append(el('option', '', '…'), ...options.map((o, k) => { const x = el('option', '', T(o)); x.value = k; return x; }));
        sel.value = key in answers ? answers[key] : '…';
        sel.addEventListener('change', () => { pick = +which.value; if (sel.value === '…') delete answers[key]; else answers[key] = +sel.value; });
        d.append(label, sel);
      }
      const send = el('button', 'btn main', T('Send through GitHub')), hint = el('p', 'small', ''); send.type = 'button'; hint.setAttribute('role', 'status');
      send.addEventListener('click', () => {
        const n = +which.value;
        if (QUESTIONS.some(([key]) => !(key in answers))) { hint.textContent = T('Answer all three questions.'); return; }
        window.open(report(n, answers), '_blank', 'noopener');
        try { localStorage.setItem(KEY, JSON.stringify([...new Set([...read(), n])])); } catch (e) { /* no storage */ }
        pick = n; answers = {}; draw();
      });
      d.append(send, hint, el('p', 'small', T('GitHub opens with your answers filled in. Nothing is sent until you press the button there, under your own name. You need a GitHub account.')));
      const mine = read(); if (mine.length) d.append(el('p', 'small', T('Opened from this browser: {list}. A reading counts when somebody else reads the same change.', {list: mine.map(n => '#' + n).join(', ')})));
      return [d];
    }
    const next = () => facts.later.map(v => el('p', 'row', T('Version {v}: {open} open', {v: v.title, open: v.open}) + ' · ' + day(v.due)));
    function principles() {
      const p = facts.principles, list = el('ol'), titles = el('ol'); titles.lang = 'en';
      list.append(...PRIORITY.map(s => el('li', '', T(s)))); titles.append(...p.titles.map(s => el('li', '', s)));
      return [el('p', '', T('When two goals conflict, the first one wins:')), list, el('p', 'small', T('The ten principles, as they are written (in English):')), titles, link(REPO + '/blob/' + p.commit + '/PRINCIPLES.md', 'PRINCIPLES.md')];
    }
    function draw() {
      old.textContent = T('Below is the Elder’s book, an old copy for practice. Its numbers are not today’s.');
      const tabs = el('div'); tabs.style.cssText = 'display:flex;gap:6px';
      for (const [id, name] of [['now', 'Now'], ['next', 'Next'], ['why', 'Principles']]) {
        const b = el('button', 'btn' + (tab === id ? ' main' : ''), T(name)); b.type = 'button'; b.setAttribute('aria-pressed', tab === id);
        b.addEventListener('click', () => { tab = id; draw(); box.querySelector('[aria-pressed="true"]').focus(); }); tabs.append(b);
      }
      const late = facts.stale && Date.now() > Date.parse(facts.stale);
      box.replaceChildren(el('h2', '', T('Town hall')), el('p', 'small', T('Plans and work of the project. Facts from GitHub, {date}.', {date: new Date(facts.at).toLocaleString(I18N.code, {dateStyle: 'medium', timeStyle: 'short'})})),
        ...(late ? [el('p', 'note', T('These facts are old. Look on GitHub.'))] : []), tabs, ...(tab === 'now' ? now() : tab === 'next' ? next() : principles()));
    }
    I18N.on(draw); draw();
    const fresh = await newer(facts); if (fresh !== facts) { facts = fresh; draw(); }   /* nothing new: the reader's open panel stays */
  }
  return {LIVE, REPO, WORDS, PRIORITY, compact, report, QUESTIONS, start};
})();
if (typeof module !== 'undefined') module.exports = Hall;
else Hall.start();
