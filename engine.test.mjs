// Rodar: node apps/blackjack-treino/src/engine.test.mjs
import assert from 'node:assert/strict';
import { Game, DEFAULT_RULES, basicStrategy, handTotal, hiLo, dealerOutcomes, actionOdds, fullComposition, composition, deviation, suggestedBet } from './engine.js';

const C = rs => rs.map(r => ({ r, s: '♠' }));
const ALL = { double: true, split: true, surrender: true };
const UPS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'A'];

// Totais
assert.deepEqual(handTotal(C(['A', '6'])), { total: 17, soft: true });
assert.deepEqual(handTotal(C(['A', '6', '8'])), { total: 15, soft: false });
assert.deepEqual(handTotal(C(['A', 'A', '9'])), { total: 21, soft: true });
assert.deepEqual([hiLo('2'), hiLo('6'), hiLo('7'), hiLo('9'), hiLo('K'), hiLo('A')], [1, 1, 0, 0, -1, -1]);

// Tabela de referência publicada: 4–8 baralhos, H17, DAS, surrender tardio (Wizard of Odds).
// Ordem das colunas: dealer 2..10, A. R = desistir; Ds/Rp já resolvidos com todas as jogadas permitidas.
const HARD = { 8: 'HHHHHHHHHH', 9: 'HDDDDHHHHH', 10: 'DDDDDDDDHH', 11: 'DDDDDDDDDD', 12: 'HHSSSHHHHH',
  13: 'SSSSSHHHHH', 14: 'SSSSSHHHHH', 15: 'SSSSSHHHRR', 16: 'SSSSSHHRRR', 17: 'SSSSSSSSSR', 18: 'SSSSSSSSSS' };
const HARD_CARDS = { 8: ['3', '5'], 9: ['4', '5'], 10: ['4', '6'], 11: ['5', '6'], 12: ['4', '8'], 13: ['4', '9'],
  14: ['4', '10'], 15: ['5', '10'], 16: ['6', '10'], 17: ['7', '10'], 18: ['8', '10'] };
const SOFT = { 2: 'HHHDDHHHHH', 3: 'HHHDDHHHHH', 4: 'HHDDDHHHHH', 5: 'HHDDDHHHHH', 6: 'HDDDDHHHHH',
  7: 'DDDDDSSHHH', 8: 'SSSSDSSSSS', 9: 'SSSSSSSSSS' };
const PAIRS = { 2: 'PPPPPPHHHH', 3: 'PPPPPPHHHH', 4: 'HHHPPHHHHH', 5: 'DDDDDDDDHH', 6: 'PPPPPHHHHH',
  7: 'PPPPPPHHHH', 8: 'PPPPPPPPPR', 9: 'PPPPPSPPSS', 10: 'SSSSSSSSSS', A: 'PPPPPPPPPP' };

const check = (name, cards, row) => UPS.forEach((u, i) =>
  assert.equal(basicStrategy(C(cards), u, DEFAULT_RULES, ALL), row[i], `${name} vs ${u}`));
for (const [t, row] of Object.entries(HARD)) check(`hard ${t}`, HARD_CARDS[t], row);
for (const [x, row] of Object.entries(SOFT)) check(`A,${x}`, ['A', x], row);
for (const [p, row] of Object.entries(PAIRS)) check(`${p},${p}`, [p, p], row);

// Variações de regra e jogadas indisponíveis
const S17 = { ...DEFAULT_RULES, h17: false }, NODAS = { ...DEFAULT_RULES, das: false };
const NO = { double: false, split: false, surrender: false };
assert.equal(basicStrategy(C(['5', '6']), 'A', S17, ALL), 'H');
assert.equal(basicStrategy(C(['A', '7']), '2', S17, ALL), 'S');
assert.equal(basicStrategy(C(['A', '8']), '6', S17, ALL), 'S');
assert.equal(basicStrategy(C(['7', '10']), 'A', S17, ALL), 'S');
assert.equal(basicStrategy(C(['5', '10']), 'A', S17, ALL), 'H');
assert.equal(basicStrategy(C(['8', '8']), 'A', S17, ALL), 'P');
assert.equal(basicStrategy(C(['4', '4']), '5', NODAS, ALL), 'H');
assert.equal(basicStrategy(C(['2', '2']), '3', NODAS, ALL), 'H');
assert.equal(basicStrategy(C(['6', '10']), '10', DEFAULT_RULES, NO), 'H');
assert.equal(basicStrategy(C(['7', '10']), 'A', DEFAULT_RULES, NO), 'S');
assert.equal(basicStrategy(C(['A', '3', '4']), '4', DEFAULT_RULES, NO), 'S'); // soft 18 sem dobrar = parar
assert.equal(basicStrategy(C(['2', '3', '6']), '5', DEFAULT_RULES, NO), 'H'); // 11 sem dobrar = pedir
assert.equal(basicStrategy(C(['8', '8']), '10', DEFAULT_RULES, { ...ALL, split: false }), 'R');

