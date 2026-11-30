/**
 * BIMASATU - Modul Barang Milik Negara (BMN)
 *
 * Database: Spreadsheet aktif BIMASATU (sheet BMN_Data dan BMN_Setting).
 * Dokumen: Edge Function bop menyimpan file di folder master Drive / BMN.
 * Autentikasi: token Supabase diverifikasi Code.gs; hak menu "bmn" diperiksa router.
 *
 * Data lama dari entry dibaca dari Apps Script /exec dan fallback ke SS_ID asli yang sudah di-hardcode.
 * Impor hanya membaca sheet BMN_Data, mencegah ID ganda, dan menandai foto lama
 * sebagai pending agar disalin ke folder master melalui endpoint bmn-salin.
 */

var BMN_SHEET_ = 'BMN_Data';
var BMN_SETTING_SHEET_ = 'BMN_Setting';
var BMN_HEADERS_ = [
  'ID', 'Satker', 'Kode Barang', 'Nama Barang', 'Jenis', 'Tahun Perolehan',
  'Sumber Perolehan', 'Nilai Perolehan', 'Kondisi', 'Status', 'Lokasi Barang',
  'ID BMN', 'Keterangan', 'Fotos (JSON)', 'Created At', 'Updated At'
];
var BMN_SETTING_HEADERS_ = ['Key', 'Value', 'Keterangan', 'Updated By', 'Updated At'];
var BMN_MAX_FOTO_ = 5;
var BMN_JENIS_ = ['Tanah', 'Gedung/Bangunan', 'Kendaraan', 'Peralatan & Mesin', 'Aset Lainnya'];
var BMN_KONDISI_ = ['Baik', 'Rusak Ringan', 'Rusak Berat'];
var BMN_STATUS_ = ['Digunakan', 'Tidak Digunakan', 'Diusulkan Penghapusan'];
var BMN_SUMBER_PEROLEHAN_ = ['APBN', 'APBD', 'Hibah', 'Swadaya', 'Bantuan'];
// Kode KUA mengikuti pola aplikasi BMN lama: KODE KUA-KODE JENIS-NOMOR URUT 4 DIGIT.
var BMN_KUA_CODES_ = {
  anjatan: 'AJ', arahan: 'AR', balongan: 'BA', bangodua: 'BG', bongas: 'BS',
  cantigi: 'CT', cikedung: 'CK', gantar: 'GT', gabuswetan: 'GB', haurgeulis: 'HG',
  indramayu: 'IM', jatibarang: 'JT', juntinyuat: 'JN', kandanghaur: 'KH',
  karangampel: 'KA', 'kedokan bunder': 'KB', kertasemaya: 'KS', krangkeng: 'KR',
  kroya: 'KY', lelea: 'LL', lohbener: 'LB', losarang: 'LS', pasekan: 'PS',
  patrol: 'PT', sindang: 'SD', sliyeg: 'SL', sukagumiwang: 'SG', sukra: 'SK',
  terisi: 'TR', tukdana: 'TK', widasari: 'WD'
};

function bmnActions_() {
  return {
    bmnList: { menu: 'bmn', run: function (p, user) { return bmnList_(p || {}, user); } },
    bmnStats: { menu: 'bmn', run: function (p, user) { return bmnStats_(user); } },
    bmnExport: { menu: 'bmn', run: function (p, user) { return bmnExport_(p || {}, user); } },
    bmnSettings: { menu: 'bmn', run: function () { return bmnSettings_(); } },
    bmnCanWrite: { menu: 'bmn', run: function (p, user) { return { success: true, data: bmnCanWrite_(user) }; } },
    bmnSave: { menu: 'bmn', write: true, run: function (p, user) { return bmnSave_(p.data || {}, user); } },
    bmnDelete: { menu: 'bmn', write: true, run: function (p, user) { return bmnDelete_(p.id, user); } },
    bmnSaveSetting: { admin: true, write: true, run: function (p, user) { return bmnSaveSetting_(p.key, p.value, user); } },
    bmnImportLegacy: { admin: true, write: true, run: function () { return bmnImportLegacy_(); } }
  };
}

