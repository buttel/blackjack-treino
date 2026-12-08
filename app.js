import { Game, DEFAULT_RULES, SUITS, basicStrategy, handTotal, value, pairValue, actionOdds, deviation, suggestedBet, fullComposition } from './engine.js';

const $ = id => document.getElementById(id);
const KEY = 'bjt:v1';
const NAMES = { H: 'Pedir', S: 'Parar', D: 'Dobrar', P: 'Dividir', R: 'Desistir' };
const ICON = { H: 'hit', S: 'stand', P: 'split', R: 'surrender' };
const ORDER = ['S', 'H', 'D', 'P', 'R'];
const CHIPS = [5, 10, 25, 50, 100, 250];
// % aproximado de estouro da banca por carta aberta (6 baralhos)
const BUST = { 2: 35, 3: 37, 4: 40, 5: 42, 6: 42, 7: 26, 8: 24, 9: 23, 10: 23, 11: 17 };
const TITLE = { blackjack: 'Blackjack!', ganhou: 'Vitória!', charlie: 'Charlie!', perdeu: 'Derrota', estourou: 'Estourou', empate: 'Empate', desistiu: 'Desistiu' };
const SUIT_NAME = { '♥': 'copas', '♦': 'ouros', '♣': 'paus', '♠': 'espadas' };
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

const freshStats = () => ({ cat: { hard: [0, 0], soft: [0, 0], pair: [0, 0] }, miss: {}, quiz: [0, 0], cost: 0 });
const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
const S = {
  rules: { ...DEFAULT_RULES, ...saved.rules },
  learn: saved.learn ?? 'dica',
  hud: !!saved.hud, quiz: !!saved.quiz, sound: saved.sound ?? true, dev: saved.dev ?? true, ch: null,
  bet: saved.bet ?? 25,
  stats: saved.stats ?? freshStats(),
  view: 'bet', auto: false, paused: false, fin: null, fb: null, why: false,
  lastLearn: saved.learn && saved.learn !== 'dica' ? saved.learn : 'correcao',
  drill: null, filter: 'all', streakDrill: 0, session: 0,
  wins: 0, winSum: 0,
};
S.stats.cost ??= 0;
const game = new Game(S.rules, saved.bank ?? 1000);

function save() {
  // aposta em jogo volta pra banca se o app fechar no meio da rodada
  const inPlay = game.phase === 'play' ? game.hands.reduce((s, h) => s + h.bet, 0) : 0;
  const { rules, learn, hud, quiz, sound, dev, bet, stats } = S;
  localStorage.setItem(KEY, JSON.stringify({ rules, learn, hud, quiz, sound, dev, bet, stats, bank: game.bank + inPlay }));
}

