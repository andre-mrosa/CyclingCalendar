import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import { raceCover } from '../app/utils/raceCover.js';
import { brandSVG, maskableSVG } from '../app/lib/brand.js';

const file = path => readFile(new URL('..' + path, import.meta.url));

test('each discipline has two stable, distinct, local editorial covers', async () => {
    const groups = {
        'BTT':'mtb', 'Granfondo':'fondo', 'BTT Enduro':'enduro', 'Downhill':'downhill',
        'Pista':'track', 'BMX':'bmx', 'Gravel':'gravel', 'Ciclocrosse':'cross',
        'Passeio de lazer':'leisure', 'Paraciclismo':'para', 'E-Sports':'indoor',
        'Estrada':'road', 'Estrada CRI':'tt',
    };
    for (const [title,group] of Object.entries(groups)) {
        const covers = ['0','1'].map(id => raceCover({ title, id }));
        assert.notEqual(covers[0], covers[1], title);
        for (const [i,path] of covers.entries()) {
            assert.equal(path, i === 0 && group === 'road' ? '/cycling-login.webp' : '/covers/' + group + '-' + (i+1) + '.webp');
            const buffer = await file('/public' + path);
            const { format, width, height } = await sharp(buffer).metadata();
            assert.ok(format === 'webp' && width >= 900 && width/height > 2.9 && buffer.length < 150000, path);
        }
    }
    assert.equal(raceCover({title:'A definir'}),null);
    assert.equal(raceCover({title:'BTT XCM',id:'17'}),raceCover({title:'BTT',id:'17'}));
});

test('app and Apple artwork match the supplied transparent and maskable vectors', async () => {
    for (const [path,size,opaque] of [
        ['/icon-192x192.png',192,false], ['/icon-512x512.png',512,false],
        ['/brand-maskable.png',512,true], ['/app/apple-icon.png',512,true], ['/app/icon.png',192,false],
    ]) {
        const actual = sharp(await file(path.startsWith('/app/') ? path : '/public'+path));
        const meta = await actual.metadata();
        assert.equal(meta.width, size);
        assert.equal(meta.height, size);
        const pixels = await actual.ensureAlpha().raw().toBuffer();
        const expected = await sharp(Buffer.from(opaque ? maskableSVG() : brandSVG())).resize(size,size).ensureAlpha().raw().toBuffer();
        assert.equal(pixels[3], opaque ? 255 : 0);
        assert.ok(pixels.equals(expected),path);
    }
});