function ensureBMNSchemas_(ss) {
  var sh = ss.getSheetByName(BMN_SHEET_);
  if (!sh) sh = ss.insertSheet(BMN_SHEET_);
  bmnEnsureHeaders_(sh, BMN_HEADERS_);
  var setting = ss.getSheetByName(BMN_SETTING_SHEET_);
  if (!setting) setting = ss.insertSheet(BMN_SETTING_SHEET_);
  bmnEnsureHeaders_(setting, BMN_SETTING_HEADERS_);
  if (sh.getFrozenRows() < 1) sh.setFrozenRows(1);
  if (setting.getFrozenRows() < 1) setting.setFrozenRows(1);
  bmnSetDefaultSetting_(setting, 'allowDataEntry', 'true', 'Input BMN untuk Operator KUA; role BMN dan role gabungan lama BMN/Barjas dapat mengelola lintas satker.');
}

function bmnEnsureHeaders_(sh, desired) {
  if (sh.getLastRow() === 0 || sh.getLastColumn() === 0) {
    sh.getRange(1, 1, 1, desired.length).setValues([desired]).setFontWeight('bold');
    sh.setFrozenRows(1);
    return;
  }
  var last = Math.max(1, sh.getLastColumn());
  var existing = sh.getRange(1, 1, 1, last).getDisplayValues()[0].map(function (x) { return bmnNorm_(x); });
  var missing = desired.filter(function (h) { return existing.indexOf(bmnNorm_(h)) < 0; });
  if (missing.length) {
    sh.getRange(1, last + 1, 1, missing.length).setValues([missing]).setFontWeight('bold');
  }
}

function bmnNorm_(v) {
  return String(v == null ? '' : v).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function bmnMap_(headers) {
  var out = {};
  headers.forEach(function (h, i) { out[bmnNorm_(h)] = i; });
  return out;
}

function bmnIndex_(map, names) {
  for (var i = 0; i < names.length; i++) {
    var k = bmnNorm_(names[i]);
    if (Object.prototype.hasOwnProperty.call(map, k)) return map[k];
  }
  return -1;
}

function bmnCell_(row, map, names) {
  var i = bmnIndex_(map, names);
  return i < 0 ? '' : row[i];
}

function bmnSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureBMNSchemas_(ss);
  return ss.getSheetByName(BMN_SHEET_);
}

function bmnSettingSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureBMNSchemas_(ss);
  return ss.getSheetByName(BMN_SETTING_SHEET_);
}

function bmnSetDefaultSetting_(sh, key, value, description) {
  var rows = sh.getDataRange().getValues();
  for (var i = 1; i < rows.length; i++) if (String(rows[i][0]) === key) return;
  sh.appendRow([key, value, description, 'system', new Date()]);
}

function bmnReadSettings_() {
  var sh = bmnSettingSheet_(), rows = sh.getDataRange().getValues(), out = { allowDataEntry: true };
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]) === 'allowDataEntry') out.allowDataEntry = !/^(false|0|no)$/i.test(String(rows[i][1]).trim());
  }
  return out;
}

function bmnSettings_() {
  return { success: true, data: bmnReadSettings_() };
}

function bmnSaveSetting_(key, value, user) {
  if (key !== 'allowDataEntry') return { success: false, message: 'Pengaturan BMN tidak dikenal.' };
  var sh = bmnSettingSheet_(), rows = sh.getDataRange().getValues(), rowNo = -1;
  for (var i = 1; i < rows.length; i++) if (String(rows[i][0]) === key) { rowNo = i + 1; break; }
  var val = value === true || String(value).toLowerCase() === 'true' ? 'true' : 'false';
  var data = [key, val, 'Input BMN untuk Operator KUA; role BMN dan role gabungan lama BMN/Barjas dapat mengelola lintas satker.', user.nama || 'Admin', new Date()];
  if (rowNo > 0) sh.getRange(rowNo, 1, 1, data.length).setValues([data]); else sh.appendRow(data);
  return { success: true, data: { key: key, value: val === 'true' } };
}

function bmnNormalSatker_(v) {
  return String(v || '').trim().toLowerCase()
    .replace(/^kua\s*(kec\.?|kecamatan)?\s*/i, '')
    .replace(/\s+/g, ' ');
}

function bmnIsOperator_(user) {
  return String(user.role || '').toLowerCase() === 'operator';
}

