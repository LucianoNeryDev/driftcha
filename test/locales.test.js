import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_MESSAGES } from '../src/messages.js';
import { DEFAULT_STAGES } from '../src/config.js';
import { LOCALES, matchLocale } from '../src/locales.js';

const placeholders = text => (text.match(/\{\w+\}/g) ?? []).sort();

test('every translation is complete and keeps the placeholders', () => {
  const keys = Object.keys(DEFAULT_MESSAGES).sort();
  for (const [lang, messages] of Object.entries(LOCALES)) {
    assert.deepEqual(Object.keys(messages).sort(), keys, lang);
    for (const [key, text] of Object.entries(DEFAULT_MESSAGES)) {
      if (key === 'stages') continue;
      assert.ok(messages[key].trim(), `${lang}.${key}`);
      assert.deepEqual(placeholders(messages[key]), placeholders(text), `${lang}.${key}`);
    }
    if (lang === 'en') continue; // the stages' own text is English
    for (const { id } of DEFAULT_STAGES) {
      assert.ok(messages.stages[id].label && messages.stages[id].description, `${lang}.stages.${id}`);
    }
  }
});

test('language tags find their translation, or English', () => {
  assert.equal(matchLocale('pt-BR'), 'pt');
  assert.equal(matchLocale('DE'), 'de');
  assert.equal(matchLocale('es_MX'), 'es');
  for (const tag of ['ja', '', null, undefined, 'constructor']) assert.equal(matchLocale(tag), 'en');
});
