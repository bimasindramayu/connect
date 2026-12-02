'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');
const internalSource = read('js/tanah-wakaf.js');
const publicSource = read('js/tanah-wakaf-public.js');
const sql = read('bop.sql');
const access = read('js/akses.js');
const html = read('index.html');
const publicHtml = read('tanah-wakaf.html');

const sampleRows = [
  { id: 'a', nama_lokasi: 'Masjid Al-Ikhlas', peruntukan: 'Masjid', desa: 'Karanganyar', kecamatan: 'Indramayu', luas_m2: 500, latitude: -6.3, longitude: 108.3, kua_id: 1, is_published: true },
  { id: 'b', nama_lokasi: 'Musala Nurul Huda', peruntukan: 'Musala', desa: 'Lohbener', kecamatan: 'Lohbener', luas_m2: 125, latitude: -6.4, longitude: 108.2, kua_id: 2, is_published: false },
  { id: 'c', nama_lokasi: 'Sekolah Islam', peruntukan: 'Pendidikan', desa: 'Sindang', kecamatan: 'Sindang', luas_m2: 850, latitude: -6.2, longitude: 108.4, kua_id: 3, is_published: true }
];

function loadInternal(role = 'operator') {
  const context = {
    me: { role, kua_id: 1 },
    EP: 7,
    $: () => null,
    live: () => true,
    sb: {},
    esc: value => String(value ?? ''),
    note: () => '',
    jpDlg() {},
    jpToast() {},
    jpAsk() {},
    pages: {},
    document: { querySelectorAll: () => [] },
    window: {},
    L: { tileLayer: (url, options) => ({ url, options, addTo(map) { map.layers.push(this); return this; } }) }
  };
  vm.createContext(context);
  vm.runInContext(internalSource + '\nglobalThis.__wakafTest = { TW, twVisibleRows, twKuaOptions, twIsAdmin, twCanManage, twSetMapType };', context);
  return context.__wakafTest;
}

function loadPublic() {
  const context = {
    CFG: {},
    window: {},
    document: { addEventListener() {}, querySelectorAll: () => [], getElementById: () => null },
    supabase: {},
    L: { tileLayer: (url, options) => ({ url, options, addTo(map) { map.layers.push(this); return this; } }) }
  };
  vm.createContext(context);
  vm.runInContext(publicSource + '\nglobalThis.__wakafPublicTest = { twPub, twPubFiltered, twPubMapType };', context);
  return context.__wakafPublicTest;
}

test('modul JavaScript dapat diparse', () => {
  for (const source of [internalSource, publicSource, read('js/core.js'), access, read('js/config.js')]) {
    assert.doesNotThrow(() => new vm.Script(source));
  }
});

test('Operator dapat mengelola modul dan Admin dikenali sebagai pengelola pusat', () => {
  const operator = loadInternal('operator');
  const admin = loadInternal('admin');
  assert.equal(operator.twCanManage(), true);
  assert.equal(operator.twIsAdmin(), false);
  assert.equal(admin.twCanManage(), true);
  assert.equal(admin.twIsAdmin(), true);
});

test('filter daftar internal bekerja berdasarkan teks dan kategori', () => {
  const app = loadInternal();
  app.TW.rows = sampleRows;
  app.TW.filter = { q: '', kategori: '', sertifikat: '' };
  assert.equal(app.twVisibleRows().length, 3);

  app.TW.filter.q = 'karanganyar';
  assert.deepEqual(Array.from(app.twVisibleRows(), row => row.id), ['a']);

  app.TW.filter = { q: '', kategori: 'Musala', sertifikat: '', kua: '' };
  assert.deepEqual(Array.from(app.twVisibleRows(), row => row.id), ['b']);

  app.TW.filter = { q: '', kategori: '', sertifikat: '', kua: '2' };
  assert.deepEqual(Array.from(app.twVisibleRows(), row => row.id), ['b']);
});

test('KUA nonaktif tetap tersedia untuk mengedit data lama, tetapi tidak untuk entri baru', () => {
  const app = loadInternal();
  app.TW.kuas = [
    { id: 1, nama_kua: 'KUA Kec. Indramayu', status: 'aktif' },
    { id: 2, nama_kua: 'KUA Kec. Lohbener', status: 'nonaktif' }
  ];
  assert.match(app.twKuaOptions(2), /KUA Kec\. Lohbener \(Nonaktif\)/);
  assert.doesNotMatch(app.twKuaOptions(''), /KUA Kec\. Lohbener/);
});