function bmnOwnSatker_(user) {
  return String(user.kua || '').trim();
}

// Satu aturan izin dipakai bersama oleh menu, penyimpanan, penghapusan, dan unggah lampiran.
function bmnCanWrite_(user) {
  var role = String(user && user.role || '').toLowerCase();
  if (role === 'admin' || role === 'bmn' || role === 'bmn_barjas') {
    return { allowed: true, message: '' };
  }
  if (!bmnIsOperator_(user)) {
    return { allowed: false, message: 'Peran Anda hanya memiliki akses baca BMN.' };
  }
  if (!bmnOwnSatker_(user)) {
    return { allowed: false, message: 'Profil Operator KUA belum memiliki KUA. Hubungi Admin.' };
  }
  if (!bmnReadSettings_().allowDataEntry) {
    return { allowed: false, message: 'Input Data BMN sedang ditutup oleh Admin.' };
  }
  return { allowed: true, message: '' };
}

function bmnJenisCode_(jenis) {
  var index = BMN_JENIS_.indexOf(String(jenis || '').trim());
  return index < 0 ? '' : String(index + 1).padStart(2, '0');
}

function bmnKuaCode_(satker) {
  var key = bmnNormalSatker_(satker);
  if (BMN_KUA_CODES_[key]) return BMN_KUA_CODES_[key];
  // Fallback untuk Satker selain KUA yang ditambahkan Admin.
  var letters = key.replace(/[^a-z0-9]/g, '').toUpperCase();
  return letters.substring(0, 2) || '00';
}

function bmnGenerateKodeBarang_(satker, jenis) {
  var jenisCode = bmnJenisCode_(jenis), kuaCode = bmnKuaCode_(satker);
  if (!jenisCode) throw new Error('Jenis BMN tidak valid untuk membuat Kode Barang.');
  var prefix = kuaCode + '-' + jenisCode + '-';
  var max = 0;
  bmnRows_().forEach(function (r) {
    var code = String(r.kodeBarang || '');
    if (code.indexOf(prefix) === 0) {
      var n = parseInt(code.substring(prefix.length), 10);
      if (isFinite(n) && n > max) max = n;
    }
  });
  return prefix + String(max + 1).padStart(4, '0');
}

function bmnRows_() {
  var sh = bmnSheet_(), values = sh.getDataRange().getValues();
  if (!values.length) return [];
  var map = bmnMap_(values[0]);
  var result = [];
  for (var i = 1; i < values.length; i++) {
    var r = values[i];
    if (!bmnCell_(r, map, ['ID'])) continue;
    var photos = [];
    try {
      var raw = bmnCell_(r, map, ['Fotos (JSON)', 'FotosJson', 'Fotos']);
      photos = Array.isArray(raw) ? raw : JSON.parse(String(raw || '[]'));
      if (!Array.isArray(photos)) photos = [];
    } catch (e) { photos = []; }
    result.push({
      id: String(bmnCell_(r, map, ['ID']) || ''),
      satker: String(bmnCell_(r, map, ['Satker', 'KUA']) || ''),
      kodeBarang: String(bmnCell_(r, map, ['Kode Barang', 'KodeBarang']) || ''),
      namaBarang: String(bmnCell_(r, map, ['Nama Barang', 'NamaBarang']) || ''),
      jenis: String(bmnCell_(r, map, ['Jenis']) || ''),
      tahunPerolehan: String(bmnCell_(r, map, ['Tahun Perolehan', 'TahunPerolehan']) || ''),
      sumberPerolehan: String(bmnCell_(r, map, ['Sumber Perolehan', 'SumberPerolehan']) || ''),
      nilaiPerolehan: Number(bmnCell_(r, map, ['Nilai Perolehan', 'NilaiPerolehan']) || 0),
      kondisi: String(bmnCell_(r, map, ['Kondisi']) || ''),
      status: String(bmnCell_(r, map, ['Status']) || ''),
      lokasiBarang: String(bmnCell_(r, map, ['Lokasi Barang', 'LokasiBarang']) || ''),
      idBMN: String(bmnCell_(r, map, ['ID BMN', 'IdBMN']) || ''),
      keterangan: String(bmnCell_(r, map, ['Keterangan']) || ''),
      fotos: photos,
      createdAt: bmnCell_(r, map, ['Created At', 'CreatedAt']) || '',
      updatedAt: bmnCell_(r, map, ['Updated At', 'UpdatedAt']) || '',
      _row: i + 1
    });
  }
  return result;
}

