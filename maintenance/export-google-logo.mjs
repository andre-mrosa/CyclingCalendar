import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import { brandSVG } from '../app/lib/brand.js';

const output = new URL('../exports/google-logo/', import.meta.url);
await mkdir(output, { recursive: true });
const logo = brandSVG();
for (const name of ['cycling-calendar-google', 'cycling-calendar-symbol-transparent', 'cycling-calendar-logo']) {
    await writeFile(new URL(`${name}.svg`, output), logo);
    await writeFile(new URL(`${name}.png`, output), await sharp(Buffer.from(logo)).resize(512,512).png().toBuffer());
}
