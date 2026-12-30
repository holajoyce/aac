'use strict';
// Lock the board in place: only areas that can actually scroll respond to drags.
function canScroll(node) {
  if (!(node instanceof Element)) return false;
  for (let el = node; el && el !== document.documentElement; el = el.parentElement) {
    const style = getComputedStyle(el);
    const scrollY = /auto|scroll/.test(style.overflowY) && el.scrollHeight > el.clientHeight + 1;
    const scrollX = /auto|scroll/.test(style.overflowX) && el.scrollWidth > el.clientWidth + 1;
    if (scrollY || scrollX) return true;
  }
  return false;
}
function blockDrag(event) {
  if (event.touches?.length > 1 || !canScroll(event.target)) event.preventDefault();
}
document.addEventListener('touchmove', blockDrag, { capture: true, passive: false });
window.addEventListener('touchmove', blockDrag, { capture: true, passive: false });
document.addEventListener('wheel', event => {
  if (!event.ctrlKey && !canScroll(event.target)) event.preventDefault();
}, { capture: true, passive: false });
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(type, event => event.preventDefault());
}
document.addEventListener('dragstart', event => event.preventDefault());
const $ = id => document.getElementById(id);
const message = new Message();
const synth = window.speechSynthesis;
const storageKey = 'pip-board-v1';
const prefs = { tiles: {}, speechRate: '1.25', languages: {}, voices: {}, speakTiles: true };
let availableVoices = synth?.getVoices() || [];
const voiceByLanguage = new Map();
const clips = new Map();
let audio, playingClip, clipVoice, clipLanguage;

async function preloadTiles(lang) {
  if (lang === clipLanguage || !window.AudioContext || !window.OfflineAudioContext) return;
  clipLanguage = lang;
  clips.clear();
  if (!starterLanguages[lang]) return;
  const file = lang === 'en-US' ? 'tiles' : `tiles-${lang}`;
  const { voice, clips: encoded } = await (await fetch(`./${file}.json`)).json();
  if (!encoded || lang !== clipLanguage) return;
  clipVoice = voice;
  const decoder = new OfflineAudioContext(1, 1, 22050);
  for (const [word, data] of Object.entries(encoded)) {
    const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0));
    const buffer = await decoder.decodeAudioData(bytes.buffer);
    if (lang !== clipLanguage) return;
    const range = clipRange(buffer.getChannelData(0), buffer.sampleRate);
    if (range) clips.set(word, { buffer, ...range });
  }
}
let layout;
let imported, current, originalFile;
let historyStack = [];
let pictureUrls = [];
let speakingMessage = false;
const boardKey = () => current ? `import:${current.id ?? current.name}` : 'starter';
const defaultLanguage = () => current ? current.lang || languageTag(navigator.language) || 'en-US' : 'en-US';
const language = () => prefs.languages[boardKey()] || defaultLanguage();
let editing = false;
let topic = 'Home';
let activeSpeech;
let selectedTile;

function notify(text) { $('notice').textContent = text; }
try {
  Object.assign(prefs, JSON.parse(localStorage.getItem(storageKey)));
} catch {
  notify('Saved settings could not be loaded.');
}
function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(prefs));
  } catch {
    notify('Changes will only last until you close this page.');
  }
}

