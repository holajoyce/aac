'use strict';

function languageTag(value) {
  if (typeof value !== 'string' || !value.trim()) return '';
  try {
    return Intl.getCanonicalLocales(value.trim().replaceAll('_', '-'))[0];
  } catch {
    return '';
  }
}

function picture(image, files, paths) {
  const data = image.data;
  if (typeof data === 'string' && /^data:image\/(png|jpeg|gif|webp|svg\+xml)[;,]/i.test(data)) return data;
  const path = image.path || paths.images?.[image.id];
  if (typeof path !== 'string' || !Object.hasOwn(files, path)) return null;
  const types = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', gif: 'gif', webp: 'webp', svg: 'svg+xml' };
  const type = types[path.split('.').pop().toLowerCase()];
  if (!type && !/^image\/(png|jpeg|gif|webp|svg\+xml)$/i.test(image.content_type)) return null;
  return new Blob([files[path]], { type: type ? `image/${type}` : image.content_type });
}

function parseBoard(data, files, paths) {
  const { grid, buttons } = data || {};
  if (!Array.isArray(buttons) || !Array.isArray(grid?.order) || !grid.order.length ||
      !Number.isInteger(grid.columns) || grid.columns < 1 || grid.order.length * grid.columns > 2500 ||
      (grid.rows != null && grid.rows !== grid.order.length) ||
      grid.order.some(row => !Array.isArray(row) || row.length !== grid.columns)) {
    throw new Error('Invalid board grid or buttons.');
  }
  const images = new Map((data.images || []).map(image => [String(image.id), picture(image, files, paths)]));
  const byId = new Map(buttons.map(b => [String(b.id), b]));
  const cells = grid.order.flat().map(id => {
    if (id == null) return null;
    const b = byId.get(String(id));
    if (!b) throw new Error(`Missing button ${id}.`);
    if (b.hidden) return null;
    const label = String(b.label || b.vocalization || '').trim();
    return {
      label, speech: String(b.vocalization || label).trim(),
      image: images.get(String(b.image_id)), background: b.background_color, border: b.border_color,
      link: b.load_board, action: b.action || b.actions?.[0],
      lang: languageTag(b.vocalization_locale || b.locale)
    };
  });
  const fallback = languageTag(data.locale) || languageTag(data.default_locale);
  return {
    id: data.id, name: String(data.name || 'My board'), columns: grid.columns, cells,
    lang: languageTag(data.vocalization_locale) || fallback || languageTag(data.label_locale),
    labelLang: languageTag(data.label_locale) || fallback
  };
}

