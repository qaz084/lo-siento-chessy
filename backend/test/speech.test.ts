// Voz del coach: qué voz se elige para cada idioma.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickVoice } from '../../frontend/src/speech.ts';
import { coachInfo } from '../../frontend/src/coaches.ts';

const v = (lang: string, extra: { localService?: boolean; default?: boolean; name?: string } = {}) =>
  ({ lang, localService: true, ...extra });

test('pickVoice prefiere el país exacto, después el idioma', () => {
  const voices = [v('en-US', { name: 'us' }), v('es-ES', { name: 'es' }), v('es-AR', { name: 'ar' }), v('pt-PT', { name: 'pt' })];
  assert.equal(pickVoice(voices, 'es')?.name, 'ar');
  assert.equal(pickVoice(voices, 'pt')?.name, 'pt');
  assert.equal(pickVoice(voices, 'en')?.name, 'us');
});

test('pickVoice entre iguales elige una voz local, y acepta es_AR', () => {
  const voices = [v('es-MX', { name: 'nube', localService: false }), v('es_MX', { name: 'local' })];
  assert.equal(pickVoice(voices, 'es')?.name, 'local');
});

test('pickVoice sin voces del idioma devuelve null (queda la del sistema)', () => {
  assert.equal(pickVoice([v('fr-FR'), v('de-DE')], 'pt'), null);
  assert.equal(pickVoice([], 'es'), null);
});

test('cada coach tiene una voz válida y no todas son iguales', () => {
  const ids = ['estratega', 'tactico', 'clasico', 'tormenta', 'boa', 'purista'];
  const voices = ids.map(id => coachInfo(id).voice);
  for (const { pitch, rate } of voices) {
    assert.ok(pitch > 0 && pitch <= 2, `pitch ${pitch}`);
    assert.ok(rate >= 0.5 && rate <= 2, `rate ${rate}`);
  }
  assert.ok(new Set(voices.map(x => `${x.pitch}|${x.rate}`)).size > 1);
});
