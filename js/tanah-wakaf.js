/* =====================================================================================
   tanah-wakaf.js: pemetaan tanah wakaf Kankemenag Kabupaten Indramayu.
   Admin: semua KUA, CRUD, dan publikasi. Operator: input/ubah data KUA sendiri.
   Server tetap menjadi penegak hak melalui RLS/trigger pada bop.sql.
   ===================================================================================== */

const TW_KATEGORI = ['Masjid', 'Musala', 'Pendidikan', 'Makam', 'Sosial', 'Pertanian', 'Usaha', 'Lainnya'];
const TW_SERTIFIKAT = ['Sudah Bersertifikat', 'Proses Sertifikasi', 'Belum Bersertifikat', 'Belum Diketahui'];
const TW_WARNA = {
  Masjid: '#2563eb', Musala: '#0d9488', Pendidikan: '#7c3aed', Makam: '#64748b',
  Sosial: '#d97706', Pertanian: '#65a30d', Usaha: '#db2777', Lainnya: '#475569'
};
let TW = { rows: [], kuas: [], map: null, markers: [], info: null, mapType: 'roadmap', filter: { q: '', kategori: '', sertifikat: '', kua: '' }, ep: 0 };

const twIsAdmin = () => me?.role === 'admin';
const twCanManage = () => twIsAdmin() || me?.role === 'operator';
const twKuaName = id => TW.kuas.find(k => Number(k.id) === Number(id))?.nama_kua || '-';
const twPhotoUrl = path => {
  if (!path) return '';
  return sb.storage.from('tanah-wakaf-foto').getPublicUrl(path).data.publicUrl;
};
const twArea = n => Number(n || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 });
const twDate = v => v ? new Date(v + (String(v).length === 10 ? 'T00:00:00' : '')).toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }) : '-';
const twMoney = n => 'Rp ' + Number(n || 0).toLocaleString('id-ID');
const twCanPublish = () => twIsAdmin();

function twLoadGoogleMaps() {
  if (window.google?.maps) return Promise.resolve();
  if (!CFG.mapsKey) return Promise.reject(new Error('Google Maps API Key belum diisi. Isi CFG.mapsKey di js/config.js, lalu aktifkan Maps JavaScript API pada Google Cloud Console.'));
  if (window.__twGoogleMapsPromise) return window.__twGoogleMapsPromise;
  window.__twGoogleMapsPromise = new Promise((resolve, reject) => {
    const old = document.querySelector('script[data-tw-google-maps]');
    if (old) { old.addEventListener('load', resolve, { once: true }); old.addEventListener('error', () => reject(new Error('Google Maps gagal dimuat. Periksa API key dan pembatasan domain.')), { once: true }); return; }
    window.__twGoogleMapsReady = resolve;
    const s = document.createElement('script');
    s.dataset.twGoogleMaps = '1';
    s.async = true;
    s.defer = true;
    s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(CFG.mapsKey) + '&callback=__twGoogleMapsReady&v=weekly';
    s.onerror = () => reject(new Error('Google Maps gagal dimuat. Periksa API key dan pembatasan domain.'));
    document.head.appendChild(s);
  });
  return window.__twGoogleMapsPromise;
}

function twMapOptions(element, publicMode = false) {
  TW.map = new google.maps.Map(element, {
    center: { lat: -6.327, lng: 108.324 },
    zoom: 10,
    mapTypeId: TW.mapType,
    mapTypeControl: false,
    streetViewControl: false,
    fullscreenControl: true,
    clickableIcons: false,
    gestureHandling: 'greedy'
  });
  TW.info = new google.maps.InfoWindow();
  if (!publicMode && twCanManage()) {
    TW.map.addListener('click', e => twOpenForm(null, { lat: e.latLng.lat(), lng: e.latLng.lng() }));
  }
  twDrawMarkers();
}

