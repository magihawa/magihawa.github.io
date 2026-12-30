import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const IMGS = path.join(process.cwd(), 'imgs');

async function main() {
  let files;
  try {
    files = await fs.readdir(IMGS);
  } catch {
    console.error('Папка imgs/ не найдена');
    process.exit(1);
  }

  const nums = files
    .map(f => /^photo(\d+)\.(jpe?g|png)$/i.exec(f))
    .filter(Boolean)
    .map(m => parseInt(m[1], 10))
    .sort((a, b) => a - b);

  if (!nums.length) {
    console.log('В imgs/ нет photoN.jpg');
    return;
  }

  console.log(`Найдено фото: ${nums.length} (photo${nums[0]} … photo${nums[nums.length - 1]})`);

  for (const n of nums) {
    const src = path.join(IMGS, `photo${n}.jpg`);
    try {
      await fs.access(src);
    } catch {
      console.warn(`нет ${src}, пропуск`);
      continue;
    }

    const img = sharp(src, { failOn: 'none' }).rotate();

    await img.clone().resize({ width: 400, withoutEnlargement: true })
      .jpeg({ quality: 80, mozjpeg: true })
      .toFile(path.join(IMGS, `photo${n}-400.jpg`));

    await img.clone().resize({ width: 800, withoutEnlargement: true })
      .jpeg({ quality: 82, mozjpeg: true })
      .toFile(path.join(IMGS, `photo${n}-800.jpg`));

    await img.clone().webp({ quality: 82 })
      .toFile(path.join(IMGS, `photo${n}.webp`));

    await img.clone().resize({ width: 400, withoutEnlargement: true })
      .webp({ quality: 78 })
      .toFile(path.join(IMGS, `photo${n}-400.webp`));

    await img.clone().resize({ width: 800, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(path.join(IMGS, `photo${n}-800.webp`));

    console.log(`✓ photo${n}: 400/800 jpg + webp`);
  }

  console.log('\nГотово.');
}

main().catch(err => {
  console.error('Ошибка:', err);
  process.exit(1);
});