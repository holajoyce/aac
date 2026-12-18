const test = require('node:test');
const assert = require('node:assert/strict');
const { zipSync, unzipSync, strToU8, strFromU8 } = require('fflate');
const { starterLayout, boards } = require('./board.js');
const { readBoardFile, exportBoardFile } = require('./obf.js');

const board = {
  format: 'open-board-0.1', id: 'one', name: 'Hola', locale: 'es_MX',
  grid: { rows: 1, columns: 3, order: [[2, null, '1']] },
  buttons: [{ id: 1, label: 'agua', vocalization: 'quiero agua', image_id: 'i' }, { id: '2', label: 'sí' }],
  images: [{ id: 'i', url: 'https://example.invalid/photo.png' }]
};
const json = data => strToU8(JSON.stringify(data));
const obf = data => new File([json(data)], 'board.obf');

test('OBF preserves grid order, blanks, locale and spoken text without external images', async () => {
  const { root } = await readBoardFile(obf(board));
  assert.equal(root.lang, 'es-MX');
  assert.deepEqual(root.cells.map(c => c?.label), ['sí', undefined, 'agua']);
  assert.equal(root.cells[2].speech, 'quiero agua');
  assert.ok(!root.cells[2].image);
});

test('OBZ uses manifest paths for images and links, including path-only returns', async () => {
  const manifest = { root: 'a.obf', paths: { boards: { two: 'sub/b.obf' }, images: { i: 'water.png' } } };
  const file = new File([zipSync({
    'manifest.json': json(manifest),
    'a.obf': json({ ...board, buttons: [board.buttons[0], { id: 2, load_board: { id: 'two' } }] }),
    'sub/b.obf': json({ ...board, id: 'two', vocalization_locale: 'zh-HK', buttons: [board.buttons[0], { id: 2, load_board: { path: 'a.obf' } }] }),
    'water.png': new Uint8Array([1, 2, 3])
  })], 'set.obz');
  const { root } = await readBoardFile(file);
  assert.equal(root.cells[2].image.type, 'image/png');
  const next = root.cells[0].target;
  assert.equal(next.lang, 'zh-HK');
  assert.equal(next.cells[0].target, root);
});

const icon = symbol => `data:image/png;base64,${Buffer.from(symbol).toString('base64')}`;

test('single export keeps core slots, custom symbols, language and partial rows without broken links', async () => {
  const layout = starterLayout({ 'Core:1': ['🤲', 'quiero'], 'Social:6': ['🌟', 'por favor'], 'Social:7': ['', 'gracias'] });
  const file = exportBoardFile(layout, 'es-MX', icon, 'Social');
  assert.equal(file.name, 'pip-social.obf');
  const data = JSON.parse(await file.text());
  assert.equal(data.format, 'open-board-0.1');
  assert.equal(data.buttons.length, 15);
  assert.ok(data.buttons.every(b => !b.load_board));
  assert.ok(data.grid.order.every(row => row.length === 7));
  assert.deepEqual(data.grid.order.at(-1).slice(2), Array(5).fill(null));
  const { root } = await readBoardFile(file);
  assert.equal(root.lang, 'es-MX');
  assert.deepEqual(root.cells.slice(0, 3).map(c => c.label), ['I', 'quiero', 'you']);
  assert.equal(root.cells[0].background, root.cells[2].background);
  assert.equal(root.cells[1].background, root.cells[3].background);
  const [please, thanks] = root.cells.slice(-7);
  assert.equal(please.speech, 'por favor');
  assert.equal(please.image, icon('🌟'));
  assert.equal(thanks.label, 'gracias');
  assert.ok(!thanks.image);
});

test('set export links every category, embeds shared images and returns to Home', async () => {
  const file = exportBoardFile(starterLayout({ 'Food:0': ['💧', 'cold water'] }), 'en-US', icon);
  assert.equal(file.name, 'pip.obz');
  const files = unzipSync(new Uint8Array(await file.arrayBuffer()));
  const manifest = JSON.parse(strFromU8(files['manifest.json']));
  assert.equal(manifest.format, 'open-board-0.1');
  assert.equal(Object.keys(manifest.paths.boards).length, Object.keys(boards).length);
  assert.ok(files[manifest.root]);
  const { root } = await readBoardFile(file);
  const links = root.cells.filter(c => c?.link);
  assert.deepEqual(links.map(c => c.target.name), Object.keys(boards).slice(1));
  for (const { target } of links) {
    assert.equal(target.cells.find(c => c?.link && c.label === 'Home').target, root);
    assert.ok(target.cells.filter(c => c?.link).every(c => c.target));
  }
  const food = links.find(c => c.label === 'Food').target;
  assert.equal(await food.cells.find(c => c?.speech === 'cold water').image.text(), '💧');
});

test('reject incomplete boards, dangling grid references and empty archives', async () => {
  await assert.rejects(readBoardFile(obf({})), /board/i);
  await assert.rejects(readBoardFile(obf({ ...board, buttons: [] })), /button/i);
  await assert.rejects(readBoardFile(new File([zipSync({})], 'empty.obz')), /manifest/i);
});
