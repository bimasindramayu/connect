/* Public read-only map for published waqf land records. No authentication is required. */
const twPubCategory = ['Masjid', 'Musala', 'Pendidikan', 'Makam', 'Sosial', 'Pertanian', 'Usaha', 'Lainnya'];
const twPubColors = {
  Masjid: '#2563eb', Musala: '#0d9488', Pendidikan: '#7c3aed', Makam: '#64748b',
  Sosial: '#d97706', Pertanian: '#65a30d', Usaha: '#db2777', Lainnya: '#475569'
};
let twPub = { client: null, rows: [], map: null, baseLayer: null, markers: [], mapType: 'roadmap', q: '', category: '', selected: null };

const TW_PUB_TILE_SOURCE = {
  roadmap: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    maxNativeZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
  },
  satellite: {
    url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg',
    maxNativeZoom: 14,
    attribution: '<a href="https://cloudless.eox.at/">EOxCloudless</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)'
  }
};

const twPubEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const twPubArea = n => Number(n || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 });
const twPubPhoto = path => path ? twPub.client.storage.from('tanah-wakaf-foto').getPublicUrl(path).data.publicUrl : '';

function twPubLoadLeaflet() {
  if (window.L && typeof L.map === 'function') return Promise.resolve();
  return Promise.reject(new Error('Pustaka peta Leaflet belum berhasil dimuat. Periksa koneksi internet dan CDN.'));
}

function twPubFiltered() {
  const q = twPub.q.trim().toLocaleLowerCase('id-ID');
  return twPub.rows.filter(r => {
    const text = [r.nama_lokasi, r.alamat, r.desa, r.kecamatan, r.peruntukan].join(' ').toLocaleLowerCase('id-ID');
    return (!q || text.includes(q)) && (!twPub.category || r.peruntukan === twPub.category);
  });
}

function twPubStats() {
  const total = twPub.rows.length;
  const area = twPub.rows.reduce((n, r) => n + Number(r.luas_m2 || 0), 0);
  const districts = new Set(twPub.rows.map(r => r.kecamatan).filter(Boolean)).size;
  document.getElementById('tw-pub-stats').innerHTML = [
    ['bx-map-pin', total.toLocaleString('id-ID'), 'Titik dipublikasikan'],
    ['bx-ruler', twPubArea(area) + ' m²', 'Total luas terdata'],
    ['bx-buildings', districts.toLocaleString('id-ID'), 'Kecamatan']
  ].map(x => '<div class="tw-stat"><span class="tw-stat-icon"><i class="bx ' + x[0] + '"></i></span><div><b>' + x[1] + '</b><small>' + x[2] + '</small></div></div>').join('');
}

function twPubDrawList() {
  const el = document.getElementById('tw-pub-list');
  const rows = twPubFiltered();
  document.getElementById('tw-pub-count').textContent = rows.length.toLocaleString('id-ID') + ' lokasi';
  if (!rows.length) {
    el.innerHTML = '<div class="tw-empty"><i class="bx bx-map"></i><b>Belum ada titik yang cocok</b><span>Coba kata kunci atau kategori lain.</span></div>';
    return;
  }
  el.innerHTML = rows.map(r => '<button type="button" class="tw-list-item' + (twPub.selected === r.id ? ' selected' : '') + '" data-tw-pub-select="' + r.id + '">' +
    '<span class="tw-dot" style="--tw-dot:' + (twPubColors[r.peruntukan] || twPubColors.Lainnya) + '"></span>' +
    '<span class="tw-list-copy"><b>' + twPubEsc(r.nama_lokasi) + '</b><small>' + twPubEsc(r.desa || '-') + ', ' + twPubEsc(r.kecamatan || '-') + '</small>' +
    '<span class="tw-list-meta">' + twPubEsc(r.peruntukan) + ' · ' + twPubArea(r.luas_m2) + ' m²</span></span></button>').join('');
}

function twPubOpenDetail(r) {
  if (!r) return;
  twPub.selected = r.id;
  const photo = r.foto_path ? '<img class="tw-detail-photo" src="' + twPubEsc(twPubPhoto(r.foto_path)) + '" alt="Foto lokasi tanah wakaf">' : '';
  const mapsUrl = 'https://www.openstreetmap.org/?mlat=' + encodeURIComponent(r.latitude) + '&mlon=' + encodeURIComponent(r.longitude) + '#map=18/' + encodeURIComponent(r.latitude) + '/' + encodeURIComponent(r.longitude);
  const el = document.getElementById('tw-pub-detail');
  el.classList.remove('d-none');
  el.innerHTML = '<div class="tw-detail">' +
    '<div class="tw-detail-head"><div><span class="tw-eyebrow">' + twPubEsc(r.peruntukan) + '</span><h4>' + twPubEsc(r.nama_lokasi) + '</h4><p>' + twPubEsc(r.alamat || r.desa || '-') + '</p></div>' +
    '<button class="btn btn-sm btn-outline-secondary" type="button" id="tw-pub-close" aria-label="Tutup detail"><i class="bx bx-x"></i></button></div>' + photo +
    '<div class="tw-detail-grid">' +
    [['Desa / Kelurahan', r.desa || '-'], ['Kecamatan', r.kecamatan || '-'], ['Luas tanah', twPubArea(r.luas_m2) + ' m²'], ['Peruntukan', r.peruntukan || '-'], ['Status sertifikat', r.status_sertifikat || 'Belum diketahui'], ['Latitude', r.latitude], ['Longitude', r.longitude]].
      map(x => '<div><small>' + twPubEsc(x[0]) + '</small><b>' + twPubEsc(x[1]) + '</b></div>').join('') +
    '</div>' + (r.deskripsi ? '<div class="tw-detail-description"><small>Keterangan</small><p>' + twPubEsc(r.deskripsi) + '</p></div>' : '') +
    '<div class="mt-3"><a class="btn btn-sm btn-outline-primary" href="' + mapsUrl + '" target="_blank" rel="noopener"><i class="bx bx-map-alt me-1"></i>Buka di OpenStreetMap</a></div></div>';
  document.getElementById('tw-pub-close').onclick = () => el.classList.add('d-none');
  twPubDrawList();
}