function bmnList_(p, user) {
  var filters = p.filters || {}, rows = bmnRows_();
  if (bmnIsOperator_(user)) {
    var own = bmnNormalSatker_(bmnOwnSatker_(user));
    if (!own) return { success: false, message: 'Profil Operator KUA belum memiliki KUA. Hubungi Admin.' };
    rows = rows.filter(function (r) { return bmnNormalSatker_(r.satker) === own; });
  } else if (filters.satker) {
    rows = rows.filter(function (r) { return bmnNormalSatker_(r.satker) === bmnNormalSatker_(filters.satker); });
  }
  if (filters.jenis) rows = rows.filter(function (r) { return r.jenis === filters.jenis; });
  if (filters.kondisi) rows = rows.filter(function (r) { return r.kondisi === filters.kondisi; });
  if (filters.status) rows = rows.filter(function (r) { return r.status === filters.status; });
  if (filters.search) {
    var q = String(filters.search).toLowerCase();
    rows = rows.filter(function (r) {
      return [r.kodeBarang, r.namaBarang, r.idBMN, r.lokasiBarang, r.satker].join(' ').toLowerCase().indexOf(q) >= 0;
    });
  }
  rows.sort(function (a, b) { return String(b.updatedAt || b.createdAt).localeCompare(String(a.updatedAt || a.createdAt)); });
  return { success: true, data: rows.map(function (r) { delete r._row; return r; }) };
}

function bmnStats_(user) {
  var list = bmnList_({}, user);
  if (!list.success) return list;
  var rows = list.data, stats = {
    total: rows.length, baik: 0, rusakRingan: 0, rusakBerat: 0,
    digunakan: 0, tidakDigunakan: 0, byJenis: {}
  };
  rows.forEach(function (r) {
    if (r.kondisi === 'Baik') stats.baik++;
    if (r.kondisi === 'Rusak Ringan') stats.rusakRingan++;
    if (r.kondisi === 'Rusak Berat') stats.rusakBerat++;
    if (r.status === 'Digunakan') stats.digunakan++;
    if (r.status === 'Tidak Digunakan') stats.tidakDigunakan++;
    stats.byJenis[r.jenis] = (stats.byJenis[r.jenis] || 0) + 1;
  });
  return { success: true, data: stats };
}