const nf = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });
const fmt = n => nf.format(n);
const signed = n => (n > 0 ? '+' : n < 0 ? '−' : '') + fmt(Math.abs(n));
const upName = r => (value(r) === 11 ? 'A' : String(value(r)));
const pct = ([ok, n]) => (n ? Math.round((100 * ok) / n) + '%' : '-');
const sumCat = () => Object.values(S.stats.cat).reduce((a, [ok, n]) => [a[0] + ok, a[1] + n], [0, 0]);
const icon = id => `<svg class="i" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
const chipEl = (v, cls = '') => { const c = el('div', 'chip ' + cls, cls.includes('mini') ? '' : fmt(v)); c.dataset.v = v; return c; };

// ---------- tempo (pulável) ----------
let runId = 0, skipWait = null;
const wait = ms => new Promise(r => { const t = setTimeout(r, REDUCED ? Math.min(ms, 250) : ms); skipWait = () => { clearTimeout(t); r(); }; });

// ---------- som (sintetizado no app, sem arquivos: funciona offline) ----------
let ac, noiseBuf;
function audio() {
  if (!S.sound || !window.AudioContext) return null;
  ac ||= new AudioContext();
  if (ac.state === 'suspended') ac.resume();
  return ac;
}
// iOS: 'playback' toca mesmo com a chave no silencioso (e pode pausar música de outro app); 'ambient' respeita a chave
function setSession() { if (navigator.audioSession) navigator.audioSession.type = S.sound ? 'playback' : 'ambient'; }
// o iPhone só libera áudio depois de um toque do usuário
addEventListener('pointerdown', () => { setSession(); audio(); }, { passive: true });

function noise(a) {
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, a.sampleRate * 0.5, a.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const n = a.createBufferSource(); n.buffer = noiseBuf; return n;
}
function env(a, node, t, peak, attack, decay) {
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
  node.connect(g).connect(a.destination);
}
function swish(a, t, dur = 0.12, from = 900, to = 3200, vol = 0.25) {
  const n = noise(a), f = a.createBiquadFilter();
  f.type = 'bandpass'; f.Q.value = 1.2;
  f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + dur);
  n.connect(f); env(a, f, t, vol, 0.01, dur); n.start(t); n.stop(t + dur + 0.05);
}
function click(a, t, freq = 2600, vol = 0.2) {
  const n = noise(a), f = a.createBiquadFilter();
  f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 8;
  n.connect(f); env(a, f, t, vol, 0.002, 0.05); n.start(t); n.stop(t + 0.08);
}
function tone(a, t, freq, dur, vol = 0.1, type = 'sine') {
  const o = a.createOscillator();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  env(a, o, t, vol, 0.008, dur); o.start(t); o.stop(t + dur + 0.05);
}
const SFX = {
  deal: (a, t) => swish(a, t),
  flip: (a, t) => { swish(a, t, 0.07, 2000, 5000, 0.18); click(a, t + 0.08, 1800, 0.12); },
  chip: (a, t) => { click(a, t, 3200, 0.22); click(a, t + 0.045, 2600, 0.15); },
  tick: (a, t) => click(a, t, 2200, 0.08),
  stand: (a, t) => tone(a, t, 180, 0.09, 0.12, 'triangle'),
  win: (a, t) => [523.25, 659.25, 783.99].forEach((f, i) => tone(a, t + i * 0.09, f, 0.35, 0.08)),
  bj: (a, t) => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(a, t + i * 0.08, f, 0.45, 0.08, 'triangle')),
  lose: (a, t) => { tone(a, t, 330, 0.25, 0.08, 'triangle'); tone(a, t + 0.14, 247, 0.35, 0.08, 'triangle'); },
  push: (a, t) => tone(a, t, 440, 0.2, 0.06),
  ok: (a, t) => { tone(a, t, 880, 0.15, 0.07); tone(a, t + 0.07, 1320, 0.2, 0.05); },
  bad: (a, t) => tone(a, t, 196, 0.25, 0.08, 'triangle'),
};
function sfx(name, delay = 0) {
  const a = audio();
  if (a) SFX[name](a, a.currentTime + 0.01 + (REDUCED ? 0 : delay) / 1000);
}

// ---------- cartas ----------
function cardEl(c, cls = '', delay = 0) {
  const e = el('div', 'card ' + cls);
  e.setAttribute('role', 'img');
  if (delay) e.style.setProperty('--d', delay + 'ms');
  if (!c) { e.classList.add('back'); e.setAttribute('aria-label', 'Carta fechada'); return e; }
  if (c.s === '♥' || c.s === '♦') e.classList.add('red');
  e.setAttribute('aria-label', `${c.r} de ${SUIT_NAME[c.s]}`);
  for (const [tag, text] of [['b', c.r], ['span', c.s], ['i', c.s]]) { const m = el(tag); m.textContent = text; e.append(m); }
  return e;
}
const totText = cards => {
  if (!cards.length) return '';
  const { total, soft } = handTotal(cards);
  return soft && total < 21 ? `${total - 10}/${total}` : String(total);
};
const handEl = (cards, mk) => { const h = el('div', 'hand n' + cards.length); h.append(...cards.map(mk)); return h; };

// ---------- aprendizado ----------
const labelOf = (cat, t, d) =>
  `${cat === 'pair' ? 'Par de ' + (t === 11 ? 'A' : t) : (cat === 'soft' ? 'Soft ' : 'Hard ') + t} vs ${d === 11 ? 'A' : d}`;

function cellOf(cards, upR) {
  const { total, soft } = handTotal(cards), pv = pairValue(cards), d = value(upR);
  const cat = pv ? 'pair' : soft ? 'soft' : 'hard';
  return { cat, label: labelOf(cat, pv || total, d) };
}

function reason(best, cards, upR) {
  const d = value(upR), up = upName(upR), b = BUST[d], { total, soft } = handTotal(cards), pv = pairValue(cards);
  switch (best) {
    case 'R': return `Contra ${up} essa mão perde mais da metade das vezes. Desistir devolve metade da aposta.`;
    case 'P': return pv === 11 || pv === 8
      ? 'Ases e oitos sempre se dividem: duas mãos começando em A ou 8 valem mais que um 12 ou um 16.'
      : `Com ${up} a banca está fraca. Dividir põe mais fichas numa situação boa pra você.`;
    case 'D': return `Você está na frente contra ${up} (a banca estoura ~${b}%). Dobrar ganha mais quando a vantagem é sua.`;
    case 'S': return soft || total >= 17
      ? `${soft ? 'Soft ' : ''}${total} já é bom contra ${up}. Pedir arrisca piorar a mão.`
      : `Com ${up} a banca estoura ~${b}%. Deixe ela arriscar em vez de você.`;
    default: return soft ? 'Mão soft não estoura com uma carta. Vale tentar melhorar.'
      : total <= 11 ? 'Nenhuma carta te estoura. Pedir só melhora.'
      : `Com ${up} a banca costuma fechar 17+ (só estoura ~${b}%). Parar com ${total} perde mais que arriscar.`;
  }
}

const FULL = () => fullComposition(S.rules.decks);

// custo médio do erro, em apostas: ganho médio da jogada certa menos o da escolhida (Dividir não é calculado)
function costOf(cards, upR, chosen, best, comp) {
  if (chosen === best || chosen === 'P' || best === 'P') return null;
  const o = actionOdds(cards, upR, comp, S.rules);
  return Math.max(0, o[best].ev - o[chosen].ev);
}

function devReason(best, base, tc) {
  return `Desvio pela contagem: com true ${signed(tc)} o sapato está ${tc > 0 ? 'rico em cartas altas' : 'cheio de cartas baixas'}, e a melhor jogada vira ${NAMES[best]} em vez de ${NAMES[base]}.`;
}

// opts: { dev, base, tc, comp, bet }. bet só na mesa (custo em fichas); no drill o custo fica por 100.
function judge(cards, upR, chosen, best, opts = {}) {
  const c = cellOf(cards, upR), ok = chosen === best, st = S.stats;
  const cost = ok ? null : costOf(cards, upR, chosen, best, opts.comp || FULL());
  st.cat[c.cat][1]++;
  if (ok) st.cat[c.cat][0]++;
  else {
    const m = (st.miss[c.label] ||= { n: 0, best, c: 0 });
    m.n++; m.best = best;
    if (cost != null) m.c = ((m.c || 0) * (m.n - 1) + cost * 100) / m.n;
    if (cost != null && opts.bet) st.cost = (st.cost || 0) + cost * opts.bet;
  }
  if (S.ch && opts.bet) { S.ch.dec[1]++; if (ok) S.ch.dec[0]++; else if (cost != null) S.ch.cost += cost * opts.bet; }
  S.session++;
  save();
  const why = opts.dev ? devReason(best, opts.base, opts.tc) : reason(best, cards, upR);
  return { ok, label: c.label, best, why, cost, bet: opts.bet };
}

// melhor jogada agora: estratégia básica, trocada pelo desvio quando a contagem está ligada
const devOn = () => S.dev && S.hud;
function bestNow() {
  const base = game.advice();
  if (!devOn()) return { a: base };
  const l = game.legal(), tc = Math.trunc(game.trueCount);
  const d = deviation(game.hand.cards, game.dealer[0].r, tc, S.rules, { double: l.D, split: l.P, surrender: l.R });
  return d && d !== base ? { a: d, dev: true, base, tc } : { a: base };
}

// ---------- aviso ----------
function renderToast() {
  const t = $('toast'), fb = S.fb;
  t.hidden = !fb;
  t.classList.remove('open');
  if (!fb) return;
  t.innerHTML = fb.ok === undefined
    ? `<b class="${fb.good ? 'ok' : 'bad'}">${fb.title}</b><p>${fb.text}</p>`
    : `<b class="bad">Jogada errada</b><p><strong>${fb.label}: o certo é ${NAMES[fb.best]}.</strong>` +
      (fb.cost != null ? ` <span class="costline">Custo: ${signed(-Math.round(fb.cost * 100))} a cada 100${fb.bet ? ` (${signed(-Math.round(fb.cost * fb.bet * 10) / 10)} fichas nesta mão)` : ''}.</span>` : '') +
      ` ${fb.why}</p>`;
  const x = el('button', 'x', icon('close'));
  x.type = 'button'; x.setAttribute('aria-label', 'Fechar aviso');
  x.onclick = e => { e.stopPropagation(); S.fb = null; renderToast(); };
  t.onclick = () => t.classList.toggle('open');
  t.append(x);
}

// ---------- lente de probabilidade ----------
const P = x => Math.round(x * 100) + '%';
const per100 = x => `${signed(Math.round(x * 100))} a cada 100`;
const lensOn = () => S.hud && S.view === 'table' && game.phase === 'play';

function lensSub(a, o) {
  if (!o) return '';
  if (a === 'H') return `estoura ${P(o.H.bust)}`;
  if (a === 'S') return `ganha ${P(o.S.win)}`;
  if (a === 'D') return `ganha ${P(o.D.win)}`;
  if (a === 'R') return 'perde ½';
  return '';
}

function openLens() {
  const h = game.hand, upR = game.dealer[0].r, legal = game.legal();
  const o = actionOdds(h.cards, upR, game.unseen(), S.rules);
  const acts = ['H', 'S', 'D', 'R'].filter(a => legal[a]);
  const top = acts.reduce((m, a) => (o[a].ev > o[m].ev ? a : m), acts[0]);
  const bs = game.advice();
  const row = a => {
    const x = o[a];
    const bar = a === 'R' ? '<i class="half"></i>'
      : `<i class="w" style="width:${x.win * 100}%"></i><i class="p" style="width:${x.push * 100}%"></i><i class="l" style="width:${x.lose * 100}%"></i>`;
    const nums = a === 'R' ? 'Devolve metade da aposta, sempre.'
      : `ganha ${P(x.win)} · empata ${P(x.push)} · perde ${P(x.lose)}${a === 'H' && x.bust > 0 ? ` · estoura na hora ${P(x.bust)}` : ''}`;
    return `<article class="lrow${a === top ? ' best' : ''}"><header><b>${NAMES[a]}</b><span>${per100(x.ev)}</span></header>
      <div class="stack">${bar}</div><p>${nums}</p></article>`;
  };
  const dd = o.dealer, dealerRow = ['17', '18', '19', '20', '21', 'bust']
    .map(k => `<div><span>${k === 'bust' ? 'estoura' : k}</span><b>${P(dd[k] || 0)}</b></div>`).join('');
  const differ = bs !== top && acts.includes(bs);
  $('lensBody').innerHTML =
    `<p class="foot" style="margin:0 0 12px">${cellOf(h.cards, upR).label} · ${fmt(Math.round(game.decksLeft * 10) / 10)} baralhos no sapato. Ganho médio de cada jogada a cada 100 fichas apostadas.</p>` +
    acts.map(row).join('') +
    (legal.P ? '<p class="foot">Dividir: chance não calculada.</p>' : '') +
    (S.rules.charlie ? '<p class="foot">Charlie de 5 cartas não entra no cálculo nem na tabela.</p>' : '') +
    `<h3>Onde a banca termina</h3><div class="dd">${dealerRow}</div>` +
    (differ ? `<p class="note">A tabela manda <b>${NAMES[bs]}</b>, a lente prefere <b>${NAMES[top]}</b>. A tabela usa um sapato médio; a lente usa as cartas que faltam. Quando discordam, é a contagem falando.</p>` : '');
  $('lensDlg').showModal();
}

function actionBtn(a, tip, onclick, sub, onHold) {
  const b = el('button', 'act' + (tip ? ' tip' : ''),
    `<span class="disc">${a === 'D' ? '2×' : icon(ICON[a])}</span>${NAMES[a]}${sub ? `<small>${sub}</small>` : ''}`);
  b.type = 'button';
  let timer, held = false;
  if (onHold) {
    b.onpointerdown = () => { held = false; timer = setTimeout(() => { held = true; onHold(); }, 450); };
    b.onpointerup = b.onpointerleave = b.onpointercancel = () => clearTimeout(timer);
    b.oncontextmenu = e => e.preventDefault();
  }
  b.onclick = () => { if (held) { held = false; return; } onclick(); };
  return b;
}

// ---------- seletor de ficha ----------
let picker = null;
function buildPicker() {
  const wrap = el('div', 'picker');
  wrap.innerHTML = `<svg class="i pointer" aria-hidden="true"><use href="#i-pointer"/></svg>`;
  const car = el('div', 'carousel');
  car.setAttribute('role', 'listbox');
  car.setAttribute('aria-label', 'Valor da ficha');
  for (const v of CHIPS) {
    const slot = el('div', 'slot');
    const b = el('button', 'chip', `${fmt(v)}<svg class="ring" viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="16" pathLength="100"/></svg>`);
    b.type = 'button'; b.dataset.v = v;
    b.setAttribute('role', 'option');
    b.setAttribute('aria-label', `Ficha de ${v}`);
    slot.append(b);
    car.append(slot);
  }
  const tip = el('p', 'holdtip', 'Segure para distribuir');
  const rec = el('p', 'rectip');
  wrap.prepend(rec);
  wrap.append(car, tip);
  picker = { wrap, car, tip, rec };

  let raf = 0, settle = 0;
  const scale = () => {
    raf = 0;
    const mid = car.scrollLeft + car.clientWidth / 2;
    for (const slot of car.children) {
      const d = Math.abs(slot.offsetLeft + slot.offsetWidth / 2 - mid);
      slot.firstChild.style.setProperty('--s', Math.max(0.42, 1 - d / 230).toFixed(3));
    }
  };
  picker.scale = scale;
  car.addEventListener('scroll', () => {
    raf ||= requestAnimationFrame(scale);
    clearTimeout(settle);
    settle = setTimeout(() => {
      const mid = car.scrollLeft + car.clientWidth / 2;
      let best = null, bd = Infinity;
      for (const slot of car.children) {
        const b = slot.firstChild, d = Math.abs(slot.offsetLeft + slot.offsetWidth / 2 - mid);
        if (d < bd && !b.disabled) { bd = d; best = b; }
      }
      if (best && +best.dataset.v !== S.bet) { S.bet = +best.dataset.v; save(); markPicker(); }
      if (best && bd > 4) best.parentElement.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    }, 110);
  }, { passive: true });

  // tocar numa ficha lateral centraliza; segurar a do centro distribui
  let hold = 0, startX = 0;
  const cancel = () => { clearTimeout(hold); car.querySelector('.holding')?.classList.remove('holding'); };
  car.addEventListener('pointerdown', e => {
    const b = e.target.closest('.chip');
    if (!b || b.disabled) return;
    startX = e.clientX;
    if (+b.dataset.v !== S.bet) return;
    b.classList.add('holding');
    hold = setTimeout(() => { cancel(); startAuto(); }, REDUCED ? 300 : 650);
  });
  car.addEventListener('pointermove', e => { if (Math.abs(e.clientX - startX) > 8) cancel(); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) car.addEventListener(ev, cancel);
  car.addEventListener('click', e => {
    const b = e.target.closest('.chip');
    if (!b || b.disabled) return;
    if (+b.dataset.v !== S.bet) {
      S.bet = +b.dataset.v; save(); markPicker(); sfx('tick');
      b.parentElement.scrollIntoView({ inline: 'center', block: 'nearest', behavior: REDUCED ? 'auto' : 'smooth' });
    } else if (e.detail === 0) startAuto(); // teclado: Enter/Espaço distribui
    else { tip.classList.add('nudge'); setTimeout(() => tip.classList.remove('nudge'), 700); }
  });
  car.addEventListener('keydown', e => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const ok = CHIPS.filter(v => v <= game.bank), i = ok.indexOf(S.bet) + (e.key === 'ArrowRight' ? 1 : -1);
    if (i >= 0 && i < ok.length) { S.bet = ok[i]; save(); markPicker(true); }
  });
}

function markPicker(scroll = false) {
  if (S.bet > game.bank) S.bet = [...CHIPS].reverse().find(v => v <= game.bank) ?? CHIPS[0];
  for (const slot of picker.car.children) {
    const b = slot.firstChild, v = +b.dataset.v;
    b.disabled = v > game.bank;
    b.setAttribute('aria-selected', String(v === S.bet));
    b.tabIndex = v === S.bet ? 0 : -1;
    if (v === S.bet && scroll) slot.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'auto' });
  }
  // ficha sugerida pela true count (só com a contagem visível)
  const show = S.hud && !S.quiz, tc = Math.trunc(game.trueCount), sug = show ? suggestedBet(tc) : 0;
  for (const slot of picker.car.children) slot.firstChild.classList.toggle('rec', +slot.firstChild.dataset.v === sug);
  picker.rec.textContent = show ? `True ${signed(tc)} · sugestão ${sug}` : '';
  picker.scale();
}

// ---------- mesa ----------
let seen = { round: -1, d: 0, h: [], hole: true };

// segurar a ficha liga a distribuição automática: a cada mão encerrada, a próxima sai sozinha até pausar
function startAuto() { S.auto = true; S.paused = false; deal(); }

function deal() {
  if (S.ch && game.shoe.length < game.cut) return endChallenge();
  if (game.bank < S.bet) {
    S.auto = false; S.view = 'bet';
    S.fb = game.bank < CHIPS[0] ? { title: 'Sem fichas', text: 'Abra o menu, Ajustes, e toque em Repor fichas.' } : { title: 'Fichas insuficientes', text: 'Escolha uma ficha menor.' };
    return render();
  }
  S.fb = null; S.why = false;
  game.deal(S.bet);
  S.view = 'table';
  sfx('chip'); [0, 130, 260, 390].forEach(d => sfx('deal', d + 60));
  save();
  render();
  if (game.phase === 'done') finish();
}

function play(a) {
  const h = game.hand, cards = [...h.cards], upR = game.dealer[0].r, B = bestNow(), best = B.a;
  const v = judge(cards, upR, a, best, { dev: B.dev, base: B.base, tc: B.tc, comp: B.dev ? game.unseen() : FULL(), bet: h.bet });
  S.fb = S.learn !== 'off' && !v.ok ? v : null;
  S.why = false;
  game.act(a);
  if (a === 'S') sfx('stand');
  else if (a === 'R') sfx('tick');
  else { if (a === 'D') sfx('chip'); sfx('deal', a === 'D' ? 80 : 0); if (a === 'P') { sfx('chip'); sfx('deal', 160); } }
  save();
  render();
  if (game.phase === 'done') finish();
}

const pendingPay = () => game.results ? game.results.reduce((s, r, i) => s + r.net + game.hands[i].bet, 0) : 0;
const roundNet = () => game.results.reduce((s, r) => s + r.net, 0);

async function finish() {
  const id = ++runId;
  S.fin = { shown: 2, flipped: false, result: false, sweep: false };
  render();
  await wait(650);
  if (id !== runId) return;
  S.fin.flipped = true; sfx('flip'); render();
  while (S.fin.shown < game.dealer.length) {
    await wait(520);
    if (id !== runId) return;
    S.fin.shown++; sfx('deal'); render();
  }
  await wait(380);
  if (id !== runId) return;
  const net = roundNet();
  S.wins = net > 0 ? S.wins + 1 : net < 0 ? 0 : S.wins;
  S.winSum = net > 0 ? S.winSum + net : net < 0 ? 0 : S.winSum;
  S.fin.result = true;
  render();
  const bj = game.hands.length === 1 && ['blackjack', 'charlie'].includes(game.results[0].out);
  if (net > 0) { burst(); sfx(bj ? 'bj' : 'win'); } else sfx(net < 0 ? 'lose' : 'push');
  if (S.quiz && Math.random() < 0.3) {
    await wait(500);
    $('quizForm').reset(); $('quizDlg').showModal();
    await new Promise(r => $('quizDlg').addEventListener('close', r, { once: true }));
  }
  await wait(1800);
  if (id !== runId) return;
  S.fin.sweep = true; render();
  await wait(430);
  if (id !== runId) return;
  S.fin = null;
  if (net > 0) {
    S.view = 'streak'; render();
    await wait(1500);
    if (id !== runId) return;
  }
  while (S.auto && !S.paused && document.querySelector('dialog[open]')) await wait(300);
  if (id !== runId) return;
  if (S.auto && !S.paused) return deal();
  if (S.paused && S.fb?.title === 'Pausado') S.fb = null;
  S.auto = false; S.paused = false;
  S.view = 'bet'; render();
}

function burst() {
  if (REDUCED) return;
  const c = $('center');
  for (let i = 0; i < 26; i++) {
    const s = el('i', 'spark'), a = Math.random() * Math.PI * 2, d = 60 + Math.random() * 90;
    s.style.cssText = `--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d * 0.7}px;--r:${Math.random() * 360}deg;` +
      `background:${i % 3 ? 'var(--accent)' : 'var(--text)'};animation-delay:${Math.random() * 80}ms`;
    c.append(s);
    setTimeout(() => s.remove(), 1100);
  }
}

function renderTable() {
  if (seen.round !== game.round) seen = { round: game.round, d: 0, h: [], hole: true };
  const fin = S.fin, done = game.phase === 'done';
  const shown = done && fin ? Math.min(fin.shown, game.dealer.length) : game.dealer.length;
  const hidden = game.holeHidden || (done && fin && !fin.flipped);
  const first = seen.d === 0;
  const sweep = fin?.sweep ? ' sweep' : '';

  const dealerCards = game.dealer.slice(0, shown);
  const dEl = handEl(dealerCards, (c, i) => {
    const hide = i === 1 && hidden;
    const cls = i >= seen.d ? 'deal' : i === 1 && seen.hole && !hide ? 'flip' : '';
    return cardEl(hide ? null : c, cls, first ? (i * 2 + 1) * 130 : 0);
  });
  dEl.id = 'dealer';
  dEl.className += sweep;
  $('dealer').replaceWith(dEl);
  $('dealerTotal').textContent = totText(hidden ? [game.dealer[0]] : dealerCards);

  const handsEl = $('hands');
  handsEl.className = 'seats' + (game.hands.length > 1 ? ' multi' : '') + sweep;
  handsEl.replaceChildren(...game.hands.map((h, i) => {
    const seat = el('div', 'seat' + (i === game.active && game.hands.length > 1 ? ' active' : ''));
    const r = fin?.result && game.hands.length > 1 ? game.results[i] : null;
    seat.append(handEl(h.cards, (c, j) => cardEl(c, j >= (seen.h[i] ?? 0) ? 'deal' : '', first ? j * 260 : 0)),
      el('span', 'tot' + (r ? (r.net > 0 ? ' win' : r.net < 0 ? ' lose' : '') : ''), totText(h.cards) + (r ? ` · ${signed(r.net) || '0'}` : '')));
    return seat;
  }));
  seen.d = shown;
  seen.h = game.hands.map(h => h.cards.length);
  seen.hole = hidden;

  // centro: fichas apostadas, dica e chances, ou resultado
  const center = $('center');
  center.className = 'center' + sweep;
  const chips = el('div', 'chips');
  for (const h of game.hands) for (let k = 0; k < (h.doubled ? 2 : 1); k++) chips.append(chipEl(h.doubled ? h.bet / 2 : h.bet, 'mini'));
  if (done && fin?.result) {
    const net = roundNet();
    const kind = game.hands.length === 1 ? game.results[0].out : net > 0 ? 'ganhou' : net < 0 ? 'perdeu' : 'empate';
    const cls = kind === 'blackjack' || kind === 'charlie' ? 'bj' : net > 0 ? 'win' : net < 0 ? 'lose' : '';
    const delta = el('div', 'delta', `${chipEl(S.bet, 'mini').outerHTML}${net ? signed(net) : '0'}`);
    center.replaceChildren(el('div', 'rtitle pop ' + cls, TITLE[kind]), delta);
  } else if (game.phase === 'play') {
    const pills = el('div', 'pills'), parts = [chips, pills];
    if (S.learn === 'dica') {
      const B = bestNow(), best = B.a;
      const hint = el('button', 'hint', `Dica: ${NAMES[best]}${B.dev ? ' · desvio' : ''}${S.why ? '' : ' · por quê?'}`);
      hint.type = 'button';
      hint.setAttribute('aria-expanded', String(S.why));
      hint.onclick = () => { S.why = !S.why; render(); };
      pills.append(hint);
      if (S.why) parts.push(el('p', 'why', B.dev ? devReason(best, B.base, B.tc) : reason(best, game.hand.cards, game.dealer[0].r)));
    }
    if (lensOn()) {
      const lens = el('button', 'hint pill2', 'Chances');
      lens.type = 'button';
      lens.onclick = openLens;
      pills.append(lens);
    }
    center.replaceChildren(...parts);
  } else center.replaceChildren(chips);

  // botões no bolso (ficam visíveis e apagados enquanto a banca joga)
  const ctr = $('controls');
  if (game.phase === 'play') {
    const legal = game.legal(), tip = S.learn === 'dica' ? bestNow().a : null;
    const odds = lensOn() ? actionOdds(game.hand.cards, game.dealer[0].r, game.unseen(), S.rules) : null;
    ctr.replaceChildren(...ORDER.filter(a => legal[a]).map(a => actionBtn(a, a === tip, () => play(a), lensSub(a, odds), odds ? openLens : null)));
  } else if (!fin?.sweep) {
    for (const b of ctr.querySelectorAll('button')) b.disabled = true;
  } else ctr.replaceChildren();
}

// ---------- drill ----------
const CELLS = [];
for (let d = 2; d <= 11; d++) {
  for (let t = 5; t <= 17; t++) CELLS.push({ cat: 'hard', t, d });
  for (let t = 13; t <= 20; t++) CELLS.push({ cat: 'soft', t, d });
  for (let t = 2; t <= 11; t++) CELLS.push({ cat: 'pair', t, d });
}
const rnd = n => Math.floor(Math.random() * n);
const rankOf = v => (v === 11 ? 'A' : v === 10 ? ['10', 'J', 'Q', 'K'][rnd(4)] : String(v));
const card = r => ({ r, s: SUITS[rnd(4)] });

function handFor({ cat, t }) {
  if (cat === 'pair') return [rankOf(t), rankOf(t)];
  if (cat === 'soft') return ['A', rankOf(t - 11)];
  const opts = [];
  for (let a = 2; a <= 9; a++) { const b = t - a; if (b > a && b <= 10) opts.push([a, b]); }
  const [a, b] = opts[rnd(opts.length)];
  return [rankOf(a), rankOf(b)];
}

function nextDrill() {
  const pool = CELLS.filter(c => S.filter === 'all' || c.cat === S.filter);
  // mãos erradas voltam mais vezes
  const w = pool.map(c => 1 + 4 * (S.stats.miss[labelOf(c.cat, c.t, c.d)]?.n || 0));
  let x = Math.random() * w.reduce((s, v) => s + v, 0), i = 0;
  while ((x -= w[i]) > 0) i++;
  const c = pool[i];
  S.fb = null;
  S.drill = { cards: handFor(c).map(card), up: card(rankOf(c.d)), label: labelOf(c.cat, c.t, c.d), answer: null, n: (S.drill?.n ?? 0) + 1 };
}

const drillCan = cards => ({ double: true, split: pairValue(cards) > 0, surrender: S.rules.surrender });

function answerDrill(a) {
  const d = S.drill, best = basicStrategy(d.cards, d.up.r, S.rules, drillCan(d.cards));
  d.answer = judge(d.cards, d.up.r, a, best, { comp: FULL() });
  S.streakDrill = d.answer.ok ? S.streakDrill + 1 : 0;
  S.fb = d.answer.ok ? null : d.answer;
  sfx(d.answer.ok ? 'ok' : 'bad');
  render();
  if (d.answer.ok) { const n = d.n; setTimeout(() => { if (S.view === 'drill' && S.drill.n === n) { nextDrill(); render(); } }, 650); }
}

function renderDrill() {
  const d = S.drill, fresh = d.answer ? '' : 'deal';
  const dEl = handEl([d.up], c => cardEl(c, fresh)); dEl.id = 'dealer';
  $('dealer').replaceWith(dEl);
  $('dealerTotal').textContent = totText([d.up]);
  const seat = el('div', 'seat');
  seat.append(handEl(d.cards, (c, j) => cardEl(c, fresh, j * 120)), el('span', 'tot', totText(d.cards)));
  $('hands').className = 'seats';
  $('hands').replaceChildren(seat);

  const miss = S.stats.miss[d.label]?.n;
  $('center').className = 'center';
  if (d.answer?.ok) $('center').replaceChildren(el('div', 'rtitle win pop', 'Certo'), el('p', 'sub', NAMES[d.answer.best]));
  else $('center').replaceChildren(el('div', 'prompt', d.label), el('p', 'sub', miss ? `Você já errou essa ${miss}×` : 'Qual a melhor jogada?'));

  const seg = el('div', 'seg');
  for (const [k, t] of [['all', 'Tudo'], ['hard', 'Hard'], ['soft', 'Soft'], ['pair', 'Pares']]) {
    const b = el('button', '', t);
    b.type = 'button';
    b.setAttribute('aria-pressed', String(S.filter === k));
    b.onclick = () => { S.filter = k; nextDrill(); render(); };
    seg.append(b);
  }
  $('drillBar').replaceChildren(seg, el('div', 'dstats',
    `<span>Sequência<b>${S.streakDrill}</b></span><span>Acerto<b>${pct(sumCat())}</b></span><span>Sessão<b>${S.session}</b></span>`));

  const can = drillCan(d.cards), ctr = $('controls');
  if (d.answer && !d.answer.ok) {
    const b = el('button', 'cta', `Próxima ${icon('next')}`);
    b.type = 'button';
    b.onclick = () => { nextDrill(); render(); };
    ctr.replaceChildren(b);
  } else {
    const en = { H: true, S: true, D: can.double, P: can.split, R: can.surrender };
    ctr.replaceChildren(...ORDER.filter(a => en[a]).map(a => {
      const b = actionBtn(a, false, () => answerDrill(a));
      b.disabled = !!d.answer;
      return b;
    }));
  }
}

// ---------- contagem ----------
function renderHud() {
  const h = $('hud');
  h.hidden = !(S.hud && S.view !== 'drill');
  if (h.hidden) return;
  const hide = S.quiz;
  h.innerHTML =
    `<div>Running <strong>${hide ? '?' : signed(game.running)}</strong></div>` +
    `<div>True <strong>${hide ? '?' : signed(Math.round(game.trueCount * 10) / 10)}</strong></div>` +
    `<div>Baralhos <strong>${fmt(Math.round(game.decksLeft * 10) / 10)}</strong></div>` +
    `<div>Acerto <strong>${pct(sumCat())}</strong></div>`;
}

function render() {
  const v = S.view;
  const showBank = game.bank - (S.fin && !S.fin.result ? pendingPay() : 0);
  $('bank').textContent = fmt(showBank);
  $('streak').textContent = S.wins;
  $('streakBtn').classList.toggle('hot', S.wins > 0);
  $('pauseBtn').hidden = !S.auto || v === 'bet';
  $('pauseBtn').setAttribute('aria-pressed', String(S.paused));
  $('pauseBtn').classList.toggle('paused', S.paused);
  $('pauseBtn').innerHTML = icon(S.paused ? 'play' : 'pause');
  $('pauseBtn').setAttribute('aria-label', S.paused ? 'Retomar distribuição automática' : 'Pausar distribuição automática');
  const on = S.learn === 'dica';
  $('hintBtn').setAttribute('aria-pressed', String(on));
  $('hintBtn').innerHTML = icon(on ? 'bulbon' : 'bulb');
  $('hintBtn').setAttribute('aria-label', on ? 'Dicas ligadas' : 'Dicas desligadas');
  $('menuDot').hidden = !S.hud;
  $('drillBar').hidden = v !== 'drill';
  $('betView').hidden = v !== 'bet';
  $('streakView').hidden = v !== 'streak';
  $('tableView').hidden = v !== 'table' && v !== 'drill';
  renderHud();
  $('chBar').hidden = !S.ch;
  if (S.ch) {
    const p = Math.min(100, Math.round(100 * (S.ch.total - game.shoe.length) / (S.ch.total - game.cut)));
    $('chText').textContent = `Desafio do sapato · ${p}%`;
    $('chFill').style.width = p + '%';
  }

  if (v === 'bet') {
    $('hands').className = 'seats'; $('hands').replaceChildren();
    if (!picker) buildPicker();
    if (!$('controls').contains(picker.wrap)) { $('controls').replaceChildren(picker.wrap); requestAnimationFrame(() => markPicker(true)); }
    else markPicker();
  } else if (v === 'streak') {
    $('streakTitle').textContent = `${S.wins} ${S.wins === 1 ? 'vitória' : 'vitórias'} em série`;
    $('streakSub').textContent = signed(S.winSum);
    $('sbarFill').style.width = '0';
    requestAnimationFrame(() => requestAnimationFrame(() => { $('sbarFill').style.width = Math.min(100, (S.wins / 5) * 100) + '%'; }));
    $('hands').replaceChildren(); $('controls').replaceChildren();
  } else if (v === 'drill') renderDrill();
  else renderTable();
  renderToast();
}

// ---------- tabela ----------
let tab = 'hard';
function context() {
  if (S.view === 'drill' && S.drill) return { cards: S.drill.cards, up: S.drill.up.r };
  if (game.phase === 'play') return { cards: game.hand.cards, up: game.dealer[0].r };
  return null;
}

function renderStrategy() {
  const ctx = context(), cur = ctx && cellOf(ctx.cards, ctx.up).label;
  const can = { double: true, split: true, surrender: S.rules.surrender };
  const rows = tab === 'hard' ? [8, 9, 10, 11, 12, 13, 14, 15, 16, 17].map(t => [t, String(t), handFor({ cat: 'hard', t }).map(r => ({ r }))])
    : tab === 'soft' ? [13, 14, 15, 16, 17, 18, 19, 20].map(t => [t, `A,${t - 11}`, [{ r: 'A' }, { r: String(t - 11) }]])
    : [2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(t => { const n = t === 11 ? 'A' : String(t); return [t, `${n},${n}`, [{ r: n }, { r: n }]]; });
  const ups = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  let html = '<tr><th></th>' + ups.map(u => `<th>${u === 11 ? 'A' : u}</th>`).join('') + '</tr>';
  for (const [t, name, cards] of rows) {
    html += `<tr><th>${name}</th>` + ups.map(u => {
      const a = basicStrategy(cards, u === 11 ? 'A' : String(u), S.rules, can);
      const isCur = cur === labelOf(tab, t, u);
      return `<td class="${a}${isCur ? ' cur' : ''}"${isCur ? ' aria-current="true"' : ''}>${a}</td>`;
    }).join('') + '</tr>';
  }
  $('strat').innerHTML = html;
  for (const b of $('tableTabs').children) b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
  const r = S.rules;
  $('tableFoot').textContent = `${r.decks} baralho${r.decks > 1 ? 's' : ''}, banca ${r.h17 ? 'pede' : 'para'} no soft 17, ` +
    `${r.das ? 'dobra' : 'não dobra'} depois de dividir, ${r.surrender ? 'com' : 'sem'} desistência. ` +
    (tab === 'hard' ? 'Até 7: sempre pedir. 18 ou mais: sempre parar.' : '') +
    (tab === 'soft' ? 'D com 3+ cartas: pedir (soft 18 e 19: parar).' : '') +
    (r.charlie ? ' A tabela não considera o Charlie de 5 cartas.' : '') + (cur ? ' Contorno laranja: sua mão agora.' : '');
}

$('tableTabs').onclick = e => { const t = e.target.closest('button')?.dataset.tab; if (t) { tab = t; renderStrategy(); } };

// ---------- números ----------
function renderStats() {
  const st = S.stats, tot = sumCat();
  const row = (name, v) => {
    const p = v[1] ? Math.round((100 * v[0]) / v[1]) : 0;
    return `<div class="rowstat">${name}<span>${pct(v)} de ${v[1]}</span><div class="t"><i style="width:${p}%"></i></div></div>`;
  };
  const worst = Object.entries(st.miss).sort((a, b) => b[1].n - a[1].n).slice(0, 5);
  $('statsBody').innerHTML =
    `<div class="big">${pct(tot)}</div><p class="foot">de acerto em ${tot[1]} decisões · ${fmt(Math.round(st.cost || 0))} fichas perdidas em erros na mesa</p>` +
    `<div class="rows">${row('Hard', st.cat.hard)}${row('Soft', st.cat.soft)}${row('Pares', st.cat.pair)}${row('Contagem', st.quiz)}</div>` +
    `<h3>Mais erradas</h3>` +
    (worst.length ? `<div class="miss">${worst.map(([l, m]) => `<article><b>${l}</b><span>certo: <em>${NAMES[m.best]}</em> · ${m.n}×${m.c ? ` · custa ${Math.round(m.c)}/100` : ''}</span></article>`).join('')}</div>`
      : '<p class="foot">Nenhum erro ainda. Jogue algumas mãos ou abra o drill.</p>');
}

// ---------- ajustes ----------
const form = $('setForm');
function fillSettings() {
  form.decks.value = String(S.rules.decks);
  for (const k of ['h17', 'das', 'surrender', 'charlie']) form[k].checked = !!S.rules[k];
  form.learn.value = S.learn; form.quiz.checked = S.quiz; form.sound.checked = S.sound; form.dev.checked = S.dev;
  const busy = game.phase === 'play' || !!S.fin;
  $('rulesSet').disabled = busy;
  $('resetBank').disabled = busy;
  $('rulesNote').textContent = busy ? 'Termine a mão pra mudar as regras.' : 'Mudar regras embaralha o sapato de novo.';
}
form.onchange = e => {
  if (['decks', 'h17', 'das', 'surrender', 'charlie'].includes(e.target.name)) {
    S.rules = { decks: +form.decks.value, h17: form.h17.checked, das: form.das.checked, surrender: form.surrender.checked, charlie: form.charlie.checked };
    game.setRules(S.rules);
  }
  if (form.learn.value !== 'dica') S.lastLearn = form.learn.value;
  S.learn = form.learn.value; S.quiz = form.quiz.checked; S.sound = form.sound.checked; S.dev = form.dev.checked;
  setSession();
  save(); render();
};
$('resetBank').onclick = () => { game.bank = 1000; S.fb = null; save(); render(); };
$('resetStats').onclick = () => { if (confirm('Zerar todos os números de acerto?')) { S.stats = freshStats(); save(); render(); renderStats(); } };

// ---------- quiz de contagem ----------
$('quizForm').onsubmit = () => {
  const guess = Math.round(+$('quizForm').rc.value), real = game.running, ok = guess === real;
  S.stats.quiz[1]++; if (ok) S.stats.quiz[0]++;
  if (S.ch) { S.ch.quiz[1]++; if (ok) S.ch.quiz[0]++; }
  S.fb = ok ? { good: true, title: 'Contagem certa', text: `Running count ${signed(real)}.` }
    : { title: 'Contagem errada', text: `Você disse ${signed(guess)}, era ${signed(real)}. Cartas 2 a 6 valem +1, 7 a 9 valem 0, 10 a A valem −1.` };
  save(); render();
};

// ---------- topo e menu ----------
const openSheet = (id, fill) => { $('menuDlg').close(); fill?.(); $(id).showModal(); };
$('menuBtn').onclick = () => {
  $('mHud').setAttribute('aria-pressed', String(S.hud));
  $('mSound').setAttribute('aria-pressed', String(S.sound));
  $('mDrillLbl').textContent = S.view === 'drill' ? 'Voltar pra mesa' : 'Drill de decisões';
  $('mChLbl').textContent = S.ch ? 'Encerrar desafio' : 'Desafio do sapato';
  $('menuDlg').showModal();
};
$('mSound').onclick = () => { S.sound = !S.sound; $('mSound').setAttribute('aria-pressed', String(S.sound)); setSession(); save(); sfx('tick'); };
$('mHud').onclick = () => { S.hud = !S.hud; $('mHud').setAttribute('aria-pressed', String(S.hud)); save(); render(); };
$('mTable').onclick = () => openSheet('tableDlg', () => { const ctx = context(); if (ctx) tab = cellOf(ctx.cards, ctx.up).cat; renderStrategy(); });
$('mStats').onclick = () => openSheet('statsDlg', renderStats);
$('mInfo').onclick = () => openSheet('glossDlg');
$('infoBtn').onclick = () => $('glossDlg').showModal();
$('mCh').onclick = () => { $('menuDlg').close(); S.ch ? endChallenge() : startChallenge(); };
$('chAgain').onclick = () => { $('chDlg').close(); startChallenge(); };

// ---------- desafio do sapato ----------
function startChallenge() {
  if (game.phase === 'play' || S.fin) { S.fb = { title: 'Termine a mão primeiro', text: 'O desafio começa com um sapato novo, entre uma mão e outra.' }; return render(); }
  S.auto = false;
  if (S.view === 'drill') S.view = 'bet';
  game.reshuffle();
  S.ch = { dec: [0, 0], cost: 0, quiz: [0, 0], start: game.bank, total: game.shoe.length };
  S.fb = { good: true, title: 'Desafio começou', text: 'Jogue até o fim do sapato. A nota sai quando ele acabar.' };
  render();
}

function endChallenge() {
  const c = S.ch;
  S.ch = null; S.auto = false; S.paused = false; S.view = 'bet';
  if (!c) return render();
  const acc = c.dec[1] ? c.dec[0] / c.dec[1] : 0;
  const grade = !c.dec[1] ? '-' : acc >= 0.95 ? 'A' : acc >= 0.9 ? 'B' : acc >= 0.8 ? 'C' : acc >= 0.7 ? 'D' : 'E';
  const net = game.bank - c.start;
  $('chBody').innerHTML = `<div class="grade">${grade}</div>` +
    `<div class="rows">` +
    `<div class="rowstat">Decisões certas<span>${pct(c.dec)} de ${c.dec[1]}</span></div>` +
    `<div class="rowstat">Fichas perdidas em erros<span>${fmt(Math.round(c.cost * 10) / 10)}</span></div>` +
    `<div class="rowstat">Saldo do sapato<span>${signed(net)}</span></div>` +
    (c.quiz[1] ? `<div class="rowstat">Contagem<span>${pct(c.quiz)} de ${c.quiz[1]}</span></div>` : '') +
    `</div><p class="foot">A: 95% ou mais de acerto · B: 90% · C: 80% · D: 70%.</p>`;
  render();
  $('chDlg').showModal();
}
$('mSet').onclick = () => openSheet('setDlg', fillSettings);
$('mDrill').onclick = () => {
  $('menuDlg').close();
  S.auto = false;
  if (S.view === 'drill') S.view = game.phase === 'play' ? 'table' : 'bet';
  else if (game.phase !== 'play' && !S.fin) { S.view = 'drill'; nextDrill(); }
  else S.fb = { title: 'Termine a mão primeiro', text: 'O drill abre entre uma mão e outra.' };
  seen.round = -1;
  render();
};
$('tableBtn').onclick = () => { const ctx = context(); if (ctx) tab = cellOf(ctx.cards, ctx.up).cat; renderStrategy(); $('tableDlg').showModal(); };
$('streakBtn').onclick = () => { renderStats(); $('statsDlg').showModal(); };
// pausa = para a distribuição automática no fim da mão atual
$('pauseBtn').onclick = () => {
  S.paused = !S.paused;
  S.fb = S.paused ? { title: 'Pausado', text: 'A mesa para no fim desta mão. Toque de novo pra seguir distribuindo.' } : null;
  render();
};
// dicas on/off: desligar volta pro modo anterior (correção depois, ou desligado)
$('hintBtn').onclick = () => {
  if (S.learn === 'dica') S.learn = S.lastLearn;
  else { S.lastLearn = S.learn; S.learn = 'dica'; }
  S.why = false;
  save(); render();
};
// tocar na mesa no fim da mão adianta a sequência
$('stage').addEventListener('click', e => { if (S.fin?.result && !e.target.closest('button')) skipWait?.(); });
document.querySelectorAll('[data-close]').forEach(b => (b.onclick = () => b.closest('dialog').close()));
document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d) d.close(); }));

// ---------- abertura ----------
render();
setTimeout(() => { $('intro').classList.add('out'); setTimeout(() => $('intro').remove(), 500); }, REDUCED ? 200 : 900);
