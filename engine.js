// Motor de regras e estratégia básica. Sem DOM: roda no navegador e no node (engine.test.mjs).

export const SUITS = ['♠', '♥', '♦', '♣'];
export const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
export const DEFAULT_RULES = { decks: 6, h17: true, das: true, surrender: true, charlie: false };

export const value = r => (r === 'A' ? 11 : 'JQK'.includes(r) || r === '10' ? 10 : +r);

export function handTotal(cards) {
  let total = 0, aces = 0;
  for (const c of cards) { total += value(c.r); if (c.r === 'A') aces++; }
  while (total > 21 && aces) { total -= 10; aces--; }
  return { total, soft: aces > 0 };
}

export const hiLo = r => { const v = value(r); return v <= 6 ? 1 : v >= 10 ? -1 : 0; };

export const pairValue = cards =>
  cards.length === 2 && value(cards[0].r) === value(cards[1].r) ? value(cards[0].r) : 0;

const isNatural = (cards, split = false) => !split && cards.length === 2 && handTotal(cards).total === 21;

export const cryptoRand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

export function makeShoe(decks, rand = cryptoRand) {
  const shoe = [];
  for (let d = 0; d < decks; d++) for (const s of SUITS) for (const r of RANKS) shoe.push({ r, s });
  for (let i = shoe.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [shoe[i], shoe[j]] = [shoe[j], shoe[i]];
  }
  return shoe;
}

// Estratégia básica de vários baralhos (4–8), H17/S17, DAS opcional, surrender tardio.
// shortcut: 1–2 baralhos usam a mesma tabela (diferenças pequenas); separar se o treino focar em jogo de 1 baralho.
// can = jogadas permitidas agora: { double, split, surrender }. Retorna 'H' | 'S' | 'D' | 'P' | 'R'.
export function basicStrategy(cards, upRank, rules, can) {
  const d = value(upRank);
  const { total, soft } = handTotal(cards);
  const pv = can.split ? pairValue(cards) : 0;
  const { h17, das } = rules;

  if (can.surrender && rules.surrender) {
    if (pv === 8) { if (h17 && d === 11) return 'R'; }
    else if (!soft && ((total === 16 && d >= 9) || (total === 15 && (d === 10 || (h17 && d === 11))) || (total === 17 && h17 && d === 11))) return 'R';
  }

  if (pv) {
    const split = {
      11: true, 9: d <= 9 && d !== 7, 8: true, 7: d <= 7, 6: d <= 6 && (das || d >= 3),
      4: das && (d === 5 || d === 6), 3: d <= 7 && (das || d >= 4), 2: d <= 7 && (das || d >= 4),
    }[pv];
    if (split) return 'P';
  }

  if (soft) {
    if (total >= 20) return 'S';
    if (total === 19) return h17 && d === 6 && can.double ? 'D' : 'S';
    if (total === 18) {
      if (d <= 6 && (d >= 3 || h17)) return can.double ? 'D' : 'S';
      return d <= 8 ? 'S' : 'H';
    }
    if (total === 17) return d >= 3 && d <= 6 && can.double ? 'D' : 'H';
    if (total >= 15) return d >= 4 && d <= 6 && can.double ? 'D' : 'H';
    if (total >= 13) return d >= 5 && d <= 6 && can.double ? 'D' : 'H';
    return 'H';
  }

  if (total >= 17) return 'S';
  if (total >= 13) return d <= 6 ? 'S' : 'H';
  if (total === 12) return d >= 4 && d <= 6 ? 'S' : 'H';
  if (total === 11) return (d <= 10 || h17) && can.double ? 'D' : 'H';
  if (total === 10) return d <= 9 && can.double ? 'D' : 'H';
  if (total === 9) return d >= 3 && d <= 6 && can.double ? 'D' : 'H';
  return 'H';
}

const newHand = (cards, bet, split = false) => ({ cards, bet, split, done: false, doubled: false, surrendered: false });