function bmnSave_(data, user) {
  if (!data || typeof data !== 'object') return { success: false, message: 'Data BMN tidak valid.' };
  var permission = bmnCanWrite_(user);
  if (!permission.allowed) return { success: false, message: permission.message };

  var nama = String(data.namaBarang || '').trim();
  var jenis = String(data.jenis || '').trim();
  var satker = bmnIsOperator_(user) ? bmnOwnSatker_(user) : String(data.satker || '').trim();
  var tahun = String(data.tahunPerolehan || '').trim();
  var sumber = String(data.sumberPerolehan || '').trim();
  var kondisi = String(data.kondisi || '').trim();
  var status = String(data.status || '').trim();
  var lokasi = String(data.lokasiBarang || '').trim();
  var nilaiRaw = String(data.nilaiPerolehan == null || data.nilaiPerolehan === '' ? '0' : data.nilaiPerolehan).replace(/[^\d.-]/g, '');
  var nilai = Number(nilaiRaw);

  if (!satker) return { success: false, message: 'Nama Satker/KUA wajib diisi.' };
  if (!nama) return { success: false, message: 'Nama barang wajib diisi.' };
  if (BMN_JENIS_.indexOf(jenis) < 0) return { success: false, message: 'Jenis barang tidak valid.' };
  if (!/^\d{4}$/.test(tahun) || Number(tahun) < 1900 || Number(tahun) > 2100) {
    return { success: false, message: 'Tahun Perolehan harus berupa angka tahun 1900 sampai 2100.' };
  }
  if (sumber && BMN_SUMBER_PEROLEHAN_.indexOf(sumber) < 0) return { success: false, message: 'Sumber Perolehan tidak valid.' };
  if (BMN_KONDISI_.indexOf(kondisi) < 0) return { success: false, message: 'Kondisi barang wajib dipilih.' };
  if (BMN_STATUS_.indexOf(status) < 0) return { success: false, message: 'Status Penggunaan wajib dipilih.' };
  if (!lokasi) return { success: false, message: 'Lokasi Barang wajib diisi.' };
  if (!isFinite(nilai) || nilai < 0) return { success: false, message: 'Nilai Perolehan harus berupa angka nol atau lebih.' };

  var photos = Array.isArray(data.fotos) ? data.fotos : [];
  if (photos.length > BMN_MAX_FOTO_) return { success: false, message: 'Maksimal ' + BMN_MAX_FOTO_ + ' foto/dokumen per barang.' };

  var sh = bmnSheet_(), values = sh.getDataRange().getValues(), map = bmnMap_(values[0]), rowNo = -1, old = null;
  if (data.id) {
    var all = bmnRows_();
    for (var i = 0; i < all.length; i++) if (all[i].id === String(data.id)) { old = all[i]; rowNo = all[i]._row; break; }
    if (rowNo < 0) return { success: false, message: 'Data BMN tidak ditemukan.' };
    if (bmnIsOperator_(user) && bmnNormalSatker_(old.satker) !== bmnNormalSatker_(satker)) {
      return { success: false, message: 'Anda tidak berhak mengubah BMN Satker lain.' };
    }
    if (bmnNormalSatker_(old.satker) !== bmnNormalSatker_(satker)) {
      return { success: false, message: 'Satker tidak dapat diubah dari formulir Edit BMN.' };
    }
    if (old.jenis && old.jenis !== jenis) {
      return { success: false, message: 'Jenis BMN tidak dapat diubah setelah Kode Barang terbentuk.' };
    }
  }

  // Nomor urut dibuat ulang di server saat SIMPAN, di dalam ScriptLock tangani_(),
  // agar dua Operator yang menyimpan pada saat sama tidak memperoleh kode duplikat.
  var kodeBarang = old && old.kodeBarang ? String(old.kodeBarang) : bmnGenerateKodeBarang_(satker, jenis);
  var id = data.id ? String(data.id) : 'BMN-' + Utilities.getUuid().replace(/-/g, '').substring(0, 16).toUpperCase();
  var created = old ? old.createdAt : new Date(), now = new Date();
  var valuesByHeader = {
    'id': id, 'satker': satker, 'kodebarang': kodeBarang,
    'namabarang': nama, 'jenis': jenis, 'tahunperolehan': tahun,
    'sumberperolehan': sumber, 'nilaiperolehan': nilai,
    'kondisi': kondisi, 'status': status,
    'lokasibarang': lokasi, 'idbmn': String(data.idBMN || '').trim(),
    'keterangan': String(data.keterangan || '').trim(), 'fotosjson': JSON.stringify(photos),
    'createdat': created, 'updatedat': now
  };
  var row = rowNo > 0 ? values[rowNo - 1].slice() : new Array(values[0].length).fill('');
  Object.keys(valuesByHeader).forEach(function (key) {
    var idx = bmnIndex_(map, [key]);
    if (idx >= 0) row[idx] = valuesByHeader[key];
  });
  if (rowNo > 0) sh.getRange(rowNo, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);
  return { success: true, data: { id: id, satker: satker, kodeBarang: kodeBarang } };
}

function bmnDelete_(id, user) {
  var permission = bmnCanWrite_(user);
  if (!permission.allowed) return { success: false, message: permission.message };
  id = String(id || '');
  if (!id) return { success: false, message: 'ID BMN tidak valid.' };
  var sh = bmnSheet_(), all = bmnRows_();
  for (var i = 0; i < all.length; i++) {
    if (all[i].id === id) {
      if (bmnIsOperator_(user) &&
          bmnNormalSatker_(all[i].satker) !== bmnNormalSatker_(bmnOwnSatker_(user))) {
        return { success: false, message: 'Anda tidak berhak menghapus BMN Satker lain.' };
      }
      // Lampiran Drive sengaja tidak ikut dihapus agar tidak kehilangan arsip.
      sh.deleteRow(all[i]._row);
      return { success: true, data: { id: id, satker: all[i].satker, filesPreserved: true } };
    }
  }
  return { success: false, message: 'Data BMN tidak ditemukan.' };
}