const sentence = $('sentence');
function updateActions() {
  for (const id of ['speak', 'undo', 'clear']) $(id).disabled = !message.parts.length;
}
function showMessage() {
  sentence.value = message.text;
  sentence.scrollTop = sentence.scrollHeight;
  updateActions();
}
function finishSpeech() {
  activeSpeech = null;
  if (speakingMessage) $('speak').querySelector('span').textContent = 'Speak';
  speakingMessage = false;
}
function stopSpeech() {
  if (playingClip) {
    playingClip.stop();
    playingClip = null;
  }
  if (!activeSpeech) return;
  finishSpeech();
  synth.cancel();
}
function voiceFor(lang) {
  if (!availableVoices.length) availableVoices = synth.getVoices();
  if (!voiceByLanguage.has(lang)) {
    const voice = matchVoice(availableVoices, lang, prefs.voices[lang]);
    if (voice) voiceByLanguage.set(lang, voice);
  }
  return voiceByLanguage.get(lang);
}
function speak(segments, whole = false) {
  stopSpeech();
  if (!synth || !window.SpeechSynthesisUtterance) {
    notify('Speech is unavailable in this browser. Your message is still visible.');
    return;
  }
  const queue = [];
  for (const { text, lang } of segments) {
    const voice = voiceFor(lang);
    if (!voice) {
      notify(`No ${lang} voice available. Install a matching voice or change Voice settings.`);
      return;
    }
    const utterance = new SpeechSynthesisUtterance(speechText(text, lang));
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = Number(prefs.speechRate);
    queue.push(utterance);
  }
  notify('');
  speakingMessage = whole;
  if (whole) $('speak').querySelector('span').textContent = 'Stop';
  activeSpeech = queue;
  for (const utterance of queue) {
    utterance.onend = utterance.onerror = event => {
      if (activeSpeech !== queue) return;
      if (event.error) {
        stopSpeech();
        notify('Could not speak. Check the selected voice and device audio.');
      } else if (utterance === queue.at(-1)) finishSpeech();
    };
    synth.speak(utterance);
  }
}
function playTile(text, lang) {
  const clip = clips.get(text);
  const selected = prefs.voices[lang];
  if (!clip || current || lang !== clipLanguage || (selected && voiceFor(lang)?.name !== clipVoice)) {
    return speak([{ text, lang }]);
  }
  stopSpeech();
  notify('');
  try {
    audio ??= new AudioContext({ latencyHint: 'interactive' });
    const source = audio.createBufferSource();
    source.buffer = clip.buffer;
    source.playbackRate.value = Number(prefs.speechRate) / 1.25;
    source.connect(audio.destination);
    playingClip = source;
    source.onended = () => { if (playingClip === source) playingClip = null; };
    if (audio.state !== 'running') audio.resume().catch(() => {
      if (playingClip === source) speak([{ text, lang }]);
    });
    source.start(0, clip.offset, clip.duration);
  } catch {
    playingClip = null;
    speak([{ text, lang }]);
  }
}
function add(text, lang = language(), article) {
  if (prefs.speakTiles) playTile(text, lang);
  message.add(text, lang, article);
  showMessage();
}
let beforeTyping;
sentence.onfocus = () => { beforeTyping = message.parts; };
sentence.oninput = () => {
  stopSpeech();
  message.edit(sentence.value, language(), beforeTyping);
  updateActions();
};
sentence.onblur = () => { beforeTyping = null; };
$('speak').onclick = () => {
  if (speakingMessage) stopSpeech();
  else speak(message.segments, true);
};
$('undo').onclick = () => { stopSpeech(); message.undo(); showMessage(); };
$('clear').onclick = () => { stopSpeech(); message.clear(); showMessage(); };

