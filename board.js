class Message {
  parts = [];
  get text() {
    return this.parts.map(({ text, lang }, i) => {
      const join = i && !(isCantonese(lang) && this.parts[i - 1].lang === lang);
      return join ? ' ' + text : text;
    }).join('');
  }
  get segments() {
    const segments = [];
    for (const part of this.parts) {
      const previous = segments.at(-1);
      if (previous?.lang === part.lang) {
        if (part.article && /^en(-|$)/i.test(part.lang) && /\b(want|need|like|eat|have|get)\s*$/i.test(previous.text)) {
          previous.text += ' ' + part.article;
        }
        if (part.article && /^es(-|$)/i.test(part.lang) && /\b(quiero|necesito|tengo|dame)\s*$/i.test(previous.text)) {
          previous.text += ' ' + part.article;
        }
        previous.text += (isCantonese(part.lang) ? '' : ' ') + part.text;
      } else segments.push({ text: part.text, lang: part.lang });
    }
    return segments;
  }
  add(text, lang = 'en-US', article) {
    if (text.trim()) this.parts.push({ text: text.trim(), lang, article });
  }
  edit(value, lang, original = this.parts) {
    // Keep unchanged tiles' language and pronunciation on either side of the edit.
    let text = value.trim();
    let start = 0;
    let end = original.length;
    while (start < end) {
      const part = original[start];
      if (!text.startsWith(part.text)) break;
      const rest = text.slice(part.text.length);
      if (rest && !rest.startsWith(' ') && !isCantonese(part.lang)) break;
      text = rest.trimStart();
      start++;
    }
    while (end > start) {
      const part = original[end - 1];
      if (!text.endsWith(part.text)) break;
      const rest = text.slice(0, -part.text.length);
      if (rest && !rest.endsWith(' ') && !isCantonese(part.lang)) break;
      text = rest.trimEnd();
      end--;
    }
    this.parts = original.slice(0, start);
    this.add(text, lang);
    this.parts.push(...original.slice(end));
  }
  undo() { this.parts.pop(); }
  clear() { this.parts = []; }
}

const core = [
  ['👧🏻', 'I'], ['🤲', 'want'], ['🫵', 'you'], ['➕', 'more'], ['🛑', 'stop'], ['🆘', 'help'], ['✅', 'all done']
];

const boards = {
  Home: [
    ['👍', 'yes'], ['👎', 'no'], ['👋', 'hello'], ['🙏', 'please'], ['💝', 'thank you'], ['🫶', 'I love you'],
    ['🫵', 'you'], ['❤️', 'like'], ['🚫', 'don’t like'], ['👉', 'that'], ['🔁', 'again'], ['⏳', 'wait']
  ],
  Needs: [
    ['🚽', 'bathroom'], ['🫗', 'a drink'], ['🍽️', 'food'], ['🛋️', 'a break'], ['🤫', 'quiet'], ['🫂', 'a hug'],
    ['🤕', 'it hurts'], ['😴', 'sleep'], ['🧥', 'my coat'], ['🧸', 'my toy'], ['↔️', 'space'], ['💬', 'to talk']
  ],
  Food: [
    ['💧', 'water'], ['🥛', 'milk'], ['🧃', 'juice'], ['🍎', 'apple', 'an'], ['🍌', 'banana', 'a'], ['🍓', 'berries'],
    ['🍞', 'bread'], ['🍚', 'rice'], ['🍝', 'pasta'], ['🍗', 'chicken'], ['🍊', 'orange', 'an'], ['🍪', 'cookie', 'a']
  ],
  Feelings: [
    ['💭', 'feel'], ['😊', 'happy'], ['😢', 'sad'], ['😡', 'angry'], ['😨', 'scared'], ['🥱', 'tired'],
    ['🤩', 'excited'], ['😟', 'worried'], ['😌', 'calm'], ['😕', 'confused'], ['🤒', 'sick'], ['🥰', 'loved']
  ],
  Activities: [
    ['🎵', 'music'], ['🧩', 'to play'], ['📚', 'to read'], ['🖍️', 'to draw'], ['📺', 'to watch TV'], ['💃', 'to dance'],
    ['🧱', 'to build'], ['⚽', 'soccer'], ['🎮', 'a game'], ['🚶', 'a walk'], ['🫧', 'bubbles'], ['🏊', 'to swim']
  ],
  Places: [
    ['🚶', 'to go'], ['🏠', 'home'], ['🏫', 'to school'], ['🏊', 'to the swimming pool'], ['🛝', 'to the playground'], ['🌤️', 'outside'],
    ['🚗', 'to the car'], ['🏪', 'to the store'], ['📚', 'to the library'], ['🏖️', 'to the beach'], ['🛏️', 'to bed'], ['🏥', 'to the doctor']
  ],
  Social: [
    ['👵🏻', 'Grandma'], ['👴🏻', 'Grandpa'], ['👩🏻', 'Mom'], ['👨🏻', 'Dad'], ['🧒🏻', 'friend'], ['👩🏻‍🏫', 'teacher'],
    ['🙏', 'please'], ['💝', 'thank you']
  ],
  Animals: [
    ['🐶', 'dog', 'a'], ['🐱', 'cat', 'a'], ['🐮', 'cow', 'a'],
    ['🐴', 'horse', 'a'], ['🐬', 'dolphin', 'a'], ['🐢', 'turtle', 'a'],
    ['🦕', 'dinosaur', 'a'], ['🐷', 'pig', 'a'], ['🦈', 'shark', 'a'],
    ['🐔', 'chicken', 'a'], ['🦆', 'duck', 'a'], ['🪿', 'goose', 'a']
  ]
};