/**
 * Impor data lama dari spreadsheet project entry. File/foto lama tidak dijadikan
 * lokasi aktif; setiap foto disimpan sebagai legacyUrl agar admin dapat menyalinnya
 * ke folder master BIMASATU lewat fitur migrasi foto.
 */
// URL Web App Apps Script lama (repo entry). Dibaca melalui endpoint /exec,
// sehingga Apps Script BIMASATU tidak perlu diberi akses langsung ke Spreadsheet lama.
// Sumber asli BMN dari project entry (Google Apps Script/code-main.gs).
// SS_ID ini disalin persis dari konfigurasi asli repository bimasindramayu/entry.
var BMN_LEGACY_SPREADSHEET_ID_ = '1yz9IeOW9WSDRM9JHwBHYtwi5xmA9hIxJVFPX9G10pNw';
var BMN_LEGACY_EXEC_URL_ = 'https://script.google.com/macros/s/AKfycbwQZiSPbvdnz-814dlNsdI6seG4SQG43JAqbX23RuYaGZR2_-V8i1BlkONATP6ZbeSi/exec';

/**
 * Membaca data dari endpoint /exec BMN lama. Jika endpoint tidak mengembalikan
 * data valid, gunakan ID Spreadsheet SS_ID asli sebagai fallback langsung.
 */
function bmnReadLegacySource_() {
  var endpointError = '';
  try {
    var response = UrlFetchApp.fetch(BMN_LEGACY_EXEC_URL_, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ action: 'getBMNData', kua: '' }),
      muteHttpExceptions: true,
      followRedirects: true
    });
    var status = response.getResponseCode();
    var body = response.getContentText();
    if (status >= 200 && status < 300) {
      var payload = JSON.parse(body);
      if (payload && payload.success === true && Array.isArray(payload.data)) {
        return { data: payload.data, source: 'Apps Script /exec BMN lama' };
      }
      endpointError = String(payload && payload.message || 'Respons /exec tidak berisi data BMN.');
    } else {
      endpointError = 'HTTP ' + status + ': ' + body.substring(0, 180);
    }
  } catch (e) {
    endpointError = e.message || String(e);
  }

  // Fallback menggunakan SS_ID yang benar-benar didefinisikan di code-main.gs
  // repository entry. Urutan kolom mengikuti getBMNData() asli di code-bmn.gs.
  try {
    var ss = SpreadsheetApp.openById(BMN_LEGACY_SPREADSHEET_ID_);
    var sh = ss.getSheetByName('BMN_Data');
    if (!sh) throw new Error('Sheet BMN_Data tidak ditemukan pada Spreadsheet sumber.');
    var values = sh.getDataRange().getValues();
    var data = [];
    for (var i = 1; i < values.length; i++) {
      var row = values[i];
      if (!row || row.every(function (v) { return v === '' || v === null; })) continue;
      var fotos = row[13] || '[]';
      if (typeof fotos === 'string') {
        try { fotos = JSON.parse(fotos); } catch (parseError) { fotos = []; }
      }
      data.push({
        id: row[0], kua: row[1], kodeBarang: row[2], namaBarang: row[3],
        jenis: row[4], tahunPerolehan: row[5], sumberPerolehan: row[6],
        nilaiPerolehan: row[7], kondisi: row[8], status: row[9],
        lokasiBarang: row[10], idBMN: row[11], keterangan: row[12],
        fotos: Array.isArray(fotos) ? fotos : [], createdAt: row[14], updatedAt: row[15]
      });
    }
    return { data: data, source: 'Spreadsheet BMN asli (' + BMN_LEGACY_SPREADSHEET_ID_ + ')', endpointWarning: endpointError };
  } catch (e) {
    throw new Error(
      'Gagal membaca sumber BMN lama. Endpoint /exec: ' + endpointError +
      '. Akses Spreadsheet ID asli (' + BMN_LEGACY_SPREADSHEET_ID_ + '): ' + e.message +
      '. Pastikan akun pemilik Apps Script BIMASATU memiliki akses Viewer ke Spreadsheet BMN lama.'
    );
  }
}

