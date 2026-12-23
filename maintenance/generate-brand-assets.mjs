import sharp from 'sharp';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { brandSVG, maskableSVG } from '../app/lib/brand.js';
const target = path => fileURLToPath(new URL('../' + path, import.meta.url));
const source = Buffer.from(brandSVG());
const raster = size => sharp(source).resize(size,size);
for (const name of ['logo.svg', 'brand.svg', 'brand-final.svg', 'logo-symbol.svg']) await writeFile(target('public/' + name), brandSVG());
for (const [path, size] of [
 ['public/brand-final.png',512], ['public/logo-google.png',512],
 ['app/icon.png',192],
 ['public/icon-192x192.png',192], ['public/icon-512x512.png',512],
 ['public/logo.jpg',512], ['public/icon.jpg',192],
 ['public/icon-192x192.jpg',192], ['public/icon-512x512.jpg',512],
]) {
 const output = path.endsWith('.png') ? raster(size) : raster(size).flatten({ background:'#fff' });
 await output.toFile(target(path));
}
const maskable = await sharp(Buffer.from(maskableSVG())).resize(512,512).png().toBuffer();
for (const path of ['public/brand-maskable.png','app/apple-icon.png']) await writeFile(target(path),maskable);
const sizes = [16, 32, 48, 64];
const images = await Promise.all(sizes.map(size => raster(size).png().toBuffer()));
const header = Buffer.alloc(6 + 16 * images.length);
header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
let offset = header.length;
for (let i = 0; i < images.length; i++) {
 const entry = 6 + i * 16;
 header[entry] = sizes[i]; header[entry + 1] = sizes[i];
 header.writeUInt16LE(1, entry + 4); header.writeUInt16LE(32, entry + 6);
 header.writeUInt32LE(images[i].length, entry + 8); header.writeUInt32LE(offset, entry + 12);
 offset += images[i].length;
}
for (const path of ['public/favicon.ico', 'app/favicon.ico']) await writeFile(target(path), Buffer.concat([header, ...images]));