const topicIcons = { Home: '🏠', Needs: '🙋🏻‍♀️', Food: '🍎', Feelings: '😊', Activities: '⚽', Places: '🗺️', Social: '👋', Animals: '🐾' };

const starterLanguages = {
  'en-US': { title: 'English', voice: 'Zoe (Premium)' },
  'zh-HK': { title: '廣東話 · Cantonese', voice: 'Sinji',
    Core: ['我', '想要', '你', '仲要', '停', '幫我', '完喇'],
    Home: ['主頁', '係', '唔係', '你好', '唔該', '多謝', '我愛你', '你', '鍾意', '唔鍾意', '嗰個', '再嚟', '等陣'],
    Needs: ['需要', '去廁所', '飲嘢', '食嘢', '休息吓', '靜啲', '攬攬', '好痛', '瞓覺', '我件褸', '我嘅玩具', '多啲空間', '講嘢'],
    Food: ['飲食', '水', '牛奶', '果汁', '蘋果', '香蕉', '雜莓', '麵包', '飯', '意粉', '雞肉', '橙', '餅乾'],
    Feelings: ['感受', '覺得', '開心', '唔開心', '嬲', '驚', '攰', '興奮', '擔心', '平靜', '唔明', '唔舒服', '有人錫我'],
    Activities: ['活動', '音樂', '玩', '睇書', '畫畫', '睇電視', '跳舞', '砌積木', '踢波', '玩遊戲', '散步', '吹泡泡', '游水'],
    Places: ['地方', '去', '屋企', '學校', '泳池', '遊樂場', '出面', '架車', '舖頭', '圖書館', '沙灘', '張床', '診所'],
    Social: ['人物', '嫲嫲', '爺爺', '媽咪', '爹哋', '朋友', '老師', '唔該', '多謝'],
    Animals: ['動物', '狗仔', '貓仔', '牛', '馬', '海豚', '烏龜', '恐龍', '豬仔', '鯊魚', '雞', '鴨', '鵝']
  },
  'es-MX': { title: 'Español · Spanish', voice: 'Mónica',
    Core: ['yo', 'quiero', 'tú', 'más', 'para', 'ayuda', 'ya terminé'],
    Home: ['Inicio', 'sí', 'no', 'hola', 'por favor', 'gracias', 'te quiero', 'tú', 'me gusta', 'no me gusta', 'eso', 'otra vez', 'espera'],
    Needs: ['Necesito', 'ir al baño', 'tomar algo', 'comida', 'descansar', 'silencio', 'un abrazo', 'me duele', 'dormir', 'mi abrigo', 'mi juguete', 'espacio', 'hablar'],
    Food: ['Comida', 'agua', 'leche', 'jugo', 'manzana', 'plátano', 'frutos rojos', 'pan', 'arroz', 'pasta', 'pollo', 'naranja', 'galleta'],
    Feelings: ['Emociones', 'me siento', 'feliz', 'triste', 'enojada', 'asustada', 'cansada', 'emocionada', 'preocupada', 'tranquila', 'confundida', 'enferma', 'querida'],
    Activities: ['Actividades', 'música', 'jugar', 'leer', 'dibujar', 'ver la tele', 'bailar', 'construir', 'fútbol', 'un juego', 'pasear', 'burbujas', 'nadar'],
    Places: ['Lugares', 'ir', 'a casa', 'a la escuela', 'a la alberca', 'al parque', 'afuera', 'al coche', 'a la tienda', 'a la biblioteca', 'a la playa', 'a la cama', 'al médico'],
    Social: ['Personas', 'abuela', 'abuelo', 'mamá', 'papá', 'amigo', 'maestra', 'por favor', 'gracias'],
    Animals: ['Animales', 'perro', 'gato', 'vaca', 'caballo', 'delfín', 'tortuga', 'dinosaurio', 'cerdo', 'tiburón', 'gallina', 'pato', 'ganso']
  }
};
const spanishArticles = { manzana: 'una', plátano: 'un', naranja: 'una', galleta: 'una', perro: 'un', gato: 'un', vaca: 'una', caballo: 'un', delfín: 'un', tortuga: 'una', dinosaurio: 'un', cerdo: 'un', tiburón: 'un', gallina: 'una', pato: 'un', ganso: 'un' };

