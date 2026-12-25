/* The models that think for the residents of the town, from models.json: a new model is one entry there, and a model nobody knows gets a neutral sign.
   Models.of(list, 'nvidia/nemotron-3-super:free') gives the entry, Models.sign(entry) a small round sign as SVG for a page without 3D. */
(typeof window === 'undefined' ? globalThis : window).Models = {
  /* how a bot names its model differs from day to day: a maker in front, a version behind, spaces or dashes. The longest beginning that fits wins, and only a whole word counts */
  of(list, said) {
    const name = String(said ?? '').toLowerCase().trim().replace(/^.*\//, '').replace(/[\s_]+/g, '-');
    const fits = list.models.flatMap(m => m.said.filter(s => name.startsWith(s) && !/^[a-z]/.test(name.slice(s.length))).map(s => [s.length, m])).sort((a, b) => b[0] - a[0])[0];
    return fits ? fits[1] : {id: 'unknown', ...list.unknown};
  },
  sign: m => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="11" fill="${m.color}" stroke="#fff8e6" stroke-width="1.5"/><text x="12" y="16" text-anchor="middle" font-family="sans-serif" font-size="11" font-weight="700" fill="#fff">${m.letters}</text></svg>`
};