function updateTile(button, key, original) {
  const [symbol, label] = prefs.tiles[key] || original;
  const icon = document.createElement('span');
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = symbol;
  button.replaceChildren(icon, label);
  button.onclick = () => {
    if (!editing) return add(label, language(), label === original[1] ? original[2] : undefined);
    selectedTile = { button, key, original };
    $('symbol').value = symbol;
    $('label').value = label;
    $('editor').showModal();
  };
}
function renderGrid(container, name, tiles) {
  container.replaceChildren(...tiles.map((tile, i) => {
    const button = document.createElement('button');
    updateTile(button, tileKey(name, i, language()), tile);
    return button;
  }));
}
const nav = document.querySelector('nav');
function navigate(name) {
  topic = name;
  for (const tab of nav.children) tab.setAttribute('aria-pressed', tab.value === topic);
  const category = layout.topics.find(t => t.name === topic);
  $('topic').ariaLabel = category.label;
  renderGrid($('topic'), topic, category.tiles);
}
for (const name of Object.keys(boards)) {
  const tab = document.createElement('button');
  tab.value = name;
  const icon = document.createElement('span');
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = topicIcons[name];
  tab.append(icon, name);
  tab.onclick = () => navigate(name);
  nav.append(tab);
}
function renderStarter() {
  const lang = language();
  layout = starterLayout({}, lang);
  $('core').lang = $('topic').lang = nav.lang = lang;
  for (const [i, tab] of Array.from(nav.children).entries()) tab.lastChild.textContent = layout.topics[i].label;
  renderGrid($('core'), 'Core', layout.core);
  navigate(topic);
  preloadTiles(lang).catch(error => console.warn('Using device speech instead of tile clips:', error));
}
function updateVoiceLabel() {
  const lang = language();
  $('voiceLabel').textContent = isCantonese(lang) ? '廣東話' : `Voice ${lang.split('-')[0].toUpperCase()}`;
  $('voice').title = `Voice & language: ${lang}`;
}
function setEditing(enabled) {
  editing = enabled;
  if (!editing && $('editor').open) $('editor').close();
  $('edit').setAttribute('aria-pressed', editing);
  $('edit').querySelector('span').textContent = editing ? 'Done' : 'Edit';
  $('hint').hidden = !editing;
  document.body.classList.toggle('editing', editing);
}
$('edit').onclick = () => setEditing(!editing);
document.addEventListener('keydown', event => {
  if (editing && event.key === 'Escape' && !event.isComposing) {
    event.preventDefault();
    setEditing(false);
  }
});
document.addEventListener('click', event => {
  if (!editing || event.target.closest('#edit, .grid button, #editor form')) return;
  // Backdrop clicks target the dialog itself, as do clicks on its padding.
  if (event.target === $('editor')) {
    const rect = $('editor').getBoundingClientRect();
    if (event.clientX >= rect.left && event.clientX <= rect.right &&
        event.clientY >= rect.top && event.clientY <= rect.bottom) return;
  }
  setEditing(false);
});
$('reset').onclick = () => {
  [$('symbol').value, $('label').value] = selectedTile.original;
};
$('type').onclick = () => {
  $('words').value = '';
  $('typing').showModal();
};
for (const button of document.querySelectorAll('.cancel')) button.onclick = () => button.closest('dialog').close();
function onSubmit(id, action) {
  $(id).querySelector('form').onsubmit = event => {
    event.preventDefault();
    action();
    $(id).close();
  };
}
for (const input of [$('label'), $('words')]) input.pattern = '.*\\S.*';
onSubmit('typing', () => add($('words').value.trim()));
onSubmit('editor', () => {
  const { button, key, original } = selectedTile;
  prefs.tiles[key] = [$('symbol').value.trim(), $('label').value.trim()];
  updateTile(button, key, original);
  save();
});

function listVoices() {
  const lang = $('language').value || defaultLanguage();
  const voices = (synth?.getVoices() || []).filter(v => matchVoice([v], lang));
  const automatic = matchVoice(voices, lang);
  $('voices').replaceChildren(new Option(automatic ? `Default: ${automatic.name}` : `No ${lang} voice installed`, ''),
    ...voices.map(v => new Option(`${v.name} (${v.lang}) · ${v.localService ? 'device' : 'online'}`, v.voiceURI)));
  if (voices.some(v => v.voiceURI === prefs.voices[lang])) $('voices').value = prefs.voices[lang];
}
function listLanguages(selected) {
  $('languageTitle').textContent = current ? 'Speech language' : 'Board language';
  if (!current) {
    $('language').replaceChildren(...Object.entries(starterLanguages).map(([tag, info]) => new Option(info.title, tag)));
    if (selected && !starterLanguages[selected]) $('language').add(new Option(selected, selected));
    $('language').value = selected || 'en-US';
    listVoices();
    return;
  }
  const tags = new Set((synth?.getVoices() || []).map(v => languageTag(v.lang)).filter(Boolean));
  if (selected) tags.add(selected);
  const names = new Intl.DisplayNames(['en'], { type: 'language' });
  $('language').replaceChildren(new Option(`Automatic (${defaultLanguage()})`, ''),
    ...Array.from(tags).sort().map(tag => new Option(`${names.of(tag)} · ${tag}`, tag)));
  $('language').value = selected;
  listVoices();
}
$('language').onchange = listVoices;
synth?.addEventListener('voiceschanged', () => {
  availableVoices = synth.getVoices();
  voiceByLanguage.clear();
  if ($('settings').open) listLanguages($('language').value);
});
$('voice').onclick = () => {
  listLanguages(prefs.languages[boardKey()] || '');
  $('rate').value = prefs.speechRate;
  $('echo').checked = prefs.speakTiles;
  $('settings').showModal();
};
onSubmit('settings', () => {
  prefs.languages[boardKey()] = $('language').value;
  prefs.voices[language()] = $('voices').value;
  prefs.speechRate = $('rate').value;
  prefs.speakTiles = $('echo').checked;
  voiceByLanguage.clear();
  stopSpeech();
  if (!current) renderStarter();
  updateVoiceLabel();
  save();
});
renderStarter();
updateVoiceLabel();
showMessage();

