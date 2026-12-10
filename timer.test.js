import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, advance, statistics } from './src/timer.js';

test('foco completo inicia pausa longa e seu término aguarda o usuário', () => {
  const settings = { cycles: 4, short: 5, long: 20 };
  const focus = { ...fresh(), phase:'focus', running:true, planned:120 * 60000, cycles:3 };
  const first = advance(focus, 120 * 60000 + 1000, settings);
  assert.equal(first.completed.elapsed, 120 * 60000);
  assert.equal(first.timer.phase, 'long');
  assert.equal(first.timer.elapsed, 0);
  assert.deepEqual(advance(first.timer, 20 * 60000, settings).timer, fresh());
});

test('pausar congela o tempo e o progresso', () => {
  const paused = { ...fresh(), phase:'focus', elapsed:600000, planned:1500000 };
  assert.deepEqual(advance(paused, 3600000, {}).timer, paused);
});

test('histórico inclui parciais no total e exclui interrupções da resistência', () => {
  const make = (day, minutes, completed, interruptions) => ({ day, elapsed:60000*minutes, completed, interruptions });
  const result = statistics([
    make('2026-12-01',25,true,0), make('2026-12-01',25,true,1),
    make('2026-12-01',10,false,0), make('2026-12-02',30,true,0),
  ],new Date(2026,11,3,12));
  assert.equal(result.month,5400000);
  assert.equal(result.best,1800000);
  assert.equal(result.average,1650000);
  assert.equal(result.completion,.75);
  assert.equal(result.streak,2);
});
