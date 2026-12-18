// Optional Mac-only preview pack. Device voice recordings stay in the local build.
const { execFileSync } = require('node:child_process');
const { existsSync, mkdtempSync, writeFileSync, renameSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { starterLayout, starterLanguages, speechText } = require('./board.js');

const lang = process.argv[2] || 'en-US';
const { voice } = starterLanguages[lang];
const file = lang === 'en-US' ? 'tiles' : `tiles-${lang}`;
const layout = starterLayout({}, lang);
const dir = mkdtempSync(join(tmpdir(), 'pip-audio-'));
const source = join(dir, 'word.aiff');
const previous = existsSync(`dist/${file}.json`) ? require(`./dist/${file}.json`) : {};
const clips = {};
for (const [, text] of [...layout.core, ...layout.topics.flatMap(t => t.tiles)]) {
  if (clips[text]) continue;
  if (previous.voice === voice && Object.hasOwn(previous.clips, text)) {
    clips[text] = previous.clips[text];
    continue;
  }
  execFileSync('say', ['-v', voice, '-r', '225', '-o', source, speechText(text, lang)]);
  const audio = execFileSync('ffmpeg', ['-loglevel', 'error', '-i', source, '-ac', '1', '-ar', '22050',
    '-codec:a', 'libmp3lame', '-b:a', '48k', '-f', 'mp3', 'pipe:1']);
  if (!audio.length) throw new Error(`No audio generated for ${text}`);
  clips[text] = audio.toString('base64');
}
writeFileSync(`dist/${file}.tmp`, JSON.stringify({ voice, clips }));
renameSync(`dist/${file}.tmp`, `dist/${file}.json`);
console.log(`Prepared ${Object.keys(clips).length} local clips.`);