function activate(cell) {
  if (cell.link) {
    if (!cell.target) return notify('Linked board not included. Import the complete .obz set.');
    historyStack.push(current);
    displayBoard(cell.target);
    return;
  }
  switch (cell.action) {
    case ':home': return $('home').click();
    case ':back': return $('back').click();
    case ':clear': return $('clear').click();
    case ':backspace': return $('undo').click();
    case ':speak': return $('speak').click();
    case undefined: case null: case '':
      if (cell.speech) add(cell.speech, prefs.languages[boardKey()] || cell.lang || language());
      return;
    default: notify('This board command is not supported.');
  }
}
function importedTile(cell) {
  if (!cell) return document.createElement('div');
  const button = document.createElement('button');
  button.dir = 'auto';
  button.style.backgroundColor = cell.background || '';
  button.style.borderColor = cell.border || '';
  if (cell.image) {
    const img = new Image();
    img.alt = '';
    img.onerror = () => img.remove();
    if (typeof cell.image === 'string') img.src = cell.image;
    else {
      img.src = URL.createObjectURL(cell.image);
      pictureUrls.push(img.src);
    }
    button.append(img);
  }
  const label = document.createElement('span');
  label.textContent = cell.label || cell.target?.name || cell.action || (cell.link ? 'Board' : '');
  if (cell.link) label.textContent += ' ↗';
  button.append(label);
  button.disabled = !cell.speech && !cell.link && !cell.action;
  button.onclick = () => activate(cell);
  return button;
}
function displayBoard(board) {
  if (editing) setEditing(false);
  current = board;
  for (const url of pictureUrls) URL.revokeObjectURL(url);
  pictureUrls = [];
  for (const el of [nav, $('edit'), $('core')]) el.hidden = Boolean(board);
  $('links').hidden = !board;
  $('topic').classList.toggle('imported', Boolean(board));
  $('topic').lang = board?.labelLang || board?.lang || 'en';
  $('topic').scrollLeft = 0;
  if (board) {
    $('back').disabled = historyStack.length === 0;
    $('boardName').textContent = board.name;
    $('topic').ariaLabel = board.name;
    $('topic').style.setProperty('--cols', board.columns);
    $('topic').replaceChildren(...board.cells.map(importedTile));
  } else {
    topic = 'Home';
    renderStarter();
  }
  updateVoiceLabel();
}
$('home').onclick = () => { historyStack = []; displayBoard(imported.root); };
$('back').onclick = () => displayBoard(historyStack.pop());
$('library').onclick = () => {
  $('exports').hidden = Boolean(current);
  $('exportBoard').textContent = `${topic} only (.obf)`;
  $('exportStatus').textContent = '';
  $('libraryDialog').showModal();
};
function downloadStarter(category) {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    ctx.font = '96px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    function renderSymbol(symbol) {
      ctx.clearRect(0, 0, 128, 128);
      ctx.fillText(symbol, 64, 64, 120);
      return canvas.toDataURL('image/png');
    }
    const file = exportBoardFile(starterLayout(prefs.tiles, language()), language(), renderSymbol, category);
    const link = document.createElement('a');
    link.download = file.name;
    link.href = URL.createObjectURL(file);
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
    $('exportStatus').textContent = `Prepared ${file.name}`;
  } catch (error) {
    $('exportStatus').textContent = `Could not export. ${error.message}`;
  }
}
$('exportBoard').onclick = () => downloadStarter(topic);
$('exportAll').onclick = () => downloadStarter();
function chooseBoard(useImport) {
  historyStack = [];
  displayBoard(useImport ? imported.root : null);
  prefs.useImport = useImport;
  save();
  $('libraryDialog').close();
}
$('starter').onclick = () => chooseBoard(false);
$('reopen').onclick = () => chooseBoard(true);