async function readBoardFile(file) {
  if (file.size > 50 * 1024 * 1024) throw new Error('Choose a board file under 50 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const decode = data => JSON.parse(new TextDecoder().decode(data));
  let files, rootPath, paths = {};
  if (/\.obz$/i.test(file.name) || bytes[0] === 80 && bytes[1] === 75) {
    const zip = typeof module !== 'undefined' ? require('fflate') : fflate;
    let size = 0;
    files = zip.unzipSync(bytes, { filter(entry) {
      if (!/\.(obf|json|png|jpe?g|gif|webp|svg)$/i.test(entry.name)) return false;
      size += entry.originalSize;
      if (size > 100 * 1024 * 1024) throw new Error('Expanded board set exceeds 100 MB.');
      return true;
    } });
    if (!files['manifest.json']) throw new Error('Missing OBZ manifest.');
    const manifest = decode(files['manifest.json']);
    paths = manifest.paths || {};
    rootPath = manifest.root;
    if (!files[rootPath]) throw new Error('Missing root board in the archive.');
  } else {
    rootPath = 'root.obf';
    files = { [rootPath]: bytes };
  }
  const byPath = new Map();
  const byId = new Map();
  for (const path of new Set([rootPath, ...Object.values(paths.boards || {}), ...Object.keys(files).filter(p => /\.obf$/i.test(p))])) {
    if (!files[path]) continue;
    const board = parseBoard(decode(files[path]), files, paths);
    byPath.set(path, board);
    if (board.id != null) byId.set(String(board.id), board);
  }
  for (const board of byPath.values()) {
    for (const cell of board.cells) {
      if (!cell?.link) continue;
      const { path, id } = cell.link;
      cell.target = byPath.get(path) || byPath.get(paths.boards?.[id]) || byId.get(String(id));
    }
  }
  return { root: byPath.get(rootPath) };
}

function exportBoardFile({ core, topics }, locale, renderSymbol, topic) {
  const format = 'open-board-0.1';
  const license = { type: 'private' };
  const paths = { boards: {}, images: {}, sounds: {} };
  const files = {};
  const symbols = new Map();
  const boardId = name => `pip-${name.toLowerCase()}`;
  for (const { name } of topics) paths.boards[boardId(name)] = `boards/${boardId(name)}.obf`;

  function imageFor(symbol) {
    if (symbols.has(symbol)) return symbols.get(symbol);
    const id = `img-${symbols.size + 1}`;
    const image = { id, width: 128, height: 128, content_type: 'image/png', license };
    const data = renderSymbol(symbol);
    if (topic) image.data = data;
    else {
      image.path = paths.images[id] = `images/${id}.png`;
      files[image.path] = Uint8Array.from(atob(data.split(',')[1]), c => c.charCodeAt(0));
    }
    symbols.set(symbol, image);
    return image;
  }

  function makeBoard({ name, label, tiles }) {
    const buttons = [];
    const images = new Set();
    function button([symbol, label], background_color, load_board) {
      const id = buttons.length + 1;
      const entry = { id, label, background_color, border_color: 'rgb(203,215,209)' };
      if (load_board) entry.load_board = load_board;
      else entry.vocalization = label;
      if (symbol) {
        const image = imageFor(symbol);
        images.add(image);
        entry.image_id = image.id;
      }
      buttons.push(entry);
      return id;
    }
    const columns = topic ? core.length : Math.max(core.length, topics.length);
    const order = [];
    function row(ids) {
      order.push(ids.concat(Array(columns - ids.length).fill(null)));
    }
    const blue = 'rgb(220,237,255)', yellow = 'rgb(255,237,192)', red = 'rgb(255,222,219)';
    const colors = [blue, yellow, blue, yellow, red, red, 'rgb(215,241,223)'];
    row(core.map((tile, i) => button(tile, colors[i])));
    if (!topic) {
      // Keep navigation in the same columns on every board, without self-links.
      row(topics.map(target => {
        if (target.name === name) return null;
        const id = boardId(target.name);
        return button([target.icon, target.label], 'rgb(230,236,232)', { id, name: target.label, path: paths.boards[id] });
      }));
    }
    for (let i = 0; i < tiles.length; i += 6) {
      row(tiles.slice(i, i + 6).map(tile => button(tile, 'rgb(255,255,255)')));
    }
    return {
      format, id: boardId(name), name: label, locale, license, buttons, images: [...images], sounds: [],
      grid: { rows: order.length, columns, order }
    };
  }

  if (topic) {
    const board = makeBoard(topics.find(t => t.name === topic));
    return new File([JSON.stringify(board)], `${board.id}.obf`, { type: 'application/json' });
  }
  const zip = typeof module !== 'undefined' ? require('fflate') : fflate;
  const json = value => zip.strToU8(JSON.stringify(value));
  for (const t of topics) files[paths.boards[boardId(t.name)]] = json(makeBoard(t));
  files['manifest.json'] = json({ format, root: paths.boards[boardId('Home')], paths });
  return new File([zip.zipSync(files, { level: 1 })], 'pip.obz', { type: 'application/zip' });
}

if (typeof module !== 'undefined') module.exports = { readBoardFile, exportBoardFile };