function twSetMapType(type) {
  TW.mapType = type === 'satellite' ? 'satellite' : 'roadmap';
  if (TW.map) TW.map.setMapTypeId(TW.mapType);
  document.querySelectorAll('[data-tw-maptype]').forEach(b => {
    const on = b.dataset.twMaptype === TW.mapType;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

function twVisibleRows() {
  const q = TW.filter.q.trim().toLocaleLowerCase('id-ID');
  return TW.rows.filter(r => {
    const text = [r.nama_lokasi, r.alamat, r.desa, r.kecamatan, twKuaName(r.kua_id), r.peruntukan, r.nama_nazir].join(' ').toLocaleLowerCase('id-ID');
    return (!q || text.includes(q)) &&
      (!TW.filter.kategori || r.peruntukan === TW.filter.kategori) &&
      (!TW.filter.sertifikat || r.status_sertifikat === TW.filter.sertifikat) &&
      (!TW.filter.kua || Number(r.kua_id) === Number(TW.filter.kua));
  });
}

function twDrawStats() {
  const total = TW.rows.length;
  const area = TW.rows.reduce((n, r) => n + Number(r.luas_m2 || 0), 0);
  const publicCount = TW.rows.filter(r => r.is_published).length;
  const el = $('tw-stats');
  if (!el) return;
  el.innerHTML = [
    ['bx-map-pin', total.toLocaleString('id-ID'), 'Bidang tanah wakaf'],
    ['bx-ruler', twArea(area) + ' m²', 'Total luas terdata'],
    ['bx-globe', publicCount.toLocaleString('id-ID'), 'Sudah dipublikasikan']
  ].map(x => '<div class="tw-stat"><span class="tw-stat-icon"><i class="bx ' + x[0] + '"></i></span><div><b>' + x[1] + '</b><small>' + x[2] + '</small></div></div>').join('');
}

function twDrawList() {
  const el = $('tw-list');
  if (!el) return;
  const rows = twVisibleRows();
  $('tw-result-count').textContent = rows.length.toLocaleString('id-ID') + ' lokasi';
  if (!rows.length) {
    el.innerHTML = '<div class="tw-empty"><i class="bx bx-map"></i><b>Belum ada lokasi yang cocok</b><span>Ubah pencarian atau filter, atau tambahkan titik baru.</span></div>';
    return;
  }
  el.innerHTML = rows.map(r => '<button type="button" class="tw-list-item' + (TW.selected === r.id ? ' selected' : '') + '" data-tw-select="' + r.id + '">' +
    '<span class="tw-dot" style="--tw-dot:' + (TW_WARNA[r.peruntukan] || TW_WARNA.Lainnya) + '"></span>' +
    '<span class="tw-list-copy"><b>' + esc(r.nama_lokasi) + '</b><small>' + esc(r.desa || '-') + ', ' + esc(r.kecamatan || '-') + '</small>' +
    (twIsAdmin() ? '<span class="tw-list-meta">' + esc(twKuaName(r.kua_id)) + '</span>' : '') +
    '<span class="tw-list-meta">' + esc(r.peruntukan) + ' · ' + twArea(r.luas_m2) + ' m²</span></span>' +
    (r.is_published ? '<span class="tw-published-dot" title="Dipublikasikan"><i class="bx bx-globe"></i></span>' : '') +
    '</button>').join('');
}

function twDrawMarkers() {
  if (!TW.map || !window.google?.maps) return;
  TW.markers.forEach(m => m.setMap(null));
  TW.markers = [];
  const rows = twVisibleRows();
  const bounds = new google.maps.LatLngBounds();
  rows.forEach(r => {
    const marker = new google.maps.Marker({
      map: TW.map,
      position: { lat: Number(r.latitude), lng: Number(r.longitude) },
      title: r.nama_lokasi,
      icon: {
        path: google.maps.SymbolPath.CIRCLE,
        fillColor: TW_WARNA[r.peruntukan] || TW_WARNA.Lainnya,
        fillOpacity: 1,
        strokeColor: '#ffffff',
        strokeWeight: 2,
        scale: 8
      }
    });
    marker.addListener('click', () => {
      const html = '<div class="tw-info"><b>' + esc(r.nama_lokasi) + '</b><span>' + esc(r.peruntukan) + ' · ' + twArea(r.luas_m2) + ' m²</span>' +
        '<button class="btn btn-sm btn-primary" type="button" onclick="window.twDetailById(&quot;' + r.id + '&quot;)">Lihat detail</button></div>';
      TW.info.setContent(html);
      TW.info.open({ map: TW.map, anchor: marker });
      TW.selected = r.id;
      twDrawList();
    });
    TW.markers.push(marker);
    bounds.extend(marker.getPosition());
  });
  if (rows.length > 1) TW.map.fitBounds(bounds, 55);
  else if (rows.length === 1) { TW.map.setCenter(bounds.getCenter()); TW.map.setZoom(16); }
}

function twRenderListAndMarkers() {
  twDrawList();
  twDrawMarkers();
}

async function twRefresh() {
  const ep = TW.ep;
  const [kr, rr] = await Promise.all([
    sb.from('kua').select('id,nama_kua,kecamatan,status').order('nama_kua'),
    sb.from('tanah_wakaf').select('*').order('created_at', { ascending: false })
  ]);
  if (!live(ep) || ep !== EP || ep !== TW.ep) return;
  if (kr.error) throw new Error('Gagal memuat daftar KUA: ' + kr.error.message);
  if (rr.error) throw new Error('Gagal memuat data tanah wakaf: ' + rr.error.message);
  TW.kuas = kr.data || [];
  TW.rows = rr.data || [];
  twDrawStats();
  twRenderListAndMarkers();
}

function twKuaOptions(selected) {
  return '<option value="">Pilih KUA…</option>' + TW.kuas.filter(k => k.status === 'aktif' || Number(selected) === Number(k.id)).map(k => '<option value="' + k.id + '"' + (Number(selected) === Number(k.id) ? ' selected' : '') + '>' + esc(k.nama_kua) + (k.status === 'nonaktif' ? ' (Nonaktif)' : '') + '</option>').join('');
}

function twOpenForm(row = null, coords = null) {
  const admin = twIsAdmin();
  const kuaId = row?.kua_id || me.kua_id || '';
  const photoUrl = row?.foto_path ? twPhotoUrl(row.foto_path) : '';
  const form = '<form id="tw-form" class="tw-form">' +
    '<div class="tw-form-intro"><span class="tw-form-icon"><i class="bx bx-map-pin"></i></span><div><b>' + (row ? 'Ubah data tanah wakaf' : 'Tambah titik tanah wakaf') + '</b><small>Pastikan pin berada tepat di bidang tanah yang dicatat.</small></div></div>' +
    '<div id="tw-form-msg"></div>' +
    '<div class="row g-3">' +
    '<div class="col-12"><label class="form-label" for="tw-kua">KUA penanggung jawab <span class="text-danger">*</span></label>' +
    '<select id="tw-kua" class="form-select" required' + (!admin ? ' disabled' : '') + '>' + twKuaOptions(kuaId) + '</select></div>' +
    '<div class="col-12"><label class="form-label" for="tw-name">Nama lokasi / aset wakaf <span class="text-danger">*</span></label>' +
    '<input id="tw-name" class="form-control" maxlength="160" required value="' + esc(row?.nama_lokasi || '') + '" placeholder="Contoh: Tanah Wakaf Masjid Al-Ikhlas"></div>' +
    '<div class="col-md-6"><label class="form-label" for="tw-category">Peruntukan <span class="text-danger">*</span></label><select id="tw-category" class="form-select" required>' +
    TW_KATEGORI.map(x => '<option' + (row?.peruntukan === x ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></div>' +
    '<div class="col-md-6"><label class="form-label" for="tw-area">Luas tanah (m²)</label><input id="tw-area" type="number" min="0" max="999999999" step="0.01" class="form-control" value="' + esc(row?.luas_m2 ?? '') + '" placeholder="Contoh: 250"></div>' +
    '<div class="col-md-6"><label class="form-label" for="tw-desa">Desa / Kelurahan</label><input id="tw-desa" class="form-control" maxlength="120" value="' + esc(row?.desa || '') + '"></div>' +
    '<div class="col-md-6"><label class="form-label" for="tw-kecamatan">Kecamatan <span class="text-danger">*</span></label><input id="tw-kecamatan" class="form-control" maxlength="120" required value="' + esc(row?.kecamatan || TW.kuas.find(k => Number(k.id) === Number(kuaId))?.kecamatan || '') + '"></div>' +
    '<div class="col-12"><label class="form-label" for="tw-address">Alamat / patokan lokasi</label><input id="tw-address" class="form-control" maxlength="240" value="' + esc(row?.alamat || '') + '" placeholder="Nama jalan, RT/RW, atau patokan"></div>' +
    '<div class="col-md-6"><label class="form-label" for="tw-aiw">Nomor AIW / APAIW</label><input id="tw-aiw" class="form-control" maxlength="100" value="' + esc(row?.nomor_aiw || '') + '"></div>' +
    '<div class="col-md-6"><label class="form-label" for="tw-aiw-date">Tanggal AIW / APAIW</label><input id="tw-aiw-date" type="date" class="form-control" value="' + esc(row?.tanggal_aiw || '') + '"></div>' +
    '<div class="col-md-6"><label class="form-label" for="tw-cert">Status sertifikat</label><select id="tw-cert" class="form-select">' +
    TW_SERTIFIKAT.map(x => '<option' + ((row?.status_sertifikat || 'Belum Diketahui') === x ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select></div>' +
    '<div class="col-md-6"><label class="form-label" for="tw-cert-no">Nomor sertifikat</label><input id="tw-cert-no" class="form-control" maxlength="120" value="' + esc(row?.nomor_sertifikat || '') + '"></div>' +
    '<div class="col-md-6"><label class="form-label" for="tw-nazir">Nama nazir / lembaga</label><input id="tw-nazir" class="form-control" maxlength="160" value="' + esc(row?.nama_nazir || '') + '"></div>' +
    '<div class="col-md-6"><label class="form-label" for="tw-photo">Foto lokasi (opsional)</label><input id="tw-photo" type="file" accept="image/jpeg,image/png,image/webp" class="form-control"><small class="form-text">JPG, PNG, atau WebP. Maksimal 5 MB.</small>' +
    (photoUrl ? '<div class="tw-photo-current"><img src="' + esc(photoUrl) + '" alt="Foto lokasi saat ini"><span>Foto saat ini</span></div>' : '') + '</div>' +
    '<div class="col-md-6"><label class="form-label" for="tw-lat">Latitude <span class="text-danger">*</span></label><input id="tw-lat" type="number" step="any" min="-90" max="90" class="form-control" required value="' + esc(coords?.lat ?? row?.latitude ?? '') + '"></div>' +
    '<div class="col-md-6"><label class="form-label" for="tw-lng">Longitude <span class="text-danger">*</span></label><input id="tw-lng" type="number" step="any" min="-180" max="180" class="form-control" required value="' + esc(coords?.lng ?? row?.longitude ?? '') + '"></div>' +
    '<div class="col-12"><label class="form-label" for="tw-desc">Keterangan</label><textarea id="tw-desc" class="form-control" rows="3" maxlength="1500" placeholder="Informasi tambahan tentang tanah wakaf">' + esc(row?.deskripsi || '') + '</textarea></div>' +
    (admin ? '<div class="col-12"><label class="tw-publish-toggle"><input id="tw-publish" type="checkbox"' + (row?.is_published ? ' checked' : '') + '><span><b>Tampilkan pada peta publik</b><small>Centang setelah data diperiksa. Nomor AIW, nomor sertifikat, dan nama nazir tidak ditampilkan ke publik.</small></span></label></div>' : '') +
    '</div><div class="d-flex justify-content-end gap-2 mt-4"><button type="button" class="btn btn-outline-secondary" data-x>Batal</button><button type="submit" class="btn btn-primary" id="tw-save"><i class="bx bx-save me-1"></i>Simpan data</button></div></form>';
  jpDlg(form, d => {
    d.className = 'dlg-lg';
    const f = d.querySelector('#tw-form');
    d.querySelector('[data-x]').onclick = () => d.close();
    d.querySelector('#tw-kua').addEventListener('change', e => {
      const k = TW.kuas.find(x => Number(x.id) === Number(e.target.value));
      if (k && !d.querySelector('#tw-kecamatan').value) d.querySelector('#tw-kecamatan').value = k.kecamatan || '';
    });
    f.onsubmit = async e => {
      e.preventDefault();
      const save = d.querySelector('#tw-save');
      save.disabled = true;
      const msg = d.querySelector('#tw-form-msg');
      const numeric = v => Number(v);
      const lat = numeric(d.querySelector('#tw-lat').value), lng = numeric(d.querySelector('#tw-lng').value);
      const areaValue = d.querySelector('#tw-area').value;
      const area = areaValue === '' ? null : numeric(areaValue);
      const targetKua = admin ? Number(d.querySelector('#tw-kua').value) : Number(me.kua_id);
      const file = d.querySelector('#tw-photo').files[0] || null;
      if (!targetKua || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180 ||
          (area !== null && (!Number.isFinite(area) || area < 0))) {
        save.disabled = false;
        msg.innerHTML = note('Periksa KUA, luas tanah, serta koordinat latitude dan longitude.', 'warning');
        return;
      }
      if (file && (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 5 * 1024 * 1024)) {
        save.disabled = false;
        msg.innerHTML = note('Foto harus berupa JPG, PNG, atau WebP dengan ukuran maksimal 5 MB.', 'warning');
        return;
      }
      const payload = {
        kua_id: targetKua,
        nama_lokasi: d.querySelector('#tw-name').value.trim(),
        peruntukan: d.querySelector('#tw-category').value,
        luas_m2: area,
        desa: d.querySelector('#tw-desa').value.trim() || null,
        kecamatan: d.querySelector('#tw-kecamatan').value.trim(),
        alamat: d.querySelector('#tw-address').value.trim() || null,
        nomor_aiw: d.querySelector('#tw-aiw').value.trim() || null,
        tanggal_aiw: d.querySelector('#tw-aiw-date').value || null,
        status_sertifikat: d.querySelector('#tw-cert').value,
        nomor_sertifikat: d.querySelector('#tw-cert-no').value.trim() || null,
        nama_nazir: d.querySelector('#tw-nazir').value.trim() || null,
        latitude: lat,
        longitude: lng,
        deskripsi: d.querySelector('#tw-desc').value.trim() || null
      };
      if (!payload.nama_lokasi || !payload.kecamatan) {
        save.disabled = false;
        msg.innerHTML = note('Nama lokasi dan kecamatan wajib diisi.', 'warning');
        return;
      }
      if (admin) payload.is_published = d.querySelector('#tw-publish').checked;
      let uploadedPath = null;
      const oldPath = row?.foto_path || null;
      try {
        if (file) {
          const cleanName = file.name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(-80) || 'foto';
          uploadedPath = targetKua + '/' + crypto.randomUUID() + '-' + cleanName;
          const up = await sb.storage.from('tanah-wakaf-foto').upload(uploadedPath, file, { upsert: false, contentType: file.type });
          if (up.error) throw up.error;
          payload.foto_path = uploadedPath;
        }
        let result;
        if (row) {
          result = await sb.from('tanah_wakaf').update(payload).eq('id', row.id).select('id').single();
        } else {
          result = await sb.from('tanah_wakaf').insert(payload).select('id').single();
        }
        if (result.error) throw result.error;
        if (file && oldPath) {
          const removed = await sb.storage.from('tanah-wakaf-foto').remove([oldPath]);
          if (removed.error) jpToast('Data tersimpan, tetapi foto lama belum terhapus: ' + removed.error.message, 'warning');
        }
        d.close();
        await twRefresh();
        jpToast(row ? 'Data tanah wakaf berhasil diperbarui.' : 'Titik tanah wakaf berhasil ditambahkan.');
      } catch (err) {
        if (uploadedPath) await sb.storage.from('tanah-wakaf-foto').remove([uploadedPath]).catch(() => {});
        save.disabled = false;
        msg.innerHTML = note(err.message || 'Data gagal disimpan. Periksa koneksi dan hak akses.', 'danger');
      }
    };
  });
}

function twOpenDetail(row) {
  if (!row) return;
  const photo = row.foto_path ? '<img class="tw-detail-photo" src="' + esc(twPhotoUrl(row.foto_path)) + '" alt="Foto lokasi tanah wakaf">' : '';
  const mapsUrl = 'https://www.google.com/maps?q=' + encodeURIComponent(row.latitude + ',' + row.longitude);
  const detail = '<div class="tw-detail">' +
    '<div class="tw-detail-head"><div><span class="tw-eyebrow">' + esc(row.peruntukan) + '</span><h4>' + esc(row.nama_lokasi) + '</h4><p>' + esc(row.alamat || row.desa || '-') + '</p></div>' +
    '<span class="tw-state ' + (row.is_published ? 'published' : 'private') + '">' + (row.is_published ? 'Publik' : 'Internal') + '</span></div>' +
    photo +
    '<div class="tw-detail-grid">' +
    [['KUA', twKuaName(row.kua_id)], ['Desa / Kelurahan', row.desa || '-'], ['Kecamatan', row.kecamatan || '-'], ['Luas tanah', twArea(row.luas_m2) + ' m²'], ['Status sertifikat', row.status_sertifikat || '-'], ['Nomor sertifikat', row.nomor_sertifikat || '-'], ['Nomor AIW / APAIW', row.nomor_aiw || '-'], ['Tanggal AIW / APAIW', twDate(row.tanggal_aiw)], ['Nazir / lembaga', row.nama_nazir || '-'], ['Latitude', row.latitude], ['Longitude', row.longitude], ['Diperbarui', twDate(row.updated_at?.slice(0, 10))]].
    map(x => '<div><small>' + esc(x[0]) + '</small><b>' + esc(x[1]) + '</b></div>').join('') +
    '</div>' + (row.deskripsi ? '<div class="tw-detail-description"><small>Keterangan</small><p>' + esc(row.deskripsi) + '</p></div>' : '') +
    '<div class="d-flex flex-wrap gap-2 mt-3"><a class="btn btn-outline-primary btn-sm" href="' + mapsUrl + '" target="_blank" rel="noopener"> <i class="bx bx-map-alt me-1"></i>Buka di Google Maps</a>' +
    '<button class="btn btn-outline-secondary btn-sm" type="button" data-tw-copy="' + row.id + '"><i class="bx bx-copy me-1"></i>Salin koordinat</button></div>' +
    '<div class="d-flex flex-wrap justify-content-end gap-2 mt-4">' +
    '<button type="button" class="btn btn-outline-secondary" data-x>Tutup</button>' +
    ((twIsAdmin() || (me?.role === 'operator' && !row.is_published)) ? '<button type="button" class="btn btn-primary" data-tw-edit="' + row.id + '"><i class="bx bx-edit me-1"></i>Edit</button>' : '') +
    (twIsAdmin() ? '<button type="button" class="btn btn-outline-danger" data-tw-delete="' + row.id + '"><i class="bx bx-trash me-1"></i>Hapus</button>' : '') +
    '</div></div>';
  jpDlg(detail, d => {
    d.className = 'dlg-lg';
    d.querySelector('[data-x]').onclick = () => d.close();
    d.querySelector('[data-tw-copy]').onclick = () => {
      navigator.clipboard?.writeText(row.latitude + ', ' + row.longitude).then(() => jpToast('Koordinat berhasil disalin.')).catch(() => jpToast('Tidak dapat menyalin koordinat.', 'warning'));
    };
    d.querySelector('[data-tw-edit]')?.addEventListener('click', () => { d.close(); twOpenForm(row); });
    d.querySelector('[data-tw-delete]')?.addEventListener('click', () => twDelete(row));
  });
}

async function twDelete(row) {
  jpAsk('Hapus data tanah wakaf?', 'Data "' + row.nama_lokasi + '" akan dihapus permanen. Foto lokasi terkait juga akan dihapus. Tindakan ini hanya dapat dilakukan Admin.', 'Hapus data', async () => {
    const { data, error } = await sb.from('tanah_wakaf').delete().eq('id', row.id).select('id');
    if (error) throw error;
    if (!data?.length) throw new Error('Data tidak ditemukan atau sudah dihapus.');
    if (row.foto_path) {
      const rm = await sb.storage.from('tanah-wakaf-foto').remove([row.foto_path]);
      if (rm.error) jpToast('Data terhapus, tetapi foto belum terhapus: ' + rm.error.message, 'warning');
    }
    await twRefresh();
    jpToast('Data tanah wakaf berhasil dihapus.');
  }, true);
}

async function pageTanahWakaf() {
  TW.ep = EP;
  TW.selected = null;
  if (!twCanManage()) {
    $('view').innerHTML = '<div class="alert alert-warning">Menu Tanah Wakaf hanya tersedia untuk Admin dan Operator KUA.</div>';
    return;
  }
  $('view').innerHTML = '<div class="tw-page">' +
    '<div class="tw-heading"><div><span class="tw-eyebrow">BIMASATU · KEMASJIDAN</span><h3>Pemetaan Tanah Wakaf</h3><p>Inventarisasi lokasi, luas, peruntukan, dan status sertifikasi tanah wakaf Kabupaten Indramayu.</p></div>' +
    '<div class="tw-heading-actions"><a class="btn btn-outline-primary" href="tanah-wakaf.html" target="_blank" rel="noopener"><i class="bx bx-globe me-1"></i>Peta Publik</a>' +
    (twCanManage() ? '<button class="btn btn-primary" id="tw-add"><i class="bx bx-plus me-1"></i>Tambah Lokasi</button>' : '') + '</div></div>' +
    '<div id="tw-alert"></div><div id="tw-stats" class="tw-stats"></div>' +
    '<div class="tw-workspace"><aside class="tw-side-panel">' +
    '<div class="tw-panel-title"><div><b>Daftar lokasi</b><small id="tw-result-count">Memuat…</small></div><button class="btn btn-sm btn-icon btn-outline-secondary" id="tw-refresh" title="Muat ulang data"><i class="bx bx-refresh"></i></button></div>' +
    '<div class="tw-filters"><input id="tw-search" class="form-control" type="search" placeholder="Cari nama, desa, kecamatan…">' +
    '<select id="tw-filter-cat" class="form-select"><option value="">Semua peruntukan</option>' + TW_KATEGORI.map(x => '<option>' + x + '</option>').join('') + '</select>' +
    '<select id="tw-filter-cert" class="form-select"><option value="">Semua status sertifikat</option>' + TW_SERTIFIKAT.map(x => '<option>' + x + '</option>').join('') + '</select>' +
    (twIsAdmin() ? '<select id="tw-filter-kua" class="form-select"><option value="">Semua KUA</option></select>' : '') + '</div>' +
    '<div id="tw-list" class="tw-list"><div class="tw-loading"><span class="spinner-border spinner-border-sm"></span> Memuat data lokasi…</div></div>' +
    '<div class="tw-side-foot"><i class="bx bx-info-circle"></i> Klik peta untuk menentukan koordinat titik baru.</div></aside>' +
    '<section class="tw-map-panel"><div class="tw-map-toolbar"><div><b>Peta Kabupaten Indramayu</b><small>Pin berwarna menunjukkan peruntukan tanah wakaf</small></div>' +
    '<div class="btn-group btn-group-sm" role="group" aria-label="Jenis peta"><button type="button" class="btn btn-outline-secondary active" data-tw-maptype="roadmap" aria-pressed="true">Map</button><button type="button" class="btn btn-outline-secondary" data-tw-maptype="satellite" aria-pressed="false">Satellite</button></div></div>' +
    '<div id="tw-map" class="tw-map"><div class="tw-map-wait"><span class="spinner-border"></span><b>Menyiapkan peta…</b></div></div>' +
    '<div class="tw-map-foot"><span><i class="bx bx-mouse"></i> Klik peta untuk menambahkan titik</span><span><i class="bx bx-current-location"></i> Koordinat dapat disesuaikan pada formulir</span></div></section></div>' +
    '<div class="tw-legend">' + TW_KATEGORI.map(x => '<span><i style="--tw-dot:' + TW_WARNA[x] + '"></i>' + x + '</span>').join('') + '</div></div>';

  $('tw-add').onclick = () => twOpenForm();
  $('tw-refresh').onclick = async () => {
    $('tw-refresh').disabled = true;
    try { await twRefresh(); jpToast('Data tanah wakaf diperbarui.'); }
    catch (e) { $('tw-alert').innerHTML = note(e.message); }
    $('tw-refresh').disabled = false;
  };
  $('tw-search').oninput = e => { TW.filter.q = e.target.value; twRenderListAndMarkers(); };
  $('tw-filter-cat').onchange = e => { TW.filter.kategori = e.target.value; twRenderListAndMarkers(); };
  $('tw-filter-cert').onchange = e => { TW.filter.sertifikat = e.target.value; twRenderListAndMarkers(); };
  if (twIsAdmin()) {
    $('tw-filter-kua').innerHTML = '<option value="">Semua KUA</option>' + TW.kuas.map(k => '<option value="' + k.id + '">' + esc(k.nama_kua) + '</option>').join('');
    $('tw-filter-kua').onchange = e => { TW.filter.kua = e.target.value; twRenderListAndMarkers(); };
  }
  $('tw-list').onclick = e => {
    const b = e.target.closest('[data-tw-select]');
    if (!b) return;
    const r = TW.rows.find(x => x.id === b.dataset.twSelect);
    if (!r) return;
    TW.selected = r.id;
    twRenderListAndMarkers();
    if (TW.map) { TW.map.panTo({ lat: Number(r.latitude), lng: Number(r.longitude) }); TW.map.setZoom(Math.max(TW.map.getZoom() || 12, 16)); }
    twOpenDetail(r);
  };
  document.querySelectorAll('[data-tw-maptype]').forEach(b => b.onclick = () => twSetMapType(b.dataset.twMaptype));
  window.twDetailById = id => twOpenDetail(TW.rows.find(x => x.id === id));
  try {
    await twRefresh();
    if (!live(TW.ep) || TW.ep !== EP) return;
    await twLoadGoogleMaps();
    if (!live(TW.ep) || TW.ep !== EP) return;
    twMapOptions($('tw-map'));
    twSetMapType(TW.mapType);
  } catch (e) {
    const msg = e.message || 'Gagal menyiapkan halaman Tanah Wakaf.';
    $('tw-alert').innerHTML = note(msg + (msg.includes('API Key') ? ' Halaman daftar data tetap dapat digunakan.' : ''), 'warning');
    $('tw-map').innerHTML = '<div class="tw-map-wait"><i class="bx bx-map-alt"></i><b>Peta belum tersedia</b><span>' + esc(msg) + '</span></div>';
  }
}

Object.assign(pages, { wakaf: pageTanahWakaf });