export class Game {
  constructor(rules = DEFAULT_RULES, bank = 1000, rand = cryptoRand) {
    this.rand = rand;
    this.bank = bank;
    this.round = 0;
    this.setRules(rules);
  }

  setRules(rules) {
    if (this.phase === 'play') throw new Error('rodada em andamento');
    this.rules = { ...rules };
    this.reshuffle();
  }

  reshuffle() {
    this.shoe = makeShoe(this.rules.decks, this.rand);
    this.cut = Math.floor(this.shoe.length * 0.25);
    this.running = 0;
    this.phase = 'bet';
    this.hands = [];
    this.dealer = [];
    this.results = null;
  }

  get decksLeft() { return this.shoe.length / 52; }
  get trueCount() { return this.running / Math.max(this.decksLeft, 0.25); }
  get hand() { return this.hands[this.active]; }
  // cartas que o jogador ainda não viu: o sapato e a fechada da banca
  unseen() { return composition(this.holeHidden ? [...this.shoe, this.dealer[1]] : this.shoe); }

  draw(counted = true) {
    if (!this.shoe.length) { this.shoe = makeShoe(this.rules.decks, this.rand); this.running = 0; }
    const c = this.shoe.pop();
    if (counted) this.running += hiLo(c.r);
    return c;
  }

  deal(bet) {
    if (this.phase === 'play') throw new Error('rodada em andamento');
    if (!(bet > 0 && bet <= this.bank)) throw new Error('aposta inválida');
    if (this.shoe.length < this.cut) this.reshuffle();
    this.bank -= bet;
    this.round++;
    const a = this.draw(), up = this.draw(), b = this.draw(), hole = this.draw(false);
    this.hands = [newHand([a, b], bet)];
    this.dealer = [up, hole];
    this.holeHidden = true;
    this.active = 0;
    this.phase = 'play';
    this.results = null;
    if (isNatural(this.hands[0].cards) || isNatural(this.dealer)) this.finish();
  }

  legal() {
    if (this.phase !== 'play') return {};
    const h = this.hand, two = h.cards.length === 2, afford = this.bank >= h.bet;
    return {
      H: true,
      S: true,
      D: two && afford && (!h.split || this.rules.das),
      P: two && afford && pairValue(h.cards) > 0 && this.hands.length < 4,
      R: this.rules.surrender && two && this.hands.length === 1,
    };
  }

  advice() {
    const l = this.legal();
    return basicStrategy(this.hand.cards, this.dealer[0].r, this.rules, { double: l.D, split: l.P, surrender: l.R });
  }

  act(a) {
    if (!this.legal()[a]) throw new Error('jogada inválida: ' + a);
    const h = this.hand;
    if (a === 'H') {
      h.cards.push(this.draw());
      if (handTotal(h.cards).total >= 21 || this.isCharlie(h)) h.done = true;
    }
    if (a === 'S') h.done = true;
    if (a === 'D') { this.bank -= h.bet; h.bet *= 2; h.doubled = true; h.cards.push(this.draw()); h.done = true; }
    if (a === 'R') { h.surrendered = true; h.done = true; }
    if (a === 'P') {
      this.bank -= h.bet;
      h.split = true;
      const n = newHand([h.cards.pop()], h.bet, true);
      this.hands.splice(this.active + 1, 0, n);
      for (const x of [h, n]) {
        x.cards.push(this.draw());
        // ás dividido recebe uma carta só
        if (x.cards[0].r === 'A' || handTotal(x.cards).total === 21) x.done = true;
      }
    }
    while (this.active < this.hands.length && this.hands[this.active].done) this.active++;
    if (this.active >= this.hands.length) this.finish();
  }

  // Charlie de 5 cartas (regra opcional): 5 cartas sem estourar ganham na hora
  isCharlie(h) { return !!this.rules.charlie && h.cards.length >= 5 && handTotal(h.cards).total <= 21; }