// Rodadas com baralho montado (cartas saem do fim: ordem jogador, dealer aberta, jogador, dealer fechada)
function rig(rules, ranks, bank = 1000) {
  const g = new Game(rules, bank);
  g.shoe = C(ranks).reverse();
  g.cut = 0;
  return g;
}

let g = rig(DEFAULT_RULES, ['A', '9', 'K', '7']);
g.deal(10);
assert.equal(g.phase, 'done'); assert.equal(g.results[0].out, 'blackjack'); assert.equal(g.bank, 1015);

g = rig(DEFAULT_RULES, ['10', 'A', '10', 'K']);
g.deal(10);
assert.equal(g.results[0].out, 'perdeu'); assert.equal(g.bank, 990);

g = rig(DEFAULT_RULES, ['5', '6', '6', '10', '10', '10']);
g.deal(10); g.act('D');
assert.equal(g.results[0].out, 'ganhou'); assert.equal(g.bank, 1020);

g = rig(DEFAULT_RULES, ['10', '10', '6', '9']);
g.deal(10); g.act('R');
assert.equal(g.results[0].out, 'desistiu'); assert.equal(g.bank, 995);

g = rig(DEFAULT_RULES, ['8', '6', '8', '10', '3', '10', '10']);
g.deal(10); g.act('P');
assert.equal(g.hands.length, 2); assert.equal(g.bank, 980);
g.act('S'); g.act('S');
assert.deepEqual(g.results.map(r => r.out), ['ganhou', 'ganhou']); assert.equal(g.bank, 1020);

g = rig(DEFAULT_RULES, ['A', '6', 'A', '10', '9', 'K', '10']);
g.deal(10); g.act('P');
assert.equal(g.phase, 'done', 'ases divididos recebem uma carta só');
assert.deepEqual(g.results.map(r => r.out), ['ganhou', 'ganhou']); // 21 dividido não é blackjack: paga 1:1
assert.equal(g.bank, 1020);

g = rig(DEFAULT_RULES, ['10', 'A', '8', '6', '2']);
g.deal(10); g.act('S');
assert.equal(handTotal(g.dealer).total, 19, 'H17: dealer pede no soft 17');
g = rig(S17, ['10', 'A', '8', '6', '2']);
g.deal(10); g.act('S');
assert.equal(handTotal(g.dealer).total, 17, 'S17: dealer para no soft 17');

g = rig(DEFAULT_RULES, ['10', '5', '6', '10', '10']);
g.deal(10); g.act('H');
assert.equal(g.results[0].out, 'estourou'); assert.equal(g.dealer.length, 2, 'dealer não compra se todos estouraram');
assert.equal(g.running, -1 + 1 + 1 - 1 - 1, 'contagem inclui a fechada só ao revelar');

assert.throws(() => rig(DEFAULT_RULES, ['10', '5', '6', '10']).deal(2000));