function twPubDrawMarkers() {
  if (!twPub.map || !window.L) return;
  twPub.markers.forEach(m => m.remove());
  twPub.markers = [];
  const rows = twPubFiltered();
  const bounds = L.latLngBounds([]);
  rows.forEach(r => {
    const marker = L.circleMarker([Number(r.latitude), Number(r.longitude)], {
      radius: 8,
      color: '#ffffff',
      weight: 2,
      fillColor: twPubColors[r.peruntukan] || twPubColors.Lainnya,
      fillOpacity: 1
    }).addTo(twPub.map);
    marker.bindPopup(
      '<div class="tw-info"><b>' + twPubEsc(r.nama_lokasi) + '</b><span>' + twPubEsc(r.peruntukan) + ' · ' + twPubArea(r.luas_m2) + ' m²</span>' +
      '<button class="btn btn-sm btn-primary" type="button" onclick="window.twPublicSelectId(&quot;' + r.id + '&quot;)">Lihat detail</button></div>'
    );
    marker.on('click', () => twPubOpenDetail(r));
    twPub.markers.push(marker);
    bounds.extend([Number(r.latitude), Number(r.longitude)]);
  });
  if (rows.length > 1 && bounds.isValid()) twPub.map.fitBounds(bounds, { padding: [35, 35], maxZoom: 16 });
  else if (rows.length === 1) twPub.map.setView([Number(rows[0].latitude), Number(rows[0].longitude)], 16);
}

function twPubMapType(type) {
  twPub.mapType = type === 'satellite' ? 'satellite' : 'roadmap';
  if (twPub.map) {
    if (twPub.baseLayer) twPub.map.removeLayer(twPub.baseLayer);
    const source = TW_PUB_TILE_SOURCE[twPub.mapType];
    twPub.baseLayer = L.tileLayer(source.url, {
      maxZoom: 19,
      maxNativeZoom: source.maxNativeZoom,
      attribution: source.attribution,
      updateWhenIdle: true,
      keepBuffer: 2
    }).addTo(twPub.map);
  }
  const sourceNote = document.getElementById('tw-pub-map-source-note');
  if (sourceNote) sourceNote.textContent = twPub.mapType === 'satellite'
    ? 'Citra satelit Sentinel-2 tahun 2016 · resolusi sekitar 10 m'
    : 'Peta jalan OpenStreetMap';
  document.querySelectorAll('[data-tw-pub-maptype]').forEach(b => {
    const on = b.dataset.twPubMaptype === twPub.mapType;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
}

async function twPubInit() {
  const alert = document.getElementById('tw-pub-alert');
  try {
    if (!CFG.url || !CFG.key) throw new Error('Konfigurasi Supabase belum tersedia.');
    twPub.client = supabase.createClient(CFG.url, CFG.key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
    });
    const { data, error } = await twPub.client.from('tanah_wakaf_publik').select('*').order('kecamatan').order('nama_lokasi');
    if (error) throw error;
    twPub.rows = data || [];
    twPubStats();
    twPubDrawList();
    document.getElementById('tw-pub-search').oninput = e => { twPub.q = e.target.value; twPubDrawList(); twPubDrawMarkers(); };
    document.getElementById('tw-pub-category').onchange = e => { twPub.category = e.target.value; twPubDrawList(); twPubDrawMarkers(); };
    document.getElementById('tw-pub-list').onclick = e => {
      const b = e.target.closest('[data-tw-pub-select]');
      if (!b) return;
      const r = twPub.rows.find(x => x.id === b.dataset.twPubSelect);
      if (!r) return;
      twPubOpenDetail(r);
      if (twPub.map) { twPub.map.setView([Number(r.latitude), Number(r.longitude)], Math.max(twPub.map.getZoom() || 12, 16)); }
    };
    document.querySelectorAll('[data-tw-pub-maptype]').forEach(b => b.onclick = () => twPubMapType(b.dataset.twPubMaptype));
    window.twPublicSelectId = id => twPubOpenDetail(twPub.rows.find(x => x.id === id));
    await twPubLoadLeaflet();
    const mapElement = document.getElementById('tw-pub-map');
    mapElement.replaceChildren();
    twPub.map = L.map(mapElement, { zoomControl: true, scrollWheelZoom: true }).setView([-6.327, 108.324], 10);
    twPubMapType(twPub.mapType);
    twPubDrawMarkers();
  } catch (e) {
    alert.innerHTML = '<div class="alert alert-warning">' + twPubEsc(e.message || 'Peta gagal dimuat.') + '</div>';
    const map = document.getElementById('tw-pub-map');
    if (map && !window.L) map.innerHTML = '<div class="tw-map-wait"><i class="bx bx-map-alt"></i><b>Peta belum tersedia</b><span>' + twPubEsc(e.message || '') + '</span></div>';
  }
}

document.addEventListener('DOMContentLoaded', twPubInit);
