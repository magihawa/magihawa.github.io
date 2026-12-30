import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import exifReader from 'exif-reader';

const ROOT      = process.cwd();
const INCOMING  = path.join(ROOT, 'incoming');
const IMGS      = path.join(ROOT, 'imgs');
const META_FILE = path.join(ROOT, 'meta.json');
const JSON_FILE = path.join(ROOT, 'gallery.json');
const HASH_FILE = path.join(ROOT, '.gallery-hashes.json');

const EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.tif', '.tiff']);
const WATCH = process.argv.includes('--watch');

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;
const OG_QUALITY = 82;

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); }
  catch { return fallback; }
}

async function writeJson(file, data) {
  await fs.writeFile(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

async function sha1File(file) {
  const buf = await fs.readFile(file);
  return crypto.createHash('sha1').update(buf).digest('hex');
}

async function getExifDate(file) {
  try {
    const meta = await sharp(file).metadata();
    if (meta.exif) {
      const exif = exifReader(meta.exif);
      const d = exif?.Photo?.DateTimeOriginal || exif?.Image?.DateTime;
      if (d) return new Date(d);
    }
  } catch {}
  return null;
}

async function listIncoming() {
  try {
    const entries = await fs.readdir(INCOMING, { withFileTypes: true });
    return entries
      .filter(e => e.isFile() && EXTS.has(path.extname(e.name).toLowerCase()))
      .map(e => path.join(INCOMING, e.name));
  } catch { return []; }
}

async function nextIndex() {
  try {
    const files = await fs.readdir(IMGS);
    const nums = files
      .map(f => /^photo(\d+)\.(jpe?g|png|webp)$/i.exec(f))
      .filter(Boolean)
      .map(m => parseInt(m[1], 10));
    return (nums.length ? Math.max(...nums) : 0) + 1;
  } catch { return 1; }
}

async function processFile(src, n) {
  const base = `photo${n}`;
  const outJpg = path.join(IMGS, `${base}.jpg`);

  const img = sharp(src, { failOn: 'none' }).rotate();
  const meta = await img.metadata();

  await img.clone().jpeg({ quality: 88, mozjpeg: true }).toFile(outJpg);
  await img.clone().resize({ width: 400, withoutEnlargement: true }).jpeg({ quality: 80, mozjpeg: true }).toFile(path.join(IMGS, `${base}-400.jpg`));
  await img.clone().resize({ width: 800, withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toFile(path.join(IMGS, `${base}-800.jpg`));
  await img.clone().webp({ quality: 82 }).toFile(path.join(IMGS, `${base}.webp`));
  await img.clone().resize({ width: 400, withoutEnlargement: true }).webp({ quality: 78 }).toFile(path.join(IMGS, `${base}-400.webp`));
  await img.clone().resize({ width: 800, withoutEnlargement: true }).webp({ quality: 80 }).toFile(path.join(IMGS, `${base}-800.webp`));

  return { base, width: meta.width, height: meta.height };
}

async function buildOgCover(srcFile) {
  const out = path.join(IMGS, 'og-cover.jpg');
  try {
    await sharp(srcFile, { failOn: 'none' })
      .rotate()
      .resize({
        width: OG_WIDTH,
        height: OG_HEIGHT,
        fit: 'contain',
        background: { r: 20, g: 23, b: 28, alpha: 1 }
      })
      .jpeg({ quality: OG_QUALITY, mozjpeg: true })
      .toFile(out);
    console.log(`✓ og-cover.jpg (${OG_WIDTH}×${OG_HEIGHT})`);
    return true;
  } catch (e) {
    console.warn('Не удалось собрать og-cover:', e.message);
    return false;
  }
}

async function refreshOgCover() {
  const gallery = await readJson(JSON_FILE, []);
  if (!gallery.length) return;

  const sorted = gallery.slice().sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999));
  const first = sorted[0];

  const candidates = [
    first.src,
    first.base ? `${first.base}.jpg` : null,
    first.base ? `${first.base}.webp` : null
  ].filter(Boolean);

  for (const c of candidates) {
    try {
      await fs.access(path.join(ROOT, c));
      await buildOgCover(path.join(ROOT, c));
      return;
    } catch {}
  }
  console.warn('og-cover: не найден исходник для первого фото');
}

async function build() {
  await fs.mkdir(IMGS, { recursive: true });
  await fs.mkdir(INCOMING, { recursive: true });

  const incoming = await listIncoming();
  if (!incoming.length) {
    console.log('incoming/ пуст — нечего обрабатывать.');
    await refreshOgCover();
    return;
  }

  const withDate = await Promise.all(incoming.map(async f => ({
    file: f,
    date: (await getExifDate(f)) || (await fs.stat(f)).mtime
  })));
  withDate.sort((a, b) => a.date - b.date);

  let n = await nextIndex();
  const meta = await readJson(META_FILE, {});
  const gallery = await readJson(JSON_FILE, []);
  const hashes = await readJson(HASH_FILE, {});

  const existingTitles = new Map();
  gallery.forEach((g, idx) => {
    const t = (g.title || '').trim().toLowerCase();
    if (t) existingTitles.set(t, g.base || `#${idx}`);
  });

  const seenHashes = new Map(Object.entries(hashes));

  let added = 0, skippedHash = 0, skippedTitle = 0;

  for (const { file, date } of withDate) {
    const originalName = path.basename(file);
    const userMeta = meta[originalName] || {};

    const hash = await sha1File(file);
    if (seenHashes.has(hash)) {
      console.warn(`↷ ${originalName}: дубль по содержимому (уже ${seenHashes.get(hash)}), пропуск`);
      skippedHash++;
      continue;
    }

    const title = (userMeta.title || `Фото ${n}`).trim();
    const titleKey = title.toLowerCase();
    if (existingTitles.has(titleKey)) {
      console.warn(`↷ ${originalName}: название «${title}» уже есть в gallery.json (${existingTitles.get(titleKey)}), пропуск`);
      skippedTitle++;
      continue;
    }

    const info = await processFile(file, n);

    const entry = {
      src: `imgs/photo${n}.jpg`,
      base: `imgs/photo${n}`,
      title,
      year: userMeta.year || String(date.getFullYear()),
      description: userMeta.description || '',
      category: userMeta.category || '',
      series: userMeta.series || '',
      tech: userMeta.tech || '',
      order: typeof userMeta.order === 'number' ? userMeta.order : n
    };

    const idx = gallery.findIndex(g => g.base === entry.base);
    if (idx >= 0) gallery[idx] = entry; else gallery.push(entry);

    seenHashes.set(hash, entry.base);
    hashes[hash] = entry.base;
    existingTitles.set(titleKey, entry.base);

    console.log(`✓ ${originalName} → photo${n}.jpg (${info.width}×${info.height}) · «${title}»`);
    n++;
    added++;
  }

  gallery.sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999));

  await writeJson(JSON_FILE, gallery);
  await writeJson(HASH_FILE, hashes);

  console.log(`\nИтого: добавлено ${added}, дублей по хэшу ${skippedHash}, дублей по названию ${skippedTitle}. Всего в gallery.json: ${gallery.length}`);

  await refreshOgCover();
}

async function cleanIncoming() {
  const done = path.join(INCOMING, '_processed');
  await fs.mkdir(done, { recursive: true });
  const files = await listIncoming();
  for (const f of files) {
    await fs.rename(f, path.join(done, path.basename(f)));
  }
}

build().then(async () => {
  await cleanIncoming();
  if (WATCH) {
    console.log('\nСлежу за incoming/ … Ctrl+C для выхода');
    const { watch } = await import('node:fs');
    watch(INCOMING, { persistent: true }, async (ev, name) => {
      if (name && EXTS.has(path.extname(name).toLowerCase())) {
        await new Promise(r => setTimeout(r, 400));
        await build();
        await cleanIncoming();
      }
    });
  }
}).catch(err => {
  console.error('Ошибка:', err);
  process.exit(1);
});