function isCantonese(lang) {
  return /^(yue(?:-|$)|zh-(?:Hant-)?HK(?:-|$))/i.test(lang.replaceAll('_', '-'));
}
function starterLocale(lang) {
  if (isCantonese(lang)) return 'zh-HK';
  return /^es(-|$)/i.test(lang) ? 'es-MX' : 'en-US';
}
function tileKey(name, index, lang = 'en-US') {
  // Preserve edits made before “you” was inserted into the core row.
  const slot = name === 'Core' ? [0, 1, 6, 2, 3, 4, 5][index] : index;
  const locale = starterLocale(lang);
  return `${locale === 'en-US' ? '' : locale + ':'}${name}:${slot}`;
}

function starterLayout(edits, lang = 'en-US') {
  const locale = starterLocale(lang);
  const words = starterLanguages[locale];
  const resolve = (name, tiles) => tiles.map((tile, i) => {
    const saved = edits[tileKey(name, i, locale)];
    if (saved || locale === 'en-US') return saved || tile;
    const label = words[name][name === 'Core' ? i : i + 1];
    return [tile[0], label, spanishArticles[label]];
  });
  return {
    core: resolve('Core', core),
    topics: Object.entries(boards).map(([name, tiles]) => ({ name, label: words[name]?.[0] || name, icon: topicIcons[name], tiles: resolve(name, tiles) }))
  };
}

function matchVoice(voices, lang, preferred) {
  const tag = lang.toLowerCase();
  const matches = voices.filter(v => isCantonese(lang) || isCantonese(v.lang)
    ? isCantonese(lang) && isCantonese(v.lang)
    : v.lang.toLowerCase().split(/[-_]/)[0] === tag.split('-')[0]);
  const exact = matches.filter(v => v.lang.toLowerCase().replaceAll('_', '-') === tag);
  const chosen = preferred && matches.find(v => v.voiceURI === preferred);
  const zoe = (tag === 'en-us' || tag === 'en') &&
    (matches.find(v => v.name === 'Zoe (Premium)') || matches.find(v => v.name === 'Zoe'));
  const named = matches.find(v => v.name === starterLanguages[lang]?.voice && v.name);
  return chosen || named || zoe || exact.find(v => v.localService) ||
    exact[0] || matches.find(v => v.localService) || matches[0];
}

function speechText(text, lang) {
  // Some voices announce an isolated uppercase letter as “capital I”.
  return text === 'I' && /^en(-|$)/i.test(lang) ? 'eye' : text;
}

function clipRange(samples, rate) {
  const audible = sample => Math.abs(sample) > 0.003;
  const first = samples.findIndex(audible);
  if (first < 0) return null;
  const start = Math.max(0, first - Math.round(rate * 0.01));
  const end = Math.min(samples.length, samples.findLastIndex(audible) + 1 + Math.round(rate * 0.03));
  return { offset: start / rate, duration: (end - start) / rate };
}

if (typeof module !== 'undefined') module.exports = { Message, core, boards, starterLayout, starterLanguages, matchVoice, speechText, clipRange };