/**
 * Menambahkan satu baris migrasi dengan mempertahankan ID asli.
 * Tidak memakai bmnSave_ karena fungsi CRUD normal menganggap data.id
 * berarti UPDATE dan menolak ID yang belum ada pada sheet tujuan.
 */
function bmnInsertLegacyRow_(data) {
  var sh = bmnSheet_();
  var values = sh.getDataRange().getValues();
  var map = bmnMap_(values[0]);
  var row = new Array(values[0].length).fill('');
  var now = new Date();
  var fields = {
    id: String(data.id || ''),
    satker: String(data.satker || ''),
    kodebarang: String(data.kodeBarang || ''),
    namabarang: String(data.namaBarang || ''),
    jenis: String(data.jenis || 'Aset Lainnya'),
    tahunperolehan: data.tahunPerolehan || '',
    sumberperolehan: data.sumberPerolehan || '',
    nilaiperolehan: Number(data.nilaiPerolehan || 0) || 0,
    kondisi: data.kondisi || 'Baik',
    status: data.status || 'Digunakan',
    lokasibarang: data.lokasiBarang || '',
    idbmn: data.idBMN || '',
    keterangan: data.keterangan || '',
    fotosjson: JSON.stringify(Array.isArray(data.fotos) ? data.fotos : []),
    createdat: data.createdAt || now,
    updatedat: now
  };
  Object.keys(fields).forEach(function (key) {
    var idx = bmnIndex_(map, [key]);
    if (idx >= 0) row[idx] = fields[key];
  });
  sh.appendRow(row);
  return { success: true, data: { id: data.id, satker: data.satker } };
}

/**
 * Impor idempotent: ID yang sudah ada dilewati, data target tidak ditimpa.
 */
function bmnImportLegacy_() {
  var source = bmnReadLegacySource_();
  var old = source.data;
  var existing = {};
  bmnRows_().forEach(function (r) { existing[String(r.id)] = true; });

  var imported = 0, skipped = 0, fotoPending = 0, errors = [];
  for (var i = 0; i < old.length; i++) {
    var r = old[i] || {};
    var id = String(r.id || '').trim();
    if (!id || existing[id]) { skipped++; continue; }

    var photos = r.fotos;
    if (typeof photos === 'string') {
      try { photos = JSON.parse(photos || '[]'); } catch (e) { photos = []; }
    }
    if (!Array.isArray(photos)) photos = [];
    photos = photos.map(function (f) {
      f = f || {};
      fotoPending++;
      var fileId = String(f.fileId || f.id || '');
      return {
        legacyFileId: fileId,
        legacyUrl: String(f.fileUrl || f.url || (fileId ? 'https://drive.google.com/file/d/' + fileId + '/view' : '')),
        fileName: String(f.fileName || f.name || 'Dokumen BMN'),
        fileSize: Number(f.fileSize || 0),
        mimeType: String(f.mimeType || f.type || ''),
        migrationStatus: 'pending'
      };
    });

    var satker = String(r.kua || r.satker || '').trim();
    if (satker && !/^(KUA\b|MIN\b|MTSN\b|MAN\b)/i.test(satker)) satker = 'KUA ' + satker;
    var jenis = String(r.jenis || '').trim();
    if (BMN_JENIS_.indexOf(jenis) < 0) jenis = 'Aset Lainnya';
    var kondisi = String(r.kondisi || 'Baik').trim();
    if (BMN_KONDISI_.indexOf(kondisi) < 0) kondisi = 'Baik';
    var statusBarang = String(r.status || 'Digunakan').trim();
    if (BMN_STATUS_.indexOf(statusBarang) < 0) statusBarang = 'Digunakan';

    var mapped = {
      id: id, satker: satker, kodeBarang: r.kodeBarang || '',
      namaBarang: r.namaBarang || '(Nama barang kosong)', jenis: jenis,
      tahunPerolehan: r.tahunPerolehan || '', sumberPerolehan: r.sumberPerolehan || '',
      nilaiPerolehan: r.nilaiPerolehan || 0, kondisi: kondisi, status: statusBarang,
      lokasiBarang: r.lokasiBarang || '', idBMN: r.idBMN || '',
      keterangan: r.keterangan || '', fotos: photos
    };

    var saved;
    try { saved = bmnInsertLegacyRow_(mapped); }
    catch (e) { saved = { success: false, message: e.message }; }
    if (saved && saved.success) {
      imported++;
      existing[id] = true;
    } else {
      skipped++;
      if (errors.length < 10) errors.push(id + ': ' + String(saved && saved.message || 'gagal disimpan'));
    }
  }

  return {
    success: true,
    data: {
      source: source.source,
      endpointWarning: source.endpointWarning || '',
      sourceCount: old.length,
      imported: imported,
      skipped: skipped,
      fotoPending: fotoPending,
      errors: errors
    }
  };
}