// Lente: valores publicados de sapato infinito, S17, banca sem blackjack
const INF = fullComposition(100000), S17r = { h17: false };
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) < tol, `${msg}: ${a} vs ${b}`);
near(dealerOutcomes('2', INF, false).bust, 0.3536, 0.001, 'banca 2 estoura');
for (const u of ['2', '7', 'A']) near(Object.values(dealerOutcomes(u, INF, true)).reduce((a, b) => a + b, 0), 1, 1e-9, 'distribuição soma 1');
let o = actionOdds(C(['10', '2']), '2', INF, S17r);
near(o.S.ev, -0.2928, 0.001, '12 vs 2 parar'); near(o.H.ev, -0.2534, 0.001, '12 vs 2 pedir');
o = actionOdds(C(['10', '10']), '10', INF, S17r);
near(o.S.ev, 0.5545, 0.001, '20 vs 10 parar');
o = actionOdds(C(['10', '6']), '10', INF, S17r);
near(o.H.bust, 8 / 13, 1e-9, '16 estoura com 6 ou mais');
o = actionOdds(C(['5', '6']), '6', INF, S17r);
assert.ok(o.D.ev > o.H.ev && o.H.ev > o.S.ev, '11 vs 6: dobrar > pedir > parar');
assert.equal(o.H.bust, 0);
assert.deepEqual(composition(C(['A', 'K', '5'])), { 2: 0, 3: 0, 4: 0, 5: 1, 6: 0, 7: 0, 8: 0, 9: 0, 10: 1, 11: 1 });
// sapato rico em cartas altas aumenta o estouro ao pedir com 16
const rich = { ...fullComposition(6) }; rich[10] += 40;
assert.ok(actionOdds(C(['10', '6']), '10', rich, DEFAULT_RULES).H.bust > actionOdds(C(['10', '6']), '10', fullComposition(6), DEFAULT_RULES).H.bust);

// Charlie de 5 cartas
const CH = { ...DEFAULT_RULES, charlie: true };
g = rig(CH, ['2', '10', '3', '9', '2', '3', '4']);
g.deal(10); g.act('H'); g.act('H');
assert.equal(g.phase, 'play'); g.act('H');
assert.equal(g.phase, 'done', '5 cartas encerram a mão');
assert.equal(g.results[0].out, 'charlie'); assert.equal(g.bank, 1010);
assert.equal(g.dealer.length, 2, 'banca não compra contra Charlie');
g = rig(DEFAULT_RULES, ['2', '10', '3', '9', '2', '3', '4', '10']);
g.deal(10); g.act('H'); g.act('H'); g.act('H');
assert.equal(g.phase, 'play', 'sem a regra, 5 cartas seguem jogando');

// Desvios pela contagem
const NOSUR = { ...DEFAULT_RULES, surrender: false }, NOPE = { double: false, split: false, surrender: false };
assert.equal(deviation(C(['10', '6']), '10', 0, NOSUR, ALL), 'S', '16 vs 10 para com TC 0');
assert.equal(deviation(C(['10', '6']), '10', -1, NOSUR, ALL), null);
assert.equal(deviation(C(['10', '6']), '10', 2, DEFAULT_RULES, ALL), null, 'com desistência, 16 vs 10 segue desistindo');
assert.equal(deviation(C(['10', '2']), '3', 2, DEFAULT_RULES, ALL), 'S');
assert.equal(deviation(C(['10', '2']), '3', 1, DEFAULT_RULES, ALL), null);
assert.equal(deviation(C(['10', '2']), '4', -1, DEFAULT_RULES, ALL), 'H');
assert.equal(deviation(C(['10', '10']), '6', 4, DEFAULT_RULES, ALL), 'P');
assert.equal(deviation(C(['10', 'K']), '5', 4, DEFAULT_RULES, ALL), null);
assert.equal(deviation(C(['4', '6']), '10', 4, DEFAULT_RULES, ALL), 'D');
assert.equal(deviation(C(['4', '6']), '10', 4, DEFAULT_RULES, NOPE), null, 'sem poder dobrar, sem desvio de dobrar');
assert.equal(deviation(C(['10', '4']), '10', 3, DEFAULT_RULES, ALL), 'R');
assert.equal(deviation(C(['10', '5']), '10', -1, DEFAULT_RULES, ALL), 'H', 'Fab 4: 15 vs 10 só desiste com TC >= 0');
assert.equal(deviation(C(['A', '5']), '6', 5, DEFAULT_RULES, ALL), null, 'soft não tem desvio');
assert.deepEqual([0, 2, 3, 4, 7].map(suggestedBet), [10, 25, 50, 100, 100]);

console.log('ok: engine');
