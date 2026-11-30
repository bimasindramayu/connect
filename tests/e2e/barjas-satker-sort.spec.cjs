const { test, expect } = require('@playwright/test');
const path = require('path');

test('urutan satker menggunakan pengurutan numerik untuk nama madrasah', async ({ page }) => {
  await page.goto('/tests/fixtures/barjas-theme.html');
  await page.addScriptTag({ path: path.resolve(__dirname, '../../barjas/assets/js/app.js') });

  const hasil = await page.evaluate(() => {
    const data = [
      { id: 'mtsn-13', jenis: 'MTsN', nama: 'MTsN 13 Indramayu' },
      { id: 'mtsn-2', jenis: 'MTsN', nama: 'MTsN 2 Indramayu' },
      { id: 'mtsn-10', jenis: 'MTsN', nama: 'MTsN 10 Indramayu' },
      { id: 'mtsn-1', jenis: 'MTsN', nama: 'MTsN 1 Indramayu' },
      { id: 'mtsn-11', jenis: 'MTsN', nama: 'MTsN 11 Indramayu' },
      { id: 'mtsn-3', jenis: 'MTsN', nama: 'MTsN 3 Indramayu' },
      { id: 'mtsn-12', jenis: 'MTsN', nama: 'MTsN 12 Indramayu' }
    ];
    const asli = data.map((satker) => satker.nama);
    return {
      terurut: window.urutkanSatker(data).map((satker) => satker.nama),
      sumberTidakBerubah: data.map((satker) => satker.nama).join('|') === asli.join('|')
    };
  });

  expect(hasil.terurut).toEqual([
    'MTsN 1 Indramayu',
    'MTsN 2 Indramayu',
    'MTsN 3 Indramayu',
    'MTsN 10 Indramayu',
    'MTsN 11 Indramayu',
    'MTsN 12 Indramayu',
    'MTsN 13 Indramayu'
  ]);
  expect(hasil.sumberTidakBerubah).toBeTruthy();
});