  finish() {
    this.holeHidden = false;
    this.running += hiLo(this.dealer[1].r);
    const live = this.hands.some(h => !h.surrendered && handTotal(h.cards).total <= 21 && !isNatural(h.cards, h.split) && !this.isCharlie(h));
    if (live) {
      for (let t = handTotal(this.dealer); t.total < 17 || (this.rules.h17 && t.total === 17 && t.soft); t = handTotal(this.dealer)) {
        this.dealer.push(this.draw());
      }
    }
    const d = handTotal(this.dealer).total, dbj = isNatural(this.dealer);
    this.results = this.hands.map(h => {
      const t = handTotal(h.cards).total, nat = isNatural(h.cards, h.split);
      let pay, out;
      if (h.surrendered) [pay, out] = [h.bet / 2, 'desistiu'];
      else if (t > 21) [pay, out] = [0, 'estourou'];
      else if (nat && !dbj) [pay, out] = [h.bet * 2.5, 'blackjack'];
      else if (dbj && !nat) [pay, out] = [0, 'perdeu'];
      else if (this.isCharlie(h)) [pay, out] = [h.bet * 2, 'charlie'];
      else if (d > 21 || t > d) [pay, out] = [h.bet * 2, 'ganhou'];
      else if (t === d) [pay, out] = [h.bet, 'empate'];
      else [pay, out] = [0, 'perdeu'];
      this.bank += pay;
      return { out, net: pay - h.bet };
    });
    this.phase = 'done';
    this.active = -1;
  }
}

// ---------- probabilidades (lente) ----------
// shortcut: depois de ler a composição, trata o sapato como infinito (não desconta as cartas tiradas
// durante o cálculo). Erro pequeno com 6 baralhos; maior no fim de um sapato de 1 baralho.
const VALS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

export function composition(cards) {
  const c = Object.fromEntries(VALS.map(v => [v, 0]));
  for (const x of cards) c[value(x.r)]++;
  return c;
}
export const fullComposition = decks => Object.fromEntries(VALS.map(v => [v, (v === 10 ? 16 : 4) * decks]));

function probs(comp, exclude = 0) {
  const n = VALS.reduce((s, v) => s + (v === exclude ? 0 : comp[v]), 0);
  return Object.fromEntries(VALS.map(v => [v, n && v !== exclude ? comp[v] / n : 0]));
}

function addCard(total, soft, v) {
  if (v === 11) return total + 11 <= 21 ? [total + 11, true] : [total + 1, soft];
  const t = total + v;
  return t > 21 && soft ? [t - 10, false] : [t, soft];
}

const mix = (acc, d, w) => { for (const k in d) acc[k] = (acc[k] || 0) + d[k] * w; return acc; };

// Distribuição final da banca: { 17..21, bust }, sabendo que ela não tem blackjack (já conferiu).
export function dealerOutcomes(upR, comp, h17) {
  const p = probs(comp), memo = new Map();
  const from = (total, soft) => {
    if (total > 21) return { bust: 1 };
    if (total >= 17 && !(h17 && total === 17 && soft)) return { [total]: 1 };
    const key = total * 2 + soft;
    if (memo.has(key)) return memo.get(key);
    const out = {};
    for (const v of VALS) if (p[v]) mix(out, from(...addCard(total, soft, v)), p[v]);
    memo.set(key, out);
    return out;
  };
  const u = value(upR), first = probs(comp, u === 11 ? 10 : u === 10 ? 11 : 0), out = {};
  for (const v of VALS) if (first[v]) mix(out, from(...addCard(u, u === 11, v)), first[v]);
  return out;
}

function standOdds(total, dd) {
  if (total > 21) return { win: 0, push: 0, lose: 1 };
  let win = dd.bust || 0;
  for (let k = 17; k < total; k++) win += dd[k] || 0;
  const push = total >= 17 ? dd[total] || 0 : 0;
  return { win, push, lose: 1 - win - push };
}
const ev = o => o.win - o.lose;

