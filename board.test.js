const test = require('node:test');
const assert = require('node:assert/strict');
const { Message, boards, core, matchVoice, speechText, clipRange, starterLayout } = require('./board.js');

test('translated boards keep the same pictures and slots, including separate edits', () => {
  const edits = { 'Core:0': ['⭐', 'Me'], 'es-MX:Core:0': ['🌻', 'Yo'] };
  for (const lang of ['zh-HK', 'es-MX']) {
    const layout = starterLayout({}, lang);
    const original = starterLayout({});
    assert.deepEqual(layout.core.map(t => t[0]), core.map(t => t[0]));
    for (const [i, topic] of layout.topics.entries()) {
      assert.deepEqual(topic.tiles.map(t => t[0]), original.topics[i].tiles.map(t => t[0]));
      assert.notEqual(topic.label, topic.name);
      assert.ok(topic.tiles.every(t => t[1]?.length));
    }
  }
  assert.equal(starterLayout(edits, 'zh-HK').core[0][1], '我');
  assert.equal(starterLayout(edits, 'es-MX').core[0][0], '🌻');
  assert.equal(starterLayout(edits).core[0][1], 'Me');
});

test('speak natural starter requests in Cantonese and Spanish', () => {
  for (const [lang, expected] of [['zh-HK', '我想要蘋果'], ['es-MX', 'yo quiero una manzana']]) {
    const layout = starterLayout({}, lang);
    const message = new Message();
    const apple = layout.topics.find(t => t.name === 'Food').tiles[3];
    for (const [, text, article] of [layout.core[0], layout.core[1], apple]) message.add(text, lang, article);
    assert.deepEqual(message.segments, [{ text: expected, lang }]);
  }
});

test('Hong Kong Cantonese and yue voices match each other but never Mandarin', () => {
  const mandarin = { lang: 'zh-CN' };
  const sinji = { lang: 'zh-HK', name: 'Sinji' };
  const yue = { lang: 'yue-Hant-HK' };
  assert.equal(matchVoice([mandarin], 'zh-HK'), undefined);
  assert.equal(matchVoice([mandarin, yue], 'zh-HK'), yue);
  assert.equal(matchVoice([sinji], 'yue'), sinji);
  assert.equal(matchVoice([sinji], 'zh-TW'), undefined);
});

test('trim encoder silence while retaining consonant edges and pauses inside a phrase', () => {
  const samples = new Float32Array(500);
  samples[100] = -0.2;
  samples[320] = 0.08;
  assert.deepEqual(clipRange(samples, 1000), { offset: 0.09, duration: 0.261 });
  assert.equal(clipRange(new Float32Array(50), 1000), null);
});

test('pronounce the English I without announcing capitalization', () => {
  assert.equal(speechText('I', 'en-US'), 'eye');
  assert.equal(speechText('I', 'en'), 'eye');
  assert.equal(speechText('I want water', 'en-US'), 'I want water');
  assert.equal(speechText('I', 'it-IT'), 'I');
});

test('start the core row with I want, then you, and keep you on Home', () => {
  assert.deepEqual(core.slice(0, 3).map(tile => tile[1]), ['I', 'want', 'you']);
  assert.ok(boards.Home.some(tile => tile[1] === 'you'));
});

test('Places replaces the park with the swimming pool without shifting the playground', () => {
  const places = boards.Places.map(tile => tile[1]);
  assert.deepEqual(places.slice(3, 5), ['to the swimming pool', 'to the playground']);
  assert.ok(!places.includes('to the park'));
});

test('please and thank you are available on both Social and Home', () => {
  for (const board of [boards.Social, boards.Home]) {
    for (const phrase of ['please', 'thank you']) assert.ok(board.some(tile => tile[1] === phrase));
  }
});

test('build a message with core and topic words, including repeats', () => {
  const message = new Message();
  for (const word of [core[0], core[1], boards.Food[0], boards.Food[0]]) message.add(word[1]);
  assert.equal(message.text, 'I want water water');
});

test('food names stay bare on tiles and gain articles only in spoken requests', () => {
  const message = new Message();
  message.add('I');
  message.add('want');
  for (const [name, spoken] of Object.entries({ apple: 'an apple', banana: 'a banana', orange: 'an orange', cookie: 'a cookie', chicken: 'chicken', berries: 'berries' })) {
    const [, label, article] = boards.Food.find(tile => tile[1] === name);
    message.add(label, 'en-US', article);
    assert.equal(message.text, `I want ${name}`);
    assert.equal(message.segments[0].text, `I want ${spoken}`);
    message.undo();
  }
});