function bmnExport_(p, user) {
  var result = bmnList_({ filters: p.filters || {} }, user);
  if (!result.success) return result;
  var rows = result.data || [];
  if (!rows.length) return { success: false, message: 'Tidak ada data BMN untuk diekspor.' };
  var headers = ['No', 'Satker', 'Kode Barang', 'Nama Barang', 'Jenis', 'Tahun', 'Nilai Perolehan', 'Kondisi', 'Status', 'Lokasi'];
  var data = rows.map(function (r, i) {
    return [i + 1, r.satker, r.kodeBarang, r.namaBarang, r.jenis, r.tahunPerolehan, r.nilaiPerolehan, r.kondisi, r.status, r.lokasiBarang];
  });
  var safe = 'BMN_' + Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'yyyyMMdd_HHmm');
  if (p.format === 'pdf') {
    var esc = function (v) { return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
    var table = data.map(function (r) { return '<tr>' + r.map(function (v) { return '<td>' + esc(v) + '</td>'; }).join('') + '</tr>'; }).join('');
    var filters = p.filters || {}, filterLabels = [];
    if (filters.satker) filterLabels.push('Satker: KUA ' + filters.satker);
    if (filters.jenis) filterLabels.push('Jenis: ' + filters.jenis);
    if (filters.kondisi) filterLabels.push('Kondisi: ' + filters.kondisi);
    if (filters.status) filterLabels.push('Status: ' + filters.status);
    if (filters.search) filterLabels.push('Pencarian: ' + filters.search);
    var filterText = filterLabels.length ? filterLabels.join(' | ') : 'Seluruh data';
    var printedAt = Utilities.formatDate(new Date(), Session.getScriptTimeZone() || 'Asia/Jakarta', 'dd MMMM yyyy HH:mm');
    var html = '<html><head><meta charset="utf-8"><style>@page{size:A4 landscape;margin:10mm}body{font:9px Arial;color:#27364b;padding:10px}h2{text-align:center;margin:0 0 4px;font-size:17px}p{margin:3px 0 10px;text-align:center;color:#59677c}table{border-collapse:collapse;width:100%;table-layout:auto}th,td{border:1px solid #cbd3df;padding:5px;text-align:left;vertical-align:top}th{background:#e8eef7;color:#33445e}thead{display:table-header-group}tr{page-break-inside:avoid}</style></head><body><h2>LAPORAN BARANG MILIK NEGARA</h2><p>Kementerian Agama Kabupaten Indramayu<br>Filter: ' + esc(filterText) + '<br>Dicetak: ' + esc(printedAt) + '</p><table><thead><tr>' + headers.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' + table + '</tbody></table></body></html>';
    var pdf = Utilities.newBlob(html, MimeType.HTML, 'bmn.html').getAs(MimeType.PDF).setName(safe + '.pdf');
    return { success: true, fileData: Utilities.base64Encode(pdf.getBytes()), fileName: pdf.getName(), mimeType: 'application/pdf' };
  }
  var tsv = [headers].concat(data).map(function (r) {
    return r.map(function (v) { return String(v == null ? '' : v).replace(/[\t\r\n]/g, ' '); }).join('\t');
  }).join('\n');
  var blob = Utilities.newBlob('\uFEFF' + tsv, 'application/vnd.ms-excel', safe + '.xls');
  return { success: true, fileData: Utilities.base64Encode(blob.getBytes()), fileName: blob.getName(), mimeType: 'application/vnd.ms-excel' };
}