// Chances de cada jogada com o que sobra no sapato. Pedir = pedir agora e depois jogar o melhor (pedir/parar).
// Dividir fica de fora (cálculo bem mais pesado). Retorna { H, S, D, R } com win/push/lose/ev; H traz bust.
export function actionOdds(cards, upR, comp, rules) {
  const p = probs(comp), dd = dealerOutcomes(upR, comp, rules.h17), memo = new Map();
  const { total, soft } = handTotal(cards);
  const best = (t, s) => {
    if (t > 21) return { win: 0, push: 0, lose: 1 };
    const st = standOdds(t, dd);
    if (t === 21) return st;
    const h = hit(t, s);
    return ev(h) > ev(st) ? h : st;
  };
  const hit = (t, s) => {
    const key = t * 2 + s;
    if (memo.has(key)) return memo.get(key);
    const out = { win: 0, push: 0, lose: 0 };
    for (const v of VALS) if (p[v]) mix(out, best(...addCard(t, s, v)), p[v]);
    memo.set(key, out);
    return out;
  };
  let bust = 0;
  const dbl = { win: 0, push: 0, lose: 0 };
  for (const v of VALS) {
    if (!p[v]) continue;
    const [t] = addCard(total, soft, v);
    if (t > 21) bust += p[v];
    mix(dbl, standOdds(t, dd), p[v]);
  }
  const S = standOdds(total, dd), H = { ...hit(total, soft), bust };
  return {
    S: { ...S, ev: ev(S) },
    H: { ...H, ev: ev(H) },
    D: { ...dbl, ev: 2 * ev(dbl) },
    R: { win: 0, push: 0, lose: 1, ev: -0.5 },
    dealer: dd,
  };
}

// ---------- desvios pela contagem ----------
// Illustrious 18 (sem seguro, que o jogo não oferece) + Fab 4 de desistência, versão de vários baralhos.
// tc = true count truncado. Retorna a jogada desviada ou null quando vale a estratégia básica.
// shortcut: limiares de S17 também usados em H17 (diferem em 1 ponto em poucos casos).
export function deviation(cards, upR, tc, rules, can) {
  const d = value(upR), { total, soft } = handTotal(cards);
  if (soft) return null;
  const pv = can.split ? pairValue(cards) : 0;
  if (pv === 10) {
    if (d === 5 && tc >= 5) return 'P';
    if (d === 6 && tc >= 4) return 'P';
    return null;
  }
  const two = cards.length === 2, sur = two && can.surrender && rules.surrender;
  if (sur) {
    if (total === 14 && d === 10 && tc >= 3) return 'R';
    if (total === 15 && d === 10) return tc >= 0 ? null : 'H';
    if (total === 15 && d === 9 && tc >= 2) return 'R';
    if (total === 15 && d === 11 && !rules.h17 && tc >= 1) return 'R';
    if (total === 16 && d >= 10) return null;
  }
  if (total === 16 && d === 10 && tc >= 0) return 'S';
  if (total === 16 && d === 9 && tc >= 5) return 'S';
  if (total === 15 && d === 10 && tc >= 4) return 'S';
  if (total === 13 && d === 2 && tc <= -1) return 'H';
  if (total === 13 && d === 3 && tc <= -2) return 'H';
  if (total === 12 && d === 2 && tc >= 3) return 'S';
  if (total === 12 && d === 3 && tc >= 2) return 'S';
  if (total === 12 && d === 4 && tc < 0) return 'H';
  if (total === 12 && d === 5 && tc <= -2) return 'H';
  if (total === 12 && d === 6 && tc <= -1) return 'H';
  if (can.double) {
    if (total === 11 && d === 11 && !rules.h17 && tc >= 1) return 'D';
    if (total === 10 && d === 10 && tc >= 4) return 'D';
    if (total === 10 && d === 11 && tc >= (rules.h17 ? 3 : 4)) return 'D';
    if (total === 9 && d === 2 && tc >= 1) return 'D';
    if (total === 9 && d === 7 && tc >= 3) return 'D';
  }
  return null;
}

// Aposta sugerida pela true count (spread 1-10 com unidade de 10 fichas).
export const suggestedBet = tc => (tc >= 4 ? 100 : tc >= 3 ? 50 : tc >= 2 ? 25 : 10);