test('do not insert an article for standalone food, explicit quantities or other languages', () => {
  for (const [prefix, lang] of [['', 'en'], ['I want one', 'en'], ['I want', 'fr']]) {
    const message = new Message();
    message.add(prefix, lang);
    message.add('apple', lang, 'an');
    assert.equal(message.segments[0].text, message.text);
  }
});

test('append typed text without losing tile pronunciation or language, then undo it', () => {
  const message = new Message();
  message.add('I want');
  message.add('apple', 'en-US', 'an');
  message.edit('I want apple por favor', 'es-MX');
  assert.deepEqual(message.segments, [
    { text: 'I want an apple', lang: 'en-US' }, { text: 'por favor', lang: 'es-MX' }
  ]);
  message.undo();
  assert.equal(message.text, 'I want apple');
});

test('type directly, correct a word, then append a tile', () => {
  const message = new Message();
  message.edit('I need  ', 'en-US');
  message.edit('I want', 'en-US');
  message.add('water');
  assert.equal(message.text, 'I want water');
  message.edit('  ', 'en-US');
  assert.equal(message.text, '');
});

test('editing a Cantonese message keeps its unspaced text', () => {
  const message = new Message();
  message.add('我', 'zh-HK');
  message.edit('我想要', 'zh-HK');
  message.add('水', 'zh-HK');
  assert.equal(message.text, '我想要水');
  message.undo();
  message.undo();
  assert.equal(message.text, '我');
});

test('undo removes one selection, even when it contains several words', () => {
  const message = new Message();
  message.add('I');
  message.add('  need a break  ');
  message.add('  ');
  assert.equal(message.text, 'I need a break');
  message.undo();
  assert.equal(message.text, 'I');
  message.clear();
  message.undo();
  assert.equal(message.text, '');
});

test('speech groups adjacent selections without losing language switches', () => {
  const message = new Message();
  message.add('quiero', 'es-MX');
  message.add('agua', 'es-MX');
  message.add('please', 'en');
  message.add('gracias', 'es-MX');
  assert.deepEqual(message.segments, [
    { text: 'quiero agua', lang: 'es-MX' }, { text: 'please', lang: 'en' }, { text: 'gracias', lang: 'es-MX' }
  ]);
  message.undo();
  assert.equal(message.text, 'quiero agua please');
});

test('default to Zoe Premium for US English, respecting chosen voices and other locales', () => {
  const sam = { lang: 'en-US', name: 'Samantha', voiceURI: 'sam', localService: true };
  const zoe = { ...sam, name: 'Zoe (Premium)', voiceURI: 'zoe' };
  const uk = { ...sam, name: 'Daniel', voiceURI: 'dan', lang: 'en-GB' };
  const voices = [sam, uk, zoe];
  assert.equal(matchVoice(voices, 'en-US'), zoe);
  assert.equal(matchVoice(voices, 'en-US', 'sam'), sam);
  assert.equal(matchVoice(voices, 'en-GB'), uk);
  assert.equal(matchVoice([sam], 'en-US'), sam);
});

test('use a local voice for responsive playback unless the user selects an online voice', () => {
  const online = { lang: 'en-US', voiceURI: 'online', localService: false };
  const local = { lang: 'en-US', voiceURI: 'local', localService: true };
  assert.equal(matchVoice([online, local], 'en-US'), local);
  assert.equal(matchVoice([online, local], 'en-US', 'online'), online);
});

test('default to Mónica for the Mexican Spanish board, with Paulina as an available alternative', () => {
  const paulina = { name: 'Paulina', lang: 'es-MX', voiceURI: 'paulina', localService: true };
  const monica = { name: 'Mónica', lang: 'es-ES', voiceURI: 'monica', localService: true };
  assert.equal(matchVoice([paulina, monica], 'es-MX'), monica);
  assert.equal(matchVoice([paulina, monica], 'es-MX', 'paulina'), paulina);
  assert.equal(matchVoice([paulina], 'es-MX'), paulina);
});

test('prefer exact language, respect explicit selection, never substitute an unrelated language', () => {
  const voices = [{ lang: 'es-ES', voiceURI: 'a', localService: true }, { lang: 'es-MX', voiceURI: 'b' }];
  assert.equal(matchVoice(voices, 'es-MX'), voices[1]);
  assert.equal(matchVoice(voices, 'es-MX', 'a'), voices[0]);
  assert.equal(matchVoice(voices, 'es-AR'), voices[0]);
  assert.equal(matchVoice(voices, 'ja'), undefined);
});