function storeFile(file) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('pip-local', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('boards');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('boards', file ? 'readwrite' : 'readonly');
      const store = tx.objectStore('boards');
      const result = file ? store.put(file, 'latest') : store.get('latest');
      tx.oncomplete = () => resolve(result.result);
      tx.onabort = () => reject(tx.error);
      db.close();
    };
  });
}
function remember(file, set) {
  originalFile = file;
  imported = set;
  $('saved').hidden = false;
  $('reopen').textContent = set.root.name;
  if ($('download').href) URL.revokeObjectURL($('download').href);
  $('download').href = URL.createObjectURL(file);
  $('download').download = file.name;
}
$('file').onchange = async () => {
  const file = $('file').files[0];
  if (!file) return;
  $('file').disabled = true;
  $('importStatus').textContent = 'Opening board…';
  try {
    const set = await readBoardFile(file);
    remember(file, set);
    prefs.languages = { starter: prefs.languages.starter };
    $('importStatus').textContent = '';
    chooseBoard(true);
    notify('');
    try { await storeFile(file); } catch { notify('Board open for this session only. Storage unavailable.'); }
  } catch (error) {
    $('importStatus').textContent = `Could not open file. ${error.message}`;
  } finally {
    $('file').disabled = false;
    $('file').value = '';
  }
};
storeFile().then(async file => {
  if (!file) return;
  const set = await readBoardFile(file);
  if (originalFile) return;
  remember(file, set);
  if (prefs.useImport) displayBoard(set.root);
}).catch(() => notify('Could not restore local boards. You can still import a file.'));

let lock;
let requesting = false;
function wakeStatus(text) {
  $('awake').setAttribute('aria-pressed', Boolean(prefs.awake));
  $('wakeStatus').textContent = text;
  $('awake').title = `Keep screen awake: ${text}. ${$('offline').textContent}`;
}
async function updateWakeLock() {
  if (!navigator.wakeLock) {
    $('awake').disabled = true;
    wakeStatus('No lock');
    return;
  }
  if (!prefs.awake) {
    wakeStatus('Awake: off');
    await lock?.release();
    return;
  }
  if (document.hidden || requesting || lock && !lock.released) return;
  requesting = true;
  wakeStatus('Starting…');
  try {
    lock = await navigator.wakeLock.request('screen');
    if (!prefs.awake) return await lock.release();
    wakeStatus('Awake: on');
    lock.addEventListener('release', () => {
      if (prefs.awake && lock.released) wakeStatus('Released');
    });
  } catch {
    wakeStatus('May sleep');
  } finally {
    requesting = false;
  }
}
$('awake').onclick = () => {
  prefs.awake = !prefs.awake;
  save();
  updateWakeLock();
};
document.addEventListener('visibilitychange', updateWakeLock);
updateWakeLock();

function offlineStatus(ready) {
  $('offline').textContent = ready ? 'Offline ✓' : 'Not cached';
  $('offline').ariaLabel = ready ? 'App cached for offline use' : 'Offline cache unavailable';
  wakeStatus($('wakeStatus').textContent);
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload());
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(() => navigator.serviceWorker.ready)
    .then(() => offlineStatus(true)).catch(() => offlineStatus(false));
} else offlineStatus(false);
