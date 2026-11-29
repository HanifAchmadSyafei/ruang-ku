/* ==========================================================
   RuangKu – Sistem Reservasi Ruangan
   JavaScript native (tanpa framework). Bootstrap dipakai untuk
   komponen: modal, toast, offcanvas, grid, dan validasi form.
   Data disimpan di localStorage browser.
   ========================================================== */
(() => {
  'use strict';

  /* ---------------------------------------------------------
     1. Konstanta & helper
     --------------------------------------------------------- */
  const STORAGE_KEY = 'ruangku:v1';
  const DAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat'];
  const SLOTS = [['07:00', '09:00'], ['09:00', '11:00'], ['11:00', '13:00'], ['13:00', '15:00'], ['15:00', '17:00']];
  const BOOKING_CLASS = { Disetujui: 'ok', Menunggu: 'wt', Ditolak: 'no' };
  const ROOM_CLASS = { Tersedia: 'ok', Terpakai: 'no', Perawatan: 'wt' };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const esc = (value) =>
    String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const pad = (n) => String(n).padStart(2, '0');
  const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseISO = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const fmtDate = (s) => parseISO(s).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
  const fmtDayMonth = (d) => d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
  const toMinutes = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const overlaps = (aStart, aEnd, bStart, bEnd) => toMinutes(aStart) < toMinutes(bEnd) && toMinutes(bStart) < toMinutes(aEnd);
  const badge = (text, cls) => `<span class="bd ${cls}">${esc(text)}</span>`;

  /* ---------------------------------------------------------
     2. Data (localStorage) + data contoh
     --------------------------------------------------------- */

  // Senin pada minggu yang ditampilkan. Sabtu/Minggu otomatis menampilkan minggu depan.
  function weekStart(offset = 0) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    const day = d.getDay();
    const diff = day === 0 ? 1 : day === 6 ? 2 : 1 - day;
    d.setDate(d.getDate() + diff + offset * 7);
    return d;
  }

  function seed() {
    const monday = weekStart(0);
    const dayISO = (n) => { const d = new Date(monday); d.setDate(d.getDate() + n); return toISO(d); };
    const b = (id, room, name, day, start, end, participants, purpose, status) =>
      ({ id, room, name, date: dayISO(day), start, end, participants, purpose, status });

    return {
      nextBookingId: 8,
      rooms: [
        { code: 'R-01', name: 'Lab Komputer 1', capacity: 40, facilities: 'Proyektor, AC, PC', status: 'Tersedia' },
        { code: 'R-02', name: 'Ruang Rapat A', capacity: 12, facilities: 'TV, AC, Whiteboard', status: 'Terpakai' },
        { code: 'R-03', name: 'Aula', capacity: 200, facilities: 'Sound, Panggung', status: 'Tersedia' },
        { code: 'R-04', name: 'Ruang Kelas 3.1', capacity: 35, facilities: 'Proyektor, AC', status: 'Tersedia' },
        { code: 'R-05', name: 'Lab Komputer 2', capacity: 30, facilities: 'AC, PC', status: 'Tersedia' },
        { code: 'R-06', name: 'Ruang Rapat B', capacity: 8, facilities: 'TV, Whiteboard', status: 'Perawatan' }
      ],
      bookings: [
        b(1, 'R-01', 'Budi Santoso', 0, '07:00', '09:00', 32, 'Praktikum pemrograman web', 'Disetujui'),
        b(2, 'R-02', 'Maya Anggraini', 0, '13:00', '15:00', 8, 'Rapat dosen', 'Disetujui'),
        b(3, 'R-03', 'Andi Pratama', 2, '09:00', '11:00', 150, 'Seminar kewirausahaan', 'Disetujui'),
        b(4, 'R-04', 'Rizky Maulana', 1, '15:00', '17:00', 30, 'Kelas pengganti', 'Disetujui'),
        b(5, 'R-02', 'Dewi Lestari', 1, '11:00', '13:00', 10, 'Rapat koordinasi panitia', 'Menunggu'),
        b(6, 'R-01', 'Siti Rahmawati', 4, '07:00', '09:00', 30, 'Ujian praktik', 'Menunggu'),
        b(7, 'R-03', 'Hendra Wijaya', 3, '13:00', '15:00', 80, 'Latihan paduan suara', 'Ditolak')
      ]
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.rooms) && Array.isArray(parsed.bookings)) return parsed;
      }
    } catch (err) { /* abaikan, pakai data contoh */ }
    return seed();
  }

  let db = load();
  const save = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(db)); } catch (err) { /* penyimpanan penuh/diblokir */ } };

  const roomByCode = (code) => db.rooms.find((r) => r.code === code);
  const roomName = (code) => (roomByCode(code) || {}).name || code;
  const pendingCount = () => db.bookings.filter((x) => x.status === 'Menunggu').length;

  // Reservasi yang bentrok dengan waktu yang diminta (Ditolak tidak dihitung).
  function findConflicts(room, date, start, end, { excludeId = null, onlyApproved = false } = {}) {
    return db.bookings.filter((x) =>
      x.id !== excludeId &&
      x.room === room &&
      x.date === date &&
      (onlyApproved ? x.status === 'Disetujui' : x.status !== 'Ditolak') &&
      overlaps(x.start, x.end, start, end)
    );
  }

  /* ---------------------------------------------------------
     3. Komponen UI bersama: toast, konfirmasi, detail
     --------------------------------------------------------- */
  function toast(message, type = 'success') {
    const el = document.createElement('div');
    el.className = `toast align-items-center border-0 text-bg-${type}`;
    el.setAttribute('role', type === 'danger' ? 'alert' : 'status');
    el.innerHTML = `<div class="d-flex"><div class="toast-body">${esc(message)}</div>
      <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast" aria-label="Tutup"></button></div>`;
    $('#toasts').appendChild(el);
    el.addEventListener('hidden.bs.toast', () => el.remove());
    bootstrap.Toast.getOrCreateInstance(el, { delay: 4000 }).show();
  }

  let onConfirm = null;
  function confirmDialog({ title, message, okLabel = 'Ya, lanjutkan', onOk }) {
    $('#confirmTitle').textContent = title;
    $('#confirmBody').textContent = message;
    $('#confirmOk').textContent = okLabel;
    onConfirm = onOk;
    bootstrap.Modal.getOrCreateInstance($('#confirmModal')).show();
  }

  function showDetail(id) {
    const x = db.bookings.find((item) => item.id === id);
    if (!x) return;
    $('#detailBody').innerHTML = `
      <dl class="detail mb-0">
        <dt>Ruangan</dt><dd>${esc(roomName(x.room))} (${esc(x.room)})</dd>
        <dt>Pemesan</dt><dd>${esc(x.name)}</dd>
        <dt>Waktu</dt><dd>${esc(fmtDate(x.date))}, ${esc(x.start)}–${esc(x.end)}</dd>
        <dt>Jumlah peserta</dt><dd>${esc(x.participants)} orang</dd>
        <dt>Keperluan</dt><dd>${esc(x.purpose)}</dd>
        <dt>Status</dt><dd class="mb-0">${badge(x.status, BOOKING_CLASS[x.status])}</dd>
      </dl>`;
    bootstrap.Modal.getOrCreateInstance($('#detailModal')).show();
  }

  function updateNavBadge() {
    const n = pendingCount();
    const el = $('#navPending');
    el.textContent = n;
    el.classList.toggle('d-none', n === 0);
  }

  /* ---------------------------------------------------------
     4. Halaman: Dashboard
     --------------------------------------------------------- */
  function pageDashboard() {
    const now = new Date();
    const today = toISO(now);
    const nowTime = `${pad(now.getHours())}:${pad(now.getMinutes())}`;

    const busyNow = new Set(
      db.bookings
        .filter((x) => x.status === 'Disetujui' && x.date === today && toMinutes(x.start) <= toMinutes(nowTime) && toMinutes(nowTime) < toMinutes(x.end))
        .map((x) => x.room)
    );

    const stats = [
      { label: 'Total Ruangan', value: db.rooms.length, href: '#/ruangan' },
      { label: 'Booking Hari Ini', value: db.bookings.filter((x) => x.date === today && x.status !== 'Ditolak').length, href: '#/jadwal' },
      { label: 'Menunggu Persetujuan', value: pendingCount(), href: '#/persetujuan' },
      { label: 'Ruangan Kosong Saat Ini', value: db.rooms.filter((r) => r.status === 'Tersedia' && !busyNow.has(r.code)).length, href: '#/ruangan' }
    ];

    const recent = [...db.bookings].sort((a, b) => b.id - a.id).slice(0, 5);

    const rows = recent.length
      ? recent.map((x) => `
          <tr>
            <td>${esc(roomName(x.room))}</td>
            <td>${esc(x.name)}</td>
            <td>${esc(fmtDate(x.date))}</td>
            <td>${esc(x.start)}–${esc(x.end)}</td>
            <td>${badge(x.status, BOOKING_CLASS[x.status])}</td>
          </tr>`).join('')
      : '<tr class="empty-row"><td colspan="5">Belum ada reservasi. Klik “Booking Baru” untuk membuat yang pertama.</td></tr>';

    return {
      title: 'Dashboard',
      html: `
        <div class="hd">
          <h1>Dashboard</h1>
          <a class="btn btn-primary" href="#/booking">+ Booking Baru</a>
        </div>
        <div class="row g-3 mb-3">
          ${stats.map((s) => `
            <div class="col-6 col-xl-3">
              <a class="card-box stat" href="${s.href}"><span>${esc(s.label)}</span><p>${s.value}</p></a>
            </div>`).join('')}
        </div>
        <div class="card-box">
          <b class="d-block mb-2">Reservasi Terbaru</b>
          <div class="table-responsive">
            <table class="table align-middle">
              <thead><tr><th>Ruangan</th><th>Pemesan</th><th>Tanggal</th><th>Jam</th><th>Status</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
          </div>
        </div>`
    };
  }

  /* ---------------------------------------------------------
     5. Halaman: Daftar Ruangan (CRUD)
     --------------------------------------------------------- */
  const roomFilter = { q: '', cap: '', status: '' };

  function capMatch(capacity, key) {
    if (key === 'small') return capacity <= 20;
    if (key === 'medium') return capacity > 20 && capacity <= 50;
    if (key === 'large') return capacity > 50;
    return true;
  }

  function roomRowsHTML() {
    const q = roomFilter.q.trim().toLowerCase();
    const list = db.rooms.filter((r) =>
      (!q || r.name.toLowerCase().includes(q) || r.code.toLowerCase().includes(q)) &&
      capMatch(r.capacity, roomFilter.cap) &&
      (!roomFilter.status || r.status === roomFilter.status)
    );
    if (!list.length) {
      return '<tr class="empty-row"><td colspan="6">Tidak ada ruangan yang cocok. Ubah kata kunci atau filter.</td></tr>';
    }
    return list.map((r) => `
      <tr>
        <td>${esc(r.code)}</td>
        <td>${esc(r.name)}</td>
        <td>${esc(r.capacity)}</td>
        <td>${esc(r.facilities || '–')}</td>
        <td>${badge(r.status, ROOM_CLASS[r.status])}</td>
        <td class="text-nowrap">
          <button type="button" class="btn btn-link lk" data-act="edit" data-code="${esc(r.code)}" aria-label="Ubah ${esc(r.name)}">Ubah</button>
          <button type="button" class="btn btn-link lk danger" data-act="delete" data-code="${esc(r.code)}" aria-label="Hapus ${esc(r.name)}">Hapus</button>
        </td>
      </tr>`).join('');
  }

  function pageRooms() {
    return {
      title: 'Daftar Ruangan',
      html: `
        <div class="hd">
          <h1>Daftar Ruangan</h1>
          <button type="button" class="btn btn-primary" data-act="add">+ Tambah Ruangan</button>
        </div>
        <div class="filters">
          <input type="search" id="fSearch" class="form-control search" aria-label="Cari ruangan" placeholder="Cari nama ruangan…" value="${esc(roomFilter.q)}">
          <select id="fCap" class="form-select" aria-label="Filter kapasitas">
            <option value="">Semua kapasitas</option>
            <option value="small">Kecil (≤ 20 orang)</option>
            <option value="medium">Sedang (21–50 orang)</option>
            <option value="large">Besar (&gt; 50 orang)</option>
          </select>
          <select id="fStatus" class="form-select" aria-label="Filter status">
            <option value="">Semua status</option>
            <option>Tersedia</option>
            <option>Terpakai</option>
            <option>Perawatan</option>
          </select>
        </div>
        <div class="card-box">
          <div class="table-responsive">
            <table class="table align-middle">
              <thead><tr><th>Kode</th><th>Nama Ruangan</th><th>Kapasitas</th><th>Fasilitas</th><th>Status</th><th>Aksi</th></tr></thead>
              <tbody id="roomRows">${roomRowsHTML()}</tbody>
            </table>
          </div>
        </div>`,
      init() {
        $('#fCap').value = roomFilter.cap;
        $('#fStatus').value = roomFilter.status;
        const refresh = () => { $('#roomRows').innerHTML = roomRowsHTML(); };

        $('#fSearch').addEventListener('input', (e) => { roomFilter.q = e.target.value; refresh(); });
        $('#fCap').addEventListener('change', (e) => { roomFilter.cap = e.target.value; refresh(); });
        $('#fStatus').addEventListener('change', (e) => { roomFilter.status = e.target.value; refresh(); });

        $('#view').addEventListener('click', (e) => {
          const btn = e.target.closest('[data-act]');
          if (!btn) return;
          const code = btn.dataset.code;
          if (btn.dataset.act === 'add') openRoomModal(null);
          if (btn.dataset.act === 'edit') openRoomModal(code);
          if (btn.dataset.act === 'delete') askDeleteRoom(code);
        });
      }
    };
  }

  /* --- Modal tambah/ubah ruangan --- */
  let editingCode = null;

  function nextRoomCode() {
    const max = db.rooms.reduce((m, r) => Math.max(m, parseInt(r.code.replace(/\D/g, ''), 10) || 0), 0);
    return `R-${pad(max + 1)}`;
  }

  function openRoomModal(code) {
    const form = $('#roomForm');
    form.classList.remove('was-validated');
    editingCode = code;
    const r = code ? roomByCode(code) : null;
    $('#roomModalTitle').textContent = r ? 'Ubah Ruangan' : 'Tambah Ruangan';
    $('#rCode').value = r ? r.code : nextRoomCode();
    $('#rName').value = r ? r.name : '';
    $('#rCap').value = r ? r.capacity : '';
    $('#rFac').value = r ? r.facilities : '';
    $('#rStatus').value = r ? r.status : 'Tersedia';
    bootstrap.Modal.getOrCreateInstance($('#roomModal')).show();
  }

  function askDeleteRoom(code) {
    const r = roomByCode(code);
    if (!r) return;
    const related = db.bookings.filter((x) => x.room === code).length;
    const extra = related ? ` ${related} reservasi untuk ruangan ini juga akan ikut terhapus.` : '';
    confirmDialog({
      title: 'Hapus ruangan',
      message: `Hapus ${r.name} (${r.code})?${extra} Tindakan ini tidak bisa dibatalkan.`,
      okLabel: 'Hapus ruangan',
      onOk: () => {
        db.rooms = db.rooms.filter((x) => x.code !== code);
        db.bookings = db.bookings.filter((x) => x.room !== code);
        save();
        updateNavBadge();
        render();
        toast(`${r.name} dihapus.`);
      }
    });
  }

  function bindRoomForm() {
    $('#roomForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const form = e.currentTarget;
      form.classList.add('was-validated');
      if (!form.checkValidity()) return;

      const data = {
        code: $('#rCode').value,
        name: $('#rName').value.trim(),
        capacity: parseInt($('#rCap').value, 10),
        facilities: $('#rFac').value.trim(),
        status: $('#rStatus').value
      };

      const duplicate = db.rooms.some((r) => r.name.toLowerCase() === data.name.toLowerCase() && r.code !== editingCode);
      if (duplicate) {
        toast('Nama ruangan sudah dipakai. Gunakan nama lain.', 'danger');
        return;
      }

      if (editingCode) {
        db.rooms = db.rooms.map((r) => (r.code === editingCode ? data : r));
      } else {
        db.rooms.push(data);
      }
      save();
      bootstrap.Modal.getOrCreateInstance($('#roomModal')).hide();
      render();
      toast(editingCode ? 'Ruangan diperbarui.' : 'Ruangan ditambahkan.');
    });
  }

  /* ---------------------------------------------------------
     6. Halaman: Form Booking
     --------------------------------------------------------- */
  function pageBooking() {
    const roomOptions = db.rooms
      .filter((r) => r.status !== 'Perawatan')
      .map((r) => `<option value="${esc(r.code)}">${esc(r.name)} (kapasitas ${esc(r.capacity)})</option>`)
      .join('');

    return {
      title: 'Form Booking',
      html: `
        <div class="hd"><h1>Form Booking</h1></div>
        <form id="bookForm" class="card-box" style="max-width:760px" novalidate>
          <div class="row g-3">
            <div class="col-12 col-md-6">
              <label for="f1" class="form-label">Nama pemesan</label>
              <input id="f1" class="form-control" type="text" required maxlength="60" autocomplete="name">
              <div class="invalid-feedback"></div>
            </div>
            <div class="col-12 col-md-6">
              <label for="f2" class="form-label">Ruangan</label>
              <select id="f2" class="form-select" required>
                <option value="">Pilih ruangan</option>${roomOptions}
              </select>
              <div class="invalid-feedback"></div>
            </div>
            <div class="col-12 col-md-6">
              <label for="f3" class="form-label">Tanggal</label>
              <input id="f3" class="form-control" type="date" required min="${toISO(new Date())}">
              <div class="invalid-feedback"></div>
            </div>
            <div class="col-12 col-md-6">
              <label for="f4" class="form-label">Jumlah peserta</label>
              <input id="f4" class="form-control" type="number" min="1" required>
              <div class="invalid-feedback"></div>
            </div>
            <div class="col-12 col-md-6">
              <label for="f5" class="form-label">Jam mulai</label>
              <input id="f5" class="form-control" type="time" required>
              <div class="invalid-feedback"></div>
            </div>
            <div class="col-12 col-md-6">
              <label for="f6" class="form-label">Jam selesai</label>
              <input id="f6" class="form-control" type="time" required>
              <div class="invalid-feedback"></div>
            </div>
            <div class="col-12">
              <label for="f7" class="form-label">Keperluan</label>
              <textarea id="f7" class="form-control" rows="3" required maxlength="200"></textarea>
              <div class="invalid-feedback"></div>
            </div>
          </div>

          <div id="availability" aria-live="polite"></div>

          <div class="d-flex flex-wrap gap-2 mt-3">
            <button type="button" class="btn btn-ghost" id="btnCheck">Cek Ketersediaan</button>
            <button type="submit" class="btn btn-primary">Ajukan Reservasi</button>
          </div>
        </form>`,
      init: initBookingForm
    };
  }

  function initBookingForm() {
    const form = $('#bookForm');
    const out = $('#availability');
    const val = () => ({
      name: $('#f1').value.trim(),
      room: $('#f2').value,
      date: $('#f3').value,
      participants: $('#f4').value,
      start: $('#f5').value,
      end: $('#f6').value,
      purpose: $('#f7').value.trim()
    });

    // Aturan yang tidak bisa dicek oleh atribut HTML saja.
    function applyRules() {
      const v = val();
      const room = roomByCode(v.room);
      $('#f3').setCustomValidity(v.date && v.date < toISO(new Date()) ? 'Tanggal tidak boleh sudah lewat.' : '');
      $('#f6').setCustomValidity(v.start && v.end && toMinutes(v.end) <= toMinutes(v.start) ? 'Jam selesai harus setelah jam mulai.' : '');
      $('#f4').setCustomValidity(room && v.participants && +v.participants > room.capacity ? `Melebihi kapasitas ruangan (${room.capacity} orang).` : '');
      $('#f1').setCustomValidity(v.name === '' && $('#f1').value !== '' ? 'Nama pemesan tidak boleh hanya spasi.' : '');
      $('#f7').setCustomValidity(v.purpose === '' && $('#f7').value !== '' ? 'Keperluan tidak boleh hanya spasi.' : '');
      $$('input, select, textarea', form).forEach((el) => {
        const fb = el.parentElement.querySelector('.invalid-feedback');
        if (fb) fb.textContent = el.validity.valueMissing ? 'Wajib diisi.' : el.validationMessage;
      });
    }

    const note = (cls, html) => `<div class="note ${cls}" role="${cls === 'no' ? 'alert' : 'status'}">${html}</div>`;

    function conflictHTML(conflicts) {
      const times = conflicts.map((c) => `${esc(c.start)}–${esc(c.end)} (${esc(c.status.toLowerCase())})`).join(', ');
      return note('no', `<b>Jadwal bentrok</b> dengan reservasi ${times}. Pilih jam lain atau ruangan lain.`);
    }

    function check() {
      applyRules();
      const v = val();
      if (!v.room || !v.date || !v.start || !v.end) {
        out.innerHTML = note('wt', '<b>Data belum lengkap.</b> Pilih ruangan, tanggal, jam mulai, dan jam selesai dulu.');
        return null;
      }
      if (!$('#f6').validity.valid || !$('#f3').validity.valid) {
        out.innerHTML = note('no', `<b>Waktu tidak valid.</b> ${esc($('#f3').validationMessage || $('#f6').validationMessage)}`);
        return null;
      }
      const conflicts = findConflicts(v.room, v.date, v.start, v.end);
      out.innerHTML = conflicts.length
        ? conflictHTML(conflicts)
        : note('ok', `<b>Ruangan tersedia</b> pada ${esc(fmtDate(v.date))}, ${esc(v.start)}–${esc(v.end)}.`);
      return conflicts;
    }

    $('#btnCheck').addEventListener('click', check);

    // Perbarui pesan validasi saat mengetik / mengubah pilihan.
    form.addEventListener('input', () => { applyRules(); out.innerHTML = ''; });
    form.addEventListener('change', () => { applyRules(); out.innerHTML = ''; });

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      applyRules();
      form.classList.add('was-validated');

      if (!form.checkValidity()) {
        const first = $(':invalid', form);
        if (first) first.focus();
        return;
      }

      const v = val();
      const conflicts = findConflicts(v.room, v.date, v.start, v.end);
      if (conflicts.length) {
        out.innerHTML = conflictHTML(conflicts);
        return;
      }

      db.bookings.push({
        id: db.nextBookingId++,
        room: v.room,
        name: v.name,
        date: v.date,
        start: v.start,
        end: v.end,
        participants: parseInt(v.participants, 10),
        purpose: v.purpose,
        status: 'Menunggu'
      });
      save();
      updateNavBadge();
      toast('Reservasi diajukan dan menunggu persetujuan.');
      location.hash = '#/dashboard';
    });
  }

  /* ---------------------------------------------------------
     7. Halaman: Jadwal mingguan
     --------------------------------------------------------- */
  const sched = { room: '', offset: 0 };

  function scheduleHTML() {
    const start = weekStart(sched.offset);
    const days = DAYS.map((_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d; });
    const todayISO = toISO(new Date());

    const head = days.map((d, i) =>
      `<th scope="col" class="${toISO(d) === todayISO ? 'today' : ''}">${DAYS[i]}<small>${esc(fmtDayMonth(d))}</small></th>`).join('');

    const body = SLOTS.map(([s, e]) => {
      const cells = days.map((d) => {
        const items = db.bookings.filter((x) =>
          x.date === toISO(d) && (!sched.room || x.room === sched.room) && overlaps(x.start, x.end, s, e));
        const inner = items.map((x) => `
          <button type="button" class="bd bd-btn ${BOOKING_CLASS[x.status]}" data-id="${x.id}"
            title="${esc(roomName(x.room))} · ${esc(x.start)}–${esc(x.end)} · ${esc(x.name)} (${esc(x.status)})">${esc(roomName(x.room))}</button>`).join('');
        return `<td><div class="cell">${inner}</div></td>`;
      }).join('');
      return `<tr><th scope="row" class="slot">${s.slice(0, 2)}–${e.slice(0, 2)}</th>${cells}</tr>`;
    }).join('');

    const label = `${fmtDayMonth(days[0])} – ${fmtDate(toISO(days[4]))}`;
    return { label, html: `
      <div class="table-responsive">
        <table class="table sched">
          <thead><tr><th scope="col">Jam</th>${head}</tr></thead>
          <tbody>${body}</tbody>
        </table>
      </div>` };
  }

  function pageSchedule() {
    const roomOptions = db.rooms.map((r) => `<option value="${esc(r.code)}">${esc(r.name)}</option>`).join('');
    const initial = scheduleHTML();

    return {
      title: 'Jadwal',
      html: `
        <div class="hd">
          <h1>Jadwal</h1>
          <div class="d-flex flex-wrap gap-2">
            <select id="sRoom" class="form-select w-auto" aria-label="Pilih ruangan">
              <option value="">Semua ruangan</option>${roomOptions}
            </select>
            <div class="btn-group" role="group" aria-label="Pilih minggu">
              <button type="button" class="btn btn-ghost" id="wPrev" aria-label="Minggu sebelumnya">‹</button>
              <button type="button" class="btn btn-ghost" id="wNow" aria-label="Kembali ke minggu ini">
                <span id="wLabel">${esc(initial.label)}</span>
              </button>
              <button type="button" class="btn btn-ghost" id="wNext" aria-label="Minggu berikutnya">›</button>
            </div>
          </div>
        </div>
        <div class="card-box">
          <div id="schedBox">${initial.html}</div>
          <p class="legend">
            ${badge('Disetujui', 'ok')} ${badge('Menunggu', 'wt')} ${badge('Ditolak', 'no')}
            <span class="text-secondary ms-1">Klik label untuk melihat detail.</span>
          </p>
        </div>`,
      init() {
        $('#sRoom').value = sched.room;
        const refresh = () => {
          const s = scheduleHTML();
          $('#schedBox').innerHTML = s.html;
          $('#wLabel').textContent = s.label;
        };
        $('#sRoom').addEventListener('change', (e) => { sched.room = e.target.value; refresh(); });
        $('#wPrev').addEventListener('click', () => { sched.offset--; refresh(); });
        $('#wNext').addEventListener('click', () => { sched.offset++; refresh(); });
        $('#wNow').addEventListener('click', () => { sched.offset = 0; refresh(); });
        $('#schedBox').addEventListener('click', (e) => {
          const btn = e.target.closest('[data-id]');
          if (btn) showDetail(Number(btn.dataset.id));
        });
      }
    };
  }

  /* ---------------------------------------------------------
     8. Halaman: Persetujuan
     --------------------------------------------------------- */
  let approvalFilter = 'Menunggu';

  function approvalRowsHTML() {
    const list = db.bookings
      .filter((x) => !approvalFilter || x.status === approvalFilter)
      .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

    if (!list.length) {
      const msg = approvalFilter === 'Menunggu' ? 'Tidak ada reservasi yang menunggu persetujuan.' : 'Tidak ada reservasi dengan status ini.';
      return `<tr class="empty-row"><td colspan="7">${msg}</td></tr>`;
    }
    return list.map((x) => `
      <tr>
        <td>${esc(roomName(x.room))}</td>
        <td>${esc(x.name)}</td>
        <td>${esc(fmtDate(x.date))}</td>
        <td class="text-nowrap">${esc(x.start)}–${esc(x.end)}</td>
        <td>${esc(x.purpose)}</td>
        <td>${badge(x.status, BOOKING_CLASS[x.status])}</td>
        <td class="text-nowrap">
          ${x.status === 'Menunggu'
            ? `<button type="button" class="btn btn-link lk" data-act="approve" data-id="${x.id}">Setujui</button>
               <button type="button" class="btn btn-link lk danger" data-act="reject" data-id="${x.id}">Tolak</button>`
            : '<span class="text-secondary">–</span>'}
        </td>
      </tr>`).join('');
  }

  function pageApproval() {
    return {
      title: 'Persetujuan',
      html: `
        <div class="hd"><h1>Persetujuan</h1></div>
        <div class="filters">
          <select id="aStatus" class="form-select" aria-label="Filter status reservasi">
            <option value="Menunggu">Menunggu</option>
            <option value="Disetujui">Disetujui</option>
            <option value="Ditolak">Ditolak</option>
            <option value="">Semua status</option>
          </select>
        </div>
        <div class="card-box">
          <div class="table-responsive">
            <table class="table align-middle">
              <thead><tr><th>Ruangan</th><th>Pemesan</th><th>Tanggal</th><th>Jam</th><th>Keperluan</th><th>Status</th><th>Aksi</th></tr></thead>
              <tbody id="approvalRows">${approvalRowsHTML()}</tbody>
            </table>
          </div>
        </div>`,
      init() {
        $('#aStatus').value = approvalFilter;
        $('#aStatus').addEventListener('change', (e) => {
          approvalFilter = e.target.value;
          $('#approvalRows').innerHTML = approvalRowsHTML();
        });
        $('#approvalRows').addEventListener('click', (e) => {
          const btn = e.target.closest('[data-act]');
          if (!btn) return;
          decide(Number(btn.dataset.id), btn.dataset.act === 'approve' ? 'Disetujui' : 'Ditolak');
        });
      }
    };
  }

  function decide(id, status) {
    const x = db.bookings.find((item) => item.id === id);
    if (!x) return;
    if (status === 'Disetujui') {
      const clash = findConflicts(x.room, x.date, x.start, x.end, { excludeId: x.id, onlyApproved: true });
      if (clash.length) {
        toast('Tidak bisa disetujui: bentrok dengan reservasi lain yang sudah disetujui.', 'danger');
        return;
      }
    }
    x.status = status;
    save();
    updateNavBadge();
    $('#approvalRows').innerHTML = approvalRowsHTML();
    toast(status === 'Disetujui' ? 'Reservasi disetujui.' : 'Reservasi ditolak.');
  }

  /* ---------------------------------------------------------
     9. Router berbasis hash (#/dashboard, #/ruangan, ...)
     --------------------------------------------------------- */
  const pages = {
    dashboard: pageDashboard,
    ruangan: pageRooms,
    booking: pageBooking,
    jadwal: pageSchedule,
    persetujuan: pageApproval
  };

  function currentRoute() {
    const name = location.hash.replace(/^#\/?/, '');
    return pages[name] ? name : 'dashboard';
  }

  function render() {
    const route = currentRoute();
    const page = pages[route]();
    const view = $('#view');

    // Ganti elemen agar listener halaman sebelumnya tidak menumpuk.
    const fresh = view.cloneNode(false);
    fresh.innerHTML = page.html;
    view.replaceWith(fresh);
    if (page.init) page.init();

    $$('.sb nav a').forEach((a) => {
      const on = a.dataset.route === route;
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.title = `${page.title} – RuangKu`;
    updateNavBadge();
  }

  function onRouteChange() {
    // Tutup menu samping (mobile) setelah memilih menu.
    const sidebar = bootstrap.Offcanvas.getInstance($('#sidebar'));
    if (sidebar) sidebar.hide();
    render();
    window.scrollTo(0, 0);
    $('#view').focus({ preventScroll: true });
  }

  /* ---------------------------------------------------------
     10. Inisialisasi
     --------------------------------------------------------- */
  document.addEventListener('DOMContentLoaded', () => {
    bindRoomForm();

    $('#confirmOk').addEventListener('click', () => {
      bootstrap.Modal.getOrCreateInstance($('#confirmModal')).hide();
      if (typeof onConfirm === 'function') onConfirm();
      onConfirm = null;
    });

    $('#btnReset').addEventListener('click', () => {
      confirmDialog({
        title: 'Reset data contoh',
        message: 'Semua ruangan dan reservasi yang Anda ubah akan diganti dengan data contoh awal. Lanjutkan?',
        okLabel: 'Reset data',
        onOk: () => {
          db = seed();
          save();
          render();
          toast('Data dikembalikan ke contoh awal.');
        }
      });
    });

    window.addEventListener('hashchange', onRouteChange);
    render();
  });
})();