test('peta Leaflet menyediakan layer Map gratis dan citra satelit EOX 2016 tanpa API key', () => {
  assert.match(internalSource, /L\.map\(/);
  assert.match(publicSource, /L\.map\(/);
  assert.match(internalSource, /tile\.openstreetmap\.org/);
  assert.match(publicSource, /tile\.openstreetmap\.org/);
  assert.match(internalSource, /s2cloudless_3857/);
  assert.match(publicSource, /s2cloudless_3857/);
  assert.doesNotMatch(internalSource + publicSource + read('js/config.js'), /maps\.googleapis\.com|mapsKey/);
  assert.match(html, /leaflet@1\.9\.4\/dist\/leaflet\.js/);
  assert.match(publicHtml, /leaflet@1\.9\.4\/dist\/leaflet\.js/);

  assert.match(internalSource, /Citra satelit Sentinel-2 tahun 2016/);
  assert.match(publicSource, /Citra satelit Sentinel-2 tahun 2016/);

  const app = loadInternal();
  const internalMap = { layers: [], removeLayer(layer) { this.layers = this.layers.filter(x => x !== layer); } };
  app.TW.map = internalMap;
  app.twSetMapType('satellite');
  assert.match(app.TW.baseLayer.url, /s2cloudless_3857/);
  assert.equal(app.TW.baseLayer.options.maxNativeZoom, 14);
  app.twSetMapType('roadmap');
  assert.match(app.TW.baseLayer.url, /tile\.openstreetmap\.org/);

  const pub = loadPublic();
  const publicMap = { layers: [], removeLayer(layer) { this.layers = this.layers.filter(x => x !== layer); } };
  pub.twPub.map = publicMap;
  pub.twPubMapType('satellite');
  assert.match(pub.twPub.baseLayer.url, /s2cloudless_3857/);
  pub.twPubMapType('roadmap');
  assert.match(pub.twPub.baseLayer.url, /tile\.openstreetmap\.org/);
});

test('filter publik hanya bekerja pada data yang diberikan melalui view publik', () => {
  const app = loadPublic();
  app.twPub.rows = sampleRows.filter(row => row.is_published);
  app.twPub.q = '';
  app.twPub.category = '';
  assert.equal(app.twPubFiltered().length, 2);

  app.twPub.q = 'sindang';
  assert.deepEqual(Array.from(app.twPubFiltered(), row => row.id), ['c']);

  app.twPub.q = '';
  app.twPub.category = 'Masjid';
  assert.deepEqual(Array.from(app.twPubFiltered(), row => row.id), ['a']);
});

test('menu wakaf terdaftar dan hanya dapat diberikan kepada Operator KUA', () => {
  const menuKeys = sql.match(/create or replace function public\.menu_keys\(\)[\s\S]*?\$\$;/)?.[0] || '';
  assert.match(menuKeys, /'wakaf'/);
  assert.match(access, /wakaf:\s*'Khusus Operator KUA/);
  assert.match(access, /operator:\s*\[[^\]]*'wakaf'/);
  assert.match(sql, /if r <> 'operator' and m = 'wakaf' then[\s\S]*?Menu wakaf hanya untuk Admin dan Operator KUA/);
  assert.match(html, /href="#wakaf" data-menu="wakaf"/);
});

test('RLS membatasi Operator pada KUA sendiri dan penghapusan hanya untuk Admin', () => {
  assert.match(sql, /create policy tanah_wakaf_authenticated_read[\s\S]*?kua_id = public\.my_kua\(\)/);
  assert.match(sql, /create policy tanah_wakaf_insert[\s\S]*?kua_id = public\.my_kua\(\)/);
  assert.match(sql, /create policy tanah_wakaf_update[\s\S]*?kua_id = public\.my_kua\(\)[\s\S]*?is_published = false/);
  assert.match(sql, /create policy tanah_wakaf_admin_delete[\s\S]*?for delete to authenticated using \(public\.is_admin\(\)\)/);
  assert.match(sql, /new\.kua_id is distinct from old\.kua_id/);
  assert.match(sql, /new\.is_published is distinct from old\.is_published/);
  assert.match(sql, /create policy tanah_wakaf_update[\s\S]*?is_published = false/);
  assert.match(internalSource, /me\?\.role === 'operator' && !row\.is_published/);
});

test('akses publik hanya melalui view aman dan tidak membaca tabel internal secara langsung', () => {
  const view = sql.match(/create or replace view public\.tanah_wakaf_publik[\s\S]*?grant select on public\.tanah_wakaf_publik to anon, authenticated;/)?.[0] || '';
  assert.ok(view, 'view publik harus tersedia');
  assert.match(view, /security_barrier = true/);
  assert.match(view, /security_invoker = false/);
  assert.match(view, /where is_published = true/);
  assert.doesNotMatch(view, /nama_nazir|nomor_aiw|nomor_sertifikat/);
  assert.match(sql, /revoke all on public\.tanah_wakaf from anon, public/);
  assert.match(sql, /grant select on public\.tanah_wakaf_publik to anon, authenticated/);
  assert.match(publicSource, /from\('tanah_wakaf_publik'\)/);
  assert.doesNotMatch(publicSource, /\.auth\.(signIn|signOut)|\.insert\(|\.update\(|\.delete\(/);
  assert.match(publicHtml, /PETA TANAH WAKAF/);
});

test('peta publik tidak memerlukan API key dan tautan tersedia dari login', () => {
  assert.doesNotMatch(read('js/config.js'), /mapsKey/);
  assert.doesNotMatch(internalSource + publicSource, /CFG\.mapsKey/);
  assert.match(html, /href="tanah-wakaf\.html"/);
  assert.match(html, /src="js\/tanah-wakaf\.js/);
});
