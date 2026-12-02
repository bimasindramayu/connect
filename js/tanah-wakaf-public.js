/* Public read-only map for published waqf land records. No authentication is required. */
const twPubCategory = ['Masjid', 'Musala', 'Pendidikan', 'Makam', 'Sosial', 'Pertanian', 'Usaha', 'Lainnya'];
const twPubColors = {
  Masjid: '#2563eb', Musala: '#0d9488', Pendidikan: '#7c3aed', Makam: '#64748b',
  Sosial: '#d97706', Pertanian: '#65a30d', Usaha: '#db2777', Lainnya: '#475569'
};
let twPub = { client: null, rows: [], map: null, markers: [], info: null, mapType: 'roadmap', q: '', category: '', selected: null };

const twPubEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]));
const twPubArea = n => Number(n || 0).toLocaleString('id-ID', { maximumFractionDigits: 2 });
const twPubPhoto = path => path ? twPub.client.storage.from('tanah-wakaf-foto').getPublicUrl(path).data.publicUrl : '';

function twPubLoadMaps() {
  if (window.google?.maps) return Promise.resolve();
  if (!CFG.mapsKey) return Promise.reject(new Error('Peta belum dapat ditampilkan karena Google Maps API Key belum dikonfigurasi. Daftar lokasi tetap dapat dilihat.'));
  if (window.__twPubMapPromise) return window.__twPubMapPromise;
  window.__twPubMapPromise = new Promise((resolve, reject) => {
    window.__twPubMapsReady = resolve;
    const s = document.createElement('script');
    s.async = true;
    s.defer = true;
    s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(CFG.mapsKey) + '&callback=__twPubMapsReady&v=weekly';
    s.onerror = () => reject(new Error('Google Maps tidak dapat dimuat. Periksa API key, billing, dan pembatasan domain.'));
    document.head.appendChild(s);
  });
  return window.__twPubMapPromise;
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
  const mapsUrl = 'https://www.google.com/maps?q=' + encodeURIComponent(r.latitude + ',' + r.longitude);
  const el = document.getElementById('tw-pub-detail');
  el.classList.remove('d-none');
  el.innerHTML = '<div class="tw-detail">' +
    '<div class="tw-detail-head"><div><span class="tw-eyebrow">' + twPubEsc(r.peruntukan) + '</span><h4>' + twPubEsc(r.nama_lokasi) + '</h4><p>' + twPubEsc(r.alamat || r.desa || '-') + '</p></div>' +
    '<button class="btn btn-sm btn-outline-secondary" type="button" id="tw-pub-close" aria-label="Tutup detail"><i class="bx bx-x"></i></button></div>' + photo +
    '<div class="tw-detail-grid">' +
    [['Desa / Kelurahan', r.desa || '-'], ['Kecamatan', r.kecamatan || '-'], ['Luas tanah', twPubArea(r.luas_m2) + ' m²'], ['Peruntukan', r.peruntukan || '-'], ['Status sertifikat', r.status_sertifikat || 'Belum diketahui'], ['Latitude', r.latitude], ['Longitude', r.longitude]].
      map(x => '<div><small>' + twPubEsc(x[0]) + '</small><b>' + twPubEsc(x[1]) + '</b></div>').join('') +
    '</div>' + (r.deskripsi ? '<div class="tw-detail-description"><small>Keterangan</small><p>' + twPubEsc(r.deskripsi) + '</p></div>' : '') +
    '<div class="mt-3"><a class="btn btn-sm btn-outline-primary" href="' + mapsUrl + '" target="_blank" rel="noopener"><i class="bx bx-map-alt me-1"></i>Buka di Google Maps</a></div></div>';
  document.getElementById('tw-pub-close').onclick = () => el.classList.add('d-none');
  twPubDrawList();
}

function twPubDrawMarkers() {
  if (!twPub.map || !window.google?.maps) return;
  twPub.markers.forEach(m => m.setMap(null));
  twPub.markers = [];
  const rows = twPubFiltered();
  const bounds = new google.maps.LatLngBounds();
  rows.forEach(r => {
    const marker = new google.maps.Marker({
      map: twPub.map,
      position: { lat: Number(r.latitude), lng: Number(r.longitude) },
      title: r.nama_lokasi,
      icon: { path: google.maps.SymbolPath.CIRCLE, fillColor: twPubColors[r.peruntukan] || twPubColors.Lainnya,
        fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2, scale: 8 }
    });
    marker.addListener('click', () => {
      twPub.info.setContent('<div class="tw-info"><b>' + twPubEsc(r.nama_lokasi) + '</b><span>' + twPubEsc(r.peruntukan) + ' · ' + twPubArea(r.luas_m2) + ' m²</span>' +
        '<button class="btn btn-sm btn-primary" type="button" onclick="window.twPublicSelectId(&quot;' + r.id + '&quot;)">Lihat detail</button></div>');
      twPub.info.open({ map: twPub.map, anchor: marker });
      twPubOpenDetail(r);
    });
    twPub.markers.push(marker);
    bounds.extend(marker.getPosition());
  });
  if (rows.length > 1) twPub.map.fitBounds(bounds, 55);
  else if (rows.length === 1) { twPub.map.setCenter(bounds.getCenter()); twPub.map.setZoom(16); }
}

function twPubMapType(type) {
  twPub.mapType = type === 'satellite' ? 'satellite' : 'roadmap';
  if (twPub.map) twPub.map.setMapTypeId(twPub.mapType);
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
      if (twPub.map) { twPub.map.panTo({ lat: Number(r.latitude), lng: Number(r.longitude) }); twPub.map.setZoom(Math.max(twPub.map.getZoom() || 12, 16)); }
    };
    document.querySelectorAll('[data-tw-pub-maptype]').forEach(b => b.onclick = () => twPubMapType(b.dataset.twPubMaptype));
    window.twPublicSelectId = id => twPubOpenDetail(twPub.rows.find(x => x.id === id));
    await twPubLoadMaps();
    twPub.map = new google.maps.Map(document.getElementById('tw-pub-map'), {
      center: { lat: -6.327, lng: 108.324 }, zoom: 10, mapTypeId: twPub.mapType,
      mapTypeControl: false, streetViewControl: false, fullscreenControl: true, clickableIcons: false
    });
    twPub.info = new google.maps.InfoWindow();
    twPubDrawMarkers();
    twPubMapType(twPub.mapType);
  } catch (e) {
    alert.innerHTML = '<div class="alert alert-warning">' + twPubEsc(e.message || 'Peta gagal dimuat.') + '</div>';
    const map = document.getElementById('tw-pub-map');
    if (map && !window.google?.maps) map.innerHTML = '<div class="tw-map-wait"><i class="bx bx-map-alt"></i><b>Peta belum tersedia</b><span>' + twPubEsc(e.message || '') + '</span></div>';
  }
}

document.addEventListener('DOMContentLoaded', twPubInit);
