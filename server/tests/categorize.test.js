import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  categorize,
  detectSentiment,
  isVideoFit,
  isEasyFit,
  CATEGORY_LABELS,
} from '../lib/categorize.js';

const KNOWN_HITS = {
  'Seedance 2.6': 'ai',
  'Gemini Helium': 'ai',
  'Claude Conjectures': 'ai',
  'AIの判定': 'ai',
  Miyamoto: 'gaming',
  Jeezy: 'music',
  'BoAさん': 'music',
  SAvENG: 'sports',
  LetterboxdFriday: 'film',
  Epstein: 'society',
  Trump: 'society',
  'House of Lords': 'society',
  Commons: 'society',
  Senate: 'society',
  Labour: 'society',
  Burnham: 'society',
  noncetax: 'society',
  地震: 'society',
  震度: 'society',
  北海道: 'society',
  Hokkaido: 'society',
  'Luigi Mangione': 'society',
  'Richard Allen': 'society',
  Aldi: 'business',
  'Good Friday': 'life',
  'Happy Birthday': 'life',
  FridayVibes: 'life',
  FursuitFriday: 'life',
  'RED Friday': 'life',
};

test('contract known hits classify to the expected categories', () => {
  for (const [name, expected] of Object.entries(KNOWN_HITS)) {
    const { category, categoryKey } = categorize(name);
    assert.equal(categoryKey, expected, `${name} → ${categoryKey} (expected ${expected})`);
    assert.equal(category, CATEGORY_LABELS[expected], `${name} label`);
  }
});

test('hashtag forms of known hits still classify (leading # stripped)', () => {
  assert.equal(categorize('#LetterboxdFriday').categoryKey, 'film');
  assert.equal(categorize('#FursuitFriday').categoryKey, 'life');
  assert.equal(categorize('#noncetax').categoryKey, 'society');
  assert.equal(categorize('#Miyamoto').categoryKey, 'gaming');
  assert.equal(categorize('#Seedance').categoryKey, 'ai');
});

test('unknown names fall back to other and words containing "v" are not sports', () => {
  assert.equal(categorize('zxqvbn').categoryKey, 'other');
  assert.equal(categorize('zxqvbn').category, '其他');
  assert.equal(categorize('').categoryKey, 'other');
  assert.equal(categorize(null).categoryKey, 'other');
  // Match-up pattern still works with real casing.
  assert.equal(categorize('INDvAUS').categoryKey, 'sports');
});

test('videoFit / easyFit follow category + keyword rules', () => {
  assert.equal(isVideoFit('Seedance 2.6', 'ai'), true);
  assert.equal(isVideoFit('Good Friday', 'life'), false);
  assert.equal(isVideoFit('Random Trailer', 'other'), true);
  assert.equal(isVideoFit('Some Live Event', 'other'), true);
  assert.equal(isVideoFit('#LOST10', 'other'), false);

  // easyFit: commentary categories are always easy.
  assert.equal(isEasyFit('Seedance 2.6', 'ai', null), true);
  assert.equal(isEasyFit('Good Friday', 'life', null), true);
  assert.equal(isEasyFit('House of Lords', 'society', null), true);
  assert.equal(isEasyFit('Aldi', 'business', null), true);
  // music only when short/clean, never for hashtags.
  assert.equal(isEasyFit('Jeezy', 'music', null), true);
  assert.equal(isEasyFit('BoAさん', 'music', null), true);
  assert.equal(isEasyFit('#ホロ年末CUP2026', 'music', '#ホロ年末CUP2026'), false);
  assert.equal(isEasyFit('some very long music trend name', 'music', null), false);
  // other only when it is a single short Latin token, no hashtag.
  assert.equal(isEasyFit('King', 'other', null), true);
  assert.equal(isEasyFit('LOST10', 'other', null), true);
  assert.equal(isEasyFit('#LOST10', 'other', '#LOST10'), false);
  assert.equal(isEasyFit('First Light', 'other', null), false, 'multi-word other is not text-friendly');
  assert.equal(isEasyFit('साधना टीवी', 'other', null), false, 'non-Latin other is not easy');
  assert.equal(isEasyFit('some very long trend name that exceeds limit', 'other', null), false);
  assert.equal(isEasyFit('Doomsday', 'film', null), false);
  assert.equal(isEasyFit('Miyamoto', 'gaming', null), false);
  assert.equal(isEasyFit('SAvENG', 'sports', null), false);
  // Emoji / symbol-heavy names are not clean text.
  assert.equal(isEasyFit('🔥🔥🔥', 'other', null), false);
  assert.equal(isEasyFit('', 'other', null), false);
});

test('sentiment lexicon returns positive / negative / neutral deterministically', () => {
  assert.equal(detectSentiment('Good Friday'), 'positive');
  assert.equal(detectSentiment('Happy Birthday Mike'), 'positive');
  assert.equal(detectSentiment('地震大丈夫'), 'negative');
  assert.equal(detectSentiment('House of Lords'), 'neutral');
  assert.equal(detectSentiment('RED Friday'), 'neutral');
  assert.equal(detectSentiment(''), 'neutral');
  assert.equal(detectSentiment(null), 'neutral');
  // "window" must not match the negative/positive word "win".
  assert.equal(detectSentiment('window'), 'neutral');
});

test('tech category: consumer tech, chips, space and JA gadgets; ai/gaming keep priority', () => {
  // Tech hits across scripts.
  for (const name of ['iPhone 18 Pro', 'TSMC chip', 'Samsung Galaxy S26', 'SpaceX rocket', 'Nvidia earnings', '5G coverage', '芯片价格', '小米发布会', 'スマホ新作', 'テクノロジー', '半導体']) {
    assert.equal(categorize(name).categoryKey, 'tech', `${name} → tech`);
  }
  assert.equal(categorize('iPhone 18 Pro').category, CATEGORY_LABELS.tech);
  // AI keywords keep priority over tech.
  assert.equal(categorize('Galaxy AI 機能').categoryKey, 'ai');
  assert.equal(categorize('ChatGPT app').categoryKey, 'ai');
  // Entertainment keeps priority over tech (アプリ must not steal gaming).
  assert.equal(categorize('ゲームアプリ').categoryKey, 'gaming');
  // easyFit: tech is commentary-friendly (category-first, like ai/business —
  // hashtag forms included).
  assert.equal(isEasyFit('iPhone 18 Pro', 'tech', null), true);
  assert.equal(isEasyFit('#GalaxyS26', 'tech', '#GalaxyS26'), true);
  // videoFit stays keyword-driven for tech (not category-based).
  assert.equal(isVideoFit('iPhone 18 Pro', 'tech'), false);
  assert.equal(isVideoFit('iPhone 18 Pro trailer', 'tech'), true);
});
