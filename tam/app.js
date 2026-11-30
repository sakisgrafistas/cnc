/* Click & Clip — Agency OS v3.0 (ταμειακό) */

// ================= STATE =================
let db = { clients: [], expenses: [], recurringExpenses: [], settings: {}, rev: 0 };
let activeClientId = null;
let userPin = '';
let editingPayId = null;
let editingExpId = null;
const PIN_KEY = 'cnc_tam_pin';
const pad = (n) => String(n).padStart(2, '0');

// Τοπική ημερομηνία (όχι UTC — αλλιώς μετά τα μεσάνυχτα έδειχνε χθες)
function localDate(d = new Date()) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
const today = localDate();
const currentYm = today.slice(0, 7);
let dashYm = currentYm;
let dashYear = Number(currentYm.slice(0, 4));
let dashMode = 'month';

let currentCalMonth = new Date().getMonth();
let currentCalYear = new Date().getFullYear();

const DEFAULT_SETTINGS = {
    vatRate: 0,
    pricesIncludeVat: true,
    reminderText: 'Καλησπέρα {όνομα}! Μια φιλική υπενθύμιση για το ανοιχτό υπόλοιπο των {ποσό}. Ευχαριστώ πολύ! — Click & Clip'
};
const EXPENSE_CATEGORIES = ['Γενικά', 'Εξοπλισμός / Hardware', 'Συνδρομές / SaaS', 'Μετακινήσεις', 'Μάρκετινγκ / Διαφήμιση', 'Φόροι / Εισφορές', 'Συνεργάτες / Freelancers'];
const PAY_METHODS = { bank: 'Τράπεζα', iris: 'IRIS', cash: 'Μετρητά', card: 'Κάρτα', other: 'Άλλο' };

const pipelineColors = {
    'Σενάρια': { bg: 'bg-yellow-500/10', text: 'text-yellow-500' },
    'Γυρίσματα': { bg: 'bg-red-500/10', text: 'text-red-500' },
    'Αναμονή': { bg: 'bg-purple-500/10', text: 'text-purple-500' },
    'Παραδόθηκε': { bg: 'bg-green-500/10', text: 'text-green-500' },
    'Κατασκευή': { bg: 'bg-blue-500/10', text: 'text-blue-500' }
};

// ================= HELPERS =================
const $ = (id) => document.getElementById(id);
const show = (id) => { $(id).hidden = false; };
const hide = (id) => { $(id).hidden = true; };
const isOpen = (id) => !$(id).hidden;

function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const num = (v) => { const n = parseFloat(v); return isFinite(n) ? n : 0; };
const round2 = (n) => Math.round(n * 100) / 100;
function money(n) { return round2(num(n)).toLocaleString('el-GR', { maximumFractionDigits: 2 }) + '€'; }
function formatDate(d) { if (!d) return ''; const p = d.split('-'); return `${p[2]}/${p[1]}/${p[0]}`; }
function ymLabel(ym) {
    const [y, m] = ym.split('-').map(Number);
    const s = new Date(y, m - 1, 1).toLocaleString('el-GR', { month: 'long', year: 'numeric' });
    return s.charAt(0).toUpperCase() + s.slice(1);
}
function shiftYm(ym, delta) {
    const [y, m] = ym.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
function daysBetween(a, b) { return Math.round((new Date(b) - new Date(a)) / 86400000); }

// "Νοέμβριος 2026" / "Νοεμβρίου 2026" / "ΝΟΕΜ 26" / "11/2026" -> "2026-11"
function parseMonthName(name) {
    if (!name) return null;
    const s = String(name).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const numeric = s.match(/\b(\d{1,2})\s*[\/.-]\s*(20\d\d)\b/) || s.match(/\b(20\d\d)\s*[\/.-]\s*(\d{1,2})\b/);
    if (numeric) {
        const [a, b] = [numeric[1], numeric[2]];
        const y = a.length === 4 ? a : b, m = Number(a.length === 4 ? b : a);
        if (m >= 1 && m <= 12) return `${y}-${pad(m)}`;
    }
    const stems = ['ιαν', 'φεβ', 'μαρ', 'απρ', 'μαι', 'ιουν', 'ιουλ', 'αυγ', 'σεπ', 'οκτ', 'νοε', 'δεκ'];
    const en = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const word = (s.match(/[α-ωa-z]+/) || [''])[0];
    let idx = stems.findIndex(st => word.startsWith(st));
    if (idx === -1) idx = en.findIndex(st => word.startsWith(st));
    let y = (s.match(/(20\d\d)/) || [])[1];
    if (!y) { const yy = (s.match(/\b(\d\d)\b/) || [])[1]; if (yy) y = '20' + yy; }
    if (idx === -1 || !y) return null;
    return `${y}-${pad(idx + 1)}`;
}
function toast(msg) {
    const t = $('toast');
    t.textContent = msg; t.classList.remove('hide');
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hide'), 2600);
}
function localStorageGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function localStorageSet(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} }

const getClient = () => db.clients.find(x => x.id === activeClientId);
const newId = () => Date.now() + Math.floor(Math.random() * 100000);
const settings = () => db.settings;
const vatRate = () => num(settings().vatRate) / 100;

// Ποσό χρέωσης μήνα όπως το πληρώνει ο πελάτης (με ΦΠΑ αν οι τιμές είναι καθαρές)
function grossCost(m) {
    const r = vatRate();
    return settings().pricesIncludeVat || !r ? num(m.cost) : num(m.cost) * (1 + r);
}
const clientTotal = (c) => c.months.reduce((s, m) => s + grossCost(m), 0);
const clientPaid = (c) => c.payments.reduce((s, p) => s + num(p.amount), 0);
const clientOwed = (c) => round2(clientTotal(c) - clientPaid(c));
const vatInside = (gross, ratePct) => num(gross) * num(ratePct) / (100 + num(ratePct));
const monthCost = (m) => round2(num(m.videos) * num(m.vPrice ?? 50) + num(m.edits) * num(m.ePrice ?? 25) + num(m.lps) * num(m.lpPrice ?? 350) + num(m.xQty) * num(m.xPrice));

// ================= DATA MIGRATION =================
function migrate(data) {
    const d = data && Array.isArray(data.clients) ? data : { clients: [], expenses: [] };
    if (!Array.isArray(d.expenses)) d.expenses = [];
    if (!Array.isArray(d.recurringExpenses)) d.recurringExpenses = [];
    d.settings = { ...DEFAULT_SETTINGS, ...(d.settings || {}) };
    if (!d.rev) d.rev = 0;
    d.clients.forEach(c => {
        if (!['active', 'inactive', 'paused'].includes(c.status)) c.status = 'active';
        if (c.type === 'mrr') c.type = 'video';
        if (c.type === 'one-off') c.type = 'landing';
        if (!c.type) c.type = 'video';
        if (!Array.isArray(c.payments)) c.payments = [];
        if (!Array.isArray(c.notes)) c.notes = [];
        if (!c.info || typeof c.info !== 'object') c.info = {};

        if (c.type === 'video') {
            if (['Δημιουργια σεναριων', 'Εγκριση Σεναρίων'].includes(c.pipeline)) c.pipeline = 'Σενάρια';
            else if (c.pipeline === 'Αναμονη γυρισματων') c.pipeline = 'Αναμονή';
            else if (c.pipeline === 'Γυρισματα') c.pipeline = 'Γυρίσματα';
            else if (c.pipeline === 'Παραδοθηκε') c.pipeline = 'Παραδόθηκε';
            else if (!['Σενάρια', 'Γυρίσματα', 'Αναμονή', 'Παραδόθηκε'].includes(c.pipeline)) c.pipeline = 'Σενάρια';
        } else if (c.pipeline !== 'Παραδόθηκε') c.pipeline = 'Κατασκευή';

        if (!Array.isArray(c.months)) {
            c.months = [{ id: newId(), name: ymLabel(currentYm), ym: currentYm, videos: c.delivered || 0, edits: 0, lps: 0, xQty: 0, vPrice: 50, ePrice: 25, lpPrice: 350, xPrice: 0, xLabel: 'Άλλο', cost: c.cost || 0 }];
        } else {
            c.months.forEach((m, idx) => {
                if (m.cost === undefined) m.cost = (idx === 0) ? (c.cost || 0) : 0;
                if (m.videos === undefined) m.videos = m.delivered || 0;
                if (m.edits === undefined) m.edits = 0;
                if (m.lps === undefined) m.lps = (c.package === 'The Click Page' && idx === 0) ? 1 : 0;
                if (m.vPrice === undefined) m.vPrice = 50;
                if (m.ePrice === undefined) m.ePrice = 25;
                if (m.lpPrice === undefined) m.lpPrice = 350;
                if (m.xLabel === undefined) m.xLabel = 'Άλλο';
                if (m.xQty === undefined) m.xQty = 0;
                if (m.xPrice === undefined) m.xPrice = 0;
                if (!m.ym) m.ym = parseMonthName(m.name);
            });
        }
        c.payments.forEach(p => { p.amount = num(p.amount); if (!p.method) p.method = ''; if (!p.doc) p.doc = ''; });
        c.notes.forEach(n => { if (n.done === undefined) n.done = false; });
    });
    d.expenses.forEach(e => { if (!e.category) e.category = 'Γενικά'; e.amount = num(e.amount); if (e.vatRate === undefined) e.vatRate = 0; });
    return d;
}

// ================= ΑΥΤΟΜΑΤΑ: μηνιαία πακέτα & μηνιαία έξοδα =================
function packageFromMonth(m) {
    return { videos: num(m.videos), edits: num(m.edits), lps: num(m.lps), xQty: num(m.xQty), vPrice: num(m.vPrice ?? 50), ePrice: num(m.ePrice ?? 25), lpPrice: num(m.lpPrice ?? 350), xPrice: num(m.xPrice), xLabel: m.xLabel || 'Άλλο' };
}
function monthFromPackage(ym, pkg) {
    const m = { id: newId(), name: ymLabel(ym), ym, ...pkg };
    m.cost = monthCost(m);
    return m;
}
function generateRecurring() {
    let months = 0, expenses = 0;
    db.clients.forEach(c => {
        if (!c.recurring || c.status !== 'active') return;
        const yms = c.months.map(m => m.ym).filter(Boolean).sort();
        let last = yms[yms.length - 1];
        if (!last) return;
        for (let guard = 0; last < currentYm && guard < 36; guard++) {
            last = shiftYm(last, 1);
            if (!c.months.some(m => m.ym === last)) { c.months.push(monthFromPackage(last, c.recurring)); months++; }
        }
    });
    const day = Number(today.slice(8, 10));
    db.recurringExpenses.forEach(r => {
        let ym = r.lastYm || shiftYm(currentYm, -1);
        for (let guard = 0; guard < 36; guard++) {
            const next = shiftYm(ym, 1);
            if (next > currentYm || (next === currentYm && day < r.day)) break;
            db.expenses.push({ id: newId(), date: `${next}-${pad(Math.min(r.day, 28))}`, category: r.category, desc: r.desc, amount: num(r.amount), vatRate: num(r.vatRate), recurringId: r.id });
            r.lastYm = ym = next; expenses++;
        }
    });
    return { months, expenses };
}

// ================= AUTH =================
async function unlockApp(auto = false) {
    const input = auto ? localStorageGet(PIN_KEY) : $('pinInput').value;
    if (!input) return;
    hide('pinError');
    show('loadingText');
    userPin = input;
    try {
        const response = await fetch('/api/tam', { method: 'GET', headers: { 'X-PIN': userPin }, cache: 'no-store' });
        hide('loadingText');
        if (response.status === 401 || response.status === 429) {
            const j = await response.json().catch(() => ({}));
            if (response.status === 401) localStorageSet(PIN_KEY, null);
            $('pinError').textContent = response.status === 429
                ? `Πολλές λάθος προσπάθειες. Η είσοδος κλείδωσε για ${j.minutes || 15} λεπτά.`
                : `Λάθος PIN.${j.remaining !== undefined ? ` Απομένουν ${j.remaining} προσπάθειες πριν κλειδώσει.` : ''}`;
            show('pinError');
            return;
        }
        if (!response.ok) throw new Error('server');
        db = migrate(await response.json());
        if (!auto && $('rememberPin').checked) localStorageSet(PIN_KEY, userPin);
        const savedMode = localStorageGet('cnc_tam_mode');
        if (['month', 'year', 'all'].includes(savedMode)) dashMode = savedMode;
        hide('pinScreen');
        show('mainContent');
        setSync('ok');
        renderDashboard();
        const gen = generateRecurring();
        if (gen.months || gen.expenses) {
            saveToServer();
            toast(`Προστέθηκαν αυτόματα: ${gen.months} μήνες πακέτων, ${gen.expenses} μηνιαία έξοδα`);
        }
    } catch (err) {
        hide('loadingText');
        $('pinError').textContent = navigator.onLine === false ? 'Δεν υπάρχει σύνδεση στο internet.' : 'Δεν υπάρχει σύνδεση με τον server. Δοκίμασε ξανά.';
        show('pinError');
    }
}
function lockApp() {
    if (syncState === 'saving' || syncState === 'error') {
        if (!confirm('Υπάρχουν αλλαγές που δεν έχουν αποθηκευτεί. Κλείδωμα ούτως ή άλλως;')) return;
    }
    localStorageSet(PIN_KEY, null);
    syncState = 'ok';
    location.reload();
}

// ================= SAVE (με έλεγχο & σειρά) =================
let syncState = 'ok', saving = false, pendingSave = false;
function setSync(state) {
    syncState = state;
    const b = $('syncBadge');
    const map = {
        ok: ['text-green-500 bg-green-500/10', '<span class="w-1.5 h-1.5 rounded-full bg-green-500"></span> Αποθηκεύτηκε'],
        saving: ['text-blue-400 bg-blue-500/10', '<span class="w-1.5 h-1.5 rounded-full bg-blue-400 animate-pulse"></span> Αποθήκευση...'],
        error: ['text-red-500 bg-red-500/15 cursor-pointer', '<span class="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse"></span> Δεν αποθηκεύτηκε · Ξανά']
    };
    b.className = 'text-[10px] font-bold tracking-wide uppercase flex items-center gap-1 px-2 py-0.5 rounded ' + map[state][0];
    b.innerHTML = map[state][1];
}
function retrySave() { if (syncState === 'error') saveToServer(); }

async function saveToServer() {
    renderDashboard();
    if (saving) { pendingSave = true; return; }
    saving = true;
    setSync('saving');
    try {
        do {
            pendingSave = false;
            const res = await fetch('/api/tam', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-PIN': userPin },
                body: JSON.stringify(db)
            });
            if (res.status === 409) {
                const j = await res.json();
                alert('Τα δεδομένα άλλαξαν από άλλη συσκευή.\nΦορτώθηκε η πιο πρόσφατη έκδοση — ξανακάνε την τελευταία σου αλλαγή.');
                db = migrate(j.data);
                pendingSave = false;
                if (activeClientId && !getClient()) closeModal();
                refreshOpenViews();
                break;
            }
            if (res.status === 401 || res.status === 429) { alert('Η σύνδεση έληξε ή άλλαξε το PIN. Κάνε ξανά είσοδο.'); lockApp(); return; }
            if (!res.ok) throw new Error('save ' + res.status);
            const j = await res.json();
            db.rev = j.rev;
        } while (pendingSave);
        setSync('ok');
    } catch (err) {
        setSync('error');
        toast('⚠️ Αποτυχία αποθήκευσης — πάτα «Ξανά» πάνω αριστερά');
    } finally {
        saving = false;
    }
}
window.addEventListener('beforeunload', (e) => {
    if (syncState === 'saving' || syncState === 'error') { e.preventDefault(); e.returnValue = ''; }
});
function refreshOpenViews() {
    renderDashboard();
    if (activeClientId) refreshModalUI();
    if (isOpen('expensesModal')) renderExpensesList();
    if (isOpen('calendarModal')) renderCalendar();
    if (isOpen('overdueModal')) renderOverdue();
    if (isOpen('fixMonthsModal')) renderFixMonths();
}

// ================= EXPORT / IMPORT =================
function downloadFile(name, content, type) {
    const blob = new Blob([content], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function downloadBackup() {
    downloadFile(`clicknclip-backup-${today}.json`, JSON.stringify(db, null, 2), 'application/json');
    toast('Backup κατέβηκε');
}
function periodPrefix() { return dashMode === 'month' ? dashYm : dashMode === 'year' ? String(dashYear) : null; }
function periodName() { return dashMode === 'month' ? dashYm : dashMode === 'year' ? String(dashYear) : 'ola'; }
function downloadCSV() {
    const prefix = periodPrefix();
    const inP = (d) => prefix === null || (d || '').startsWith(prefix);
    const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const n = (v) => String(round2(v)).replace('.', ',');
    const r = num(settings().vatRate);
    const rows = [];
    db.clients.forEach(c => c.payments.filter(p => inP(p.date)).forEach(p =>
        rows.push([p.date, 'Είσπραξη', c.name, c.info.afm || '', '', PAY_METHODS[p.method] || '', p.doc || '', num(p.amount), vatInside(p.amount, r)])));
    db.expenses.filter(e => inP(e.date)).forEach(e =>
        rows.push([e.date, 'Έξοδο', e.category, '', e.desc, '', '', -num(e.amount), -vatInside(e.amount, e.vatRate)]));
    rows.sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    const head = ['Ημερομηνία', 'Τύπος', 'Πελάτης / Κατηγορία', 'ΑΦΜ', 'Περιγραφή', 'Τρόπος', 'Παραστατικό', 'Ποσό', 'ΦΠΑ'];
    const csv = [head.map(q).join(';'), ...rows.map(row => row.map(v => typeof v === 'number' ? n(v) : q(v)).join(';'))].join('\r\n');
    downloadFile(`clicknclip-kiniseis-${periodName()}.csv`, '﻿' + csv, 'text/csv;charset=utf-8');
    toast(`CSV: ${rows.length} κινήσεις`);
}
async function restoreData(data, label) {
    if (!data || !Array.isArray(data.clients) || !Array.isArray(data.expenses)) { alert('Το αρχείο δεν είναι έγκυρο backup.'); return; }
    if (!confirm(`Επαναφορά: ${label}\n${data.clients.length} πελάτες, ${data.expenses.length} έξοδα.\n\nΗ τωρινή κατάσταση θα αντικατασταθεί (κρατιέται backup, οπότε η επαναφορά αναιρείται).`)) return;
    const rev = db.rev;
    db = migrate(JSON.parse(JSON.stringify(data)));
    db.rev = rev;
    closeModal();
    await saveToServer();
    refreshOpenViews();
    toast('Η επαναφορά ολοκληρώθηκε');
}
function importBackupFile(input) {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
        try { restoreData(JSON.parse(reader.result), `αρχείο ${file.name}`); }
        catch (e) { alert('Δεν διαβάστηκε το αρχείο. Είναι backup JSON από την εφαρμογή;'); }
    };
    reader.readAsText(file);
}

// ================= ΡΥΘΜΙΣΕΙΣ & BACKUPS =================
function openSettingsModal() {
    $('setVatRate').value = String(num(settings().vatRate));
    $('setPricesIncludeVat').value = settings().pricesIncludeVat ? '1' : '0';
    $('setReminder').value = settings().reminderText;
    show('settingsModal');
    loadBackups();
}
function closeSettingsModal() { hide('settingsModal'); }
function updateSetting(key, value) {
    settings()[key] = value;
    saveToServer();
    toast('Η ρύθμιση αποθηκεύτηκε');
}
async function loadBackups() {
    const list = $('backupsList');
    list.innerHTML = '<p class="text-xs text-gray-500">Φόρτωση...</p>';
    try {
        const res = await fetch('/api/tam?backups=1', { headers: { 'X-PIN': userPin }, cache: 'no-store' });
        if (!res.ok) throw new Error();
        const items = (await res.json()).sort((a, b) => (b.date || '9999').localeCompare(a.date || '9999'));
        if (!items.length) { list.innerHTML = '<p class="text-xs text-gray-500">Δεν υπάρχουν ακόμα backups — δημιουργούνται με την πρώτη αποθήκευση.</p>'; return; }
        list.innerHTML = items.map(b => {
            const label = b.date ? `Αρχή ημέρας ${formatDate(b.date)}` : 'Προηγούμενη έκδοση';
            const when = b.savedAt ? new Date(b.savedAt).toLocaleString('el-GR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
            return `<div class="flex items-center justify-between gap-2 bg-[#111] border border-white/5 rounded-lg px-3 py-2 text-sm">
                <div class="min-w-0"><p class="font-semibold truncate">${label}</p><p class="text-[11px] text-gray-500">${b.clients} πελάτες · ${b.expenses} έξοδα${when ? ` · αποθ. ${when}` : ''}</p></div>
                <button onclick="restoreBackup('${esc(b.key)}', '${esc(label)}')" class="btn btn-ghost !py-1 text-xs">Επαναφορά</button>
            </div>`;
        }).join('');
    } catch (e) {
        list.innerHTML = '<p class="text-xs text-red-400">Δεν φορτώθηκε η λίστα backups.</p>';
    }
}
async function restoreBackup(key, label) {
    try {
        const res = await fetch('/api/tam?backup=' + encodeURIComponent(key), { headers: { 'X-PIN': userPin }, cache: 'no-store' });
        if (!res.ok) throw new Error();
        await restoreData(await res.json(), label);
        loadBackups();
    } catch (e) { alert('Δεν φορτώθηκε το backup.'); }
}

// ================= NEW CLIENT =================
function openNewClientModal() {
    calcNewClientCost();
    const r = num(settings().vatRate);
    $('newClientVatHint').textContent = r && !settings().pricesIncludeVat ? `(καθαρές τιμές, + ΦΠΑ ${r}%)` : '';
    show('newClientModal');
    setTimeout(() => $('newClientName').focus(), 50);
}
function closeNewClientModal() { hide('newClientModal'); }
function stepQty(id, delta) {
    const el = $(id);
    el.value = Math.max(0, (parseInt(el.value) || 0) + delta);
    calcNewClientCost();
}
function newClientMonth() {
    return {
        videos: parseInt($('newClientVideos').value || 0), edits: parseInt($('newClientEdits').value || 0),
        lps: parseInt($('newClientLPs').value || 0), xQty: parseInt($('newClientXQty').value || 0),
        vPrice: num($('newClientVPrice').value), ePrice: num($('newClientEPrice').value),
        lpPrice: num($('newClientLPPrice').value), xPrice: num($('newClientXPrice').value),
        xLabel: $('newClientXLabel').value.trim() || 'Άλλο'
    };
}
function calcNewClientCost() { $('newClientCost').value = monthCost(newClientMonth()); }

$('addClientForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('newClientName').value.trim();
    if (!name) return;
    const pType = $('newClientType').value;
    const pkg = newClientMonth();
    const month = { id: newId(), name: ymLabel(currentYm), ym: currentYm, ...pkg, cost: num($('newClientCost').value) };
    db.clients.push({
        id: newId(), name, type: pType, status: 'active',
        pipeline: pType === 'video' ? 'Σενάρια' : 'Κατασκευή',
        months: [month], payments: [], notes: [], info: {},
        recurring: $('newClientRecurring').checked ? pkg : null
    });
    saveToServer();
    closeNewClientModal();
    toast(`Προστέθηκε: ${name}`);
    ['newClientVideos', 'newClientEdits', 'newClientLPs', 'newClientXQty'].forEach(id => $(id).value = '0');
    $('newClientName').value = ''; $('newClientCost').value = ''; $('newClientRecurring').checked = false;
});

// ================= DASHBOARD =================
function setDashMode(mode, ym) {
    dashMode = mode;
    if (ym) { dashYm = ym; dashYear = Number(ym.slice(0, 4)); }
    localStorageSet('cnc_tam_mode', mode);
    renderDashboard();
    $('mainScroll').scrollTo({ top: 0, behavior: 'smooth' });
}
function changeDashMonth(delta) {
    if (dashMode === 'year') dashYear = delta === 0 ? Number(currentYm.slice(0, 4)) : dashYear + delta;
    else dashYm = delta === 0 ? currentYm : shiftYm(dashYm, delta);
    renderDashboard();
}

// Σύνολα για μια περίοδο: prefix "2026-11" (μήνας), "2026" (έτος) ή null (όλα)
function periodStats(prefix) {
    const inP = (s) => prefix === null || (s || '').startsWith(prefix);
    const r = { videoRev: 0, landingRev: 0, vids: 0, edits: 0, lps: 0, paid: 0, exp: 0, vatOut: 0, vatIn: 0, byCat: {} };
    const rate = num(settings().vatRate);
    db.clients.forEach(c => {
        c.months.filter(m => prefix === null || (m.ym && inP(m.ym))).forEach(m => {
            if (c.type === 'landing') r.landingRev += grossCost(m); else r.videoRev += grossCost(m);
            r.vids += parseInt(m.videos || 0); r.edits += parseInt(m.edits || 0); r.lps += parseInt(m.lps || 0);
        });
        c.payments.forEach(p => { if (inP(p.date)) { r.paid += num(p.amount); r.vatOut += vatInside(p.amount, rate); } });
    });
    db.expenses.forEach(e => {
        if (!inP(e.date)) return;
        r.exp += num(e.amount); r.vatIn += vatInside(e.amount, e.vatRate);
        r.byCat[e.category] = (r.byCat[e.category] || 0) + num(e.amount);
    });
    r.revenue = r.videoRev + r.landingRev;
    r.net = r.paid - r.exp;
    r.vatDue = r.vatOut - r.vatIn;
    return r;
}
function activeYms() {
    const set = new Set();
    db.clients.forEach(c => {
        c.months.forEach(m => m.ym && set.add(m.ym));
        c.payments.forEach(p => p.date && set.add(p.date.slice(0, 7)));
    });
    db.expenses.forEach(e => e.date && set.add(e.date.slice(0, 7)));
    return [...set].filter(x => /^\d{4}-\d{2}$/.test(x)).sort();
}
function unparsedMonths() {
    const out = [];
    db.clients.forEach(c => c.months.forEach(m => { if (!m.ym) out.push({ c, m }); }));
    return out;
}

function renderDashboard() {
    document.querySelectorAll('.seg button').forEach(b => b.classList.toggle('on', b.dataset.mode === dashMode));
    const isAll = dashMode === 'all';
    $('dashPrev').classList.toggle('invisible', isAll);
    $('dashNext').classList.toggle('invisible', isAll);

    let prefix, title, atCurrent, cmp, cmpLabel;
    if (dashMode === 'month') {
        prefix = dashYm; title = ymLabel(dashYm); atCurrent = dashYm === currentYm;
        cmpLabel = `Έτος ${dashYm.slice(0, 4)}`; cmp = periodStats(dashYm.slice(0, 4));
    } else if (dashMode === 'year') {
        prefix = String(dashYear); title = `Έτος ${dashYear}`; atCurrent = String(dashYear) === currentYm.slice(0, 4);
        cmpLabel = 'Σύνολο'; cmp = periodStats(null);
    } else {
        prefix = null; title = 'Όλα τα έτη'; atCurrent = true;
        const n = Math.max(1, activeYms().length);
        const all = periodStats(null);
        cmpLabel = 'Μ.Ο./μήνα'; cmp = { paid: all.paid / n, exp: all.exp / n, net: all.net / n };
    }
    $('trackerMonthName').innerText = title;
    $('dashTodayBtn').hidden = atCurrent;

    const s = periodStats(prefix);
    $('statRevenue').innerText = money(s.revenue);
    $('statVideoRev').innerText = money(s.videoRev);
    $('statLandingRev').innerText = money(s.landingRev);
    $('statPaid').innerText = money(s.paid);
    $('statExpenses').innerText = money(s.exp);
    $('statNet').innerText = money(s.net);
    $('statNet').className = 'kpi-value' + (s.net < 0 ? ' !text-red-500' : '');
    $('statPaidSub').innerHTML = `${cmpLabel} <b>${money(cmp.paid)}</b>`;
    $('statExpensesSub').innerHTML = `${cmpLabel} <b>${money(cmp.exp)}</b>`;
    $('statNetSub').innerHTML = `${cmpLabel} <b class="${cmp.net < 0 ? '!text-red-400' : ''}">${money(cmp.net)}</b>`;

    let owedAll = 0, owedCount = 0;
    db.clients.forEach(c => { const o = clientOwed(c); if (o > 0) { owedAll += o; owedCount++; } });
    $('statOwed').innerText = money(owedAll);
    $('statOwedCount').innerText = owedCount;

    $('globalVideos').innerText = s.vids;
    $('globalEdits').innerText = s.edits;
    $('globalLPs').innerText = s.lps;

    const bad = unparsedMonths().length;
    $('monthWarn').hidden = bad === 0;
    $('monthWarnCount').innerText = bad;

    renderVat(s);
    renderPeriodGrid();
    renderCategories(s);
    renderClients();
}

function renderVat(s) {
    const rate = num(settings().vatRate);
    const anyExpVat = db.expenses.some(e => num(e.vatRate) > 0);
    $('vatSection').hidden = !rate && !anyExpVat;
    if ($('vatSection').hidden) return;
    $('vatRateLabel').innerText = rate ? `(${rate}%)` : '(μόνο εξόδων)';
    $('vatOut').innerText = money(s.vatOut);
    $('vatIn').innerText = money(s.vatIn);
    $('vatDue').innerText = money(s.vatDue);
    $('netAfterVat').innerText = money(s.net - s.vatDue);
    const q = $('vatQuarters');
    q.hidden = dashMode !== 'year';
    if (dashMode === 'year') {
        q.innerHTML = [1, 2, 3, 4].map(i => {
            const months = [0, 1, 2].map(k => `${dashYear}-${pad((i - 1) * 3 + k + 1)}`);
            const due = months.reduce((sum, ym) => sum + periodStats(ym).vatDue, 0);
            return `<div class="bg-white/[0.03] rounded-lg px-3 py-2"><p class="text-[10px] text-gray-500 font-semibold">${i}ο τρίμηνο</p><p class="font-bold ${due < 0 ? 'text-green-400' : 'text-purple-300'}">${money(due)}</p></div>`;
        }).join('');
    }
}

function renderCategories(s) {
    const entries = Object.entries(s.byCat).sort((a, b) => b[1] - a[1]);
    $('categorySection').hidden = entries.length === 0 || dashMode === 'month';
    if ($('categorySection').hidden) return;
    const max = entries[0][1] || 1;
    $('categoryBars').innerHTML = entries.map(([cat, v]) => `
        <div class="flex items-center gap-3 text-sm">
            <span class="w-32 sm:w-44 truncate text-gray-300 text-xs sm:text-sm">${esc(cat)}</span>
            <div class="flex-1 h-2 bg-white/5 rounded-full overflow-hidden"><div class="h-full bg-orange-500 rounded-full" style="width:${v / max * 100}%"></div></div>
            <span class="w-20 text-right font-semibold text-xs sm:text-sm">${money(v)}</span>
            <span class="w-10 text-right text-[11px] text-gray-500">${Math.round(v / s.exp * 100)}%</span>
        </div>`).join('');
}

function renderPeriodGrid() {
    if (dashMode === 'month') { hide('periodGridSection'); return; }
    show('periodGridSection');
    let cells;
    if (dashMode === 'year') {
        $('periodGridTitle').innerText = `Ημερολόγιο ${dashYear}`;
        cells = Array.from({ length: 12 }, (_, i) => {
            const ym = `${dashYear}-${pad(i + 1)}`;
            return { label: ymLabel(ym).split(' ')[0], stats: periodStats(ym), current: ym === currentYm, future: ym > currentYm, onclick: `setDashMode('month','${ym}')` };
        });
    } else {
        $('periodGridTitle').innerText = 'Ανά έτος';
        const years = [...new Set(activeYms().map(x => x.slice(0, 4)))];
        if (!years.includes(currentYm.slice(0, 4))) years.push(currentYm.slice(0, 4));
        cells = years.sort().reverse().map(y => ({ label: y, stats: periodStats(y), current: y === currentYm.slice(0, 4), future: false, onclick: `dashYear=${Number(y)}; setDashMode('year')` }));
    }
    const maxFlow = Math.max(1, ...cells.map(c => Math.max(c.stats.paid, c.stats.exp)));
    $('periodGrid').innerHTML = cells.map(({ label, stats: st, current, future, onclick }) => {
        const empty = !st.paid && !st.exp && !st.revenue;
        const netColor = st.net > 0 ? 'text-green-400' : (st.net < 0 ? 'text-red-400' : 'text-gray-500');
        return `
            <button onclick="${onclick}" class="text-left bg-cardDark border ${current ? 'border-brandRed/50 ring-1 ring-brandRed/30' : 'border-white/[0.07]'} ${future && empty ? 'opacity-40' : ''} rounded-xl p-2.5 sm:p-3 hover:border-white/25 hover:-translate-y-0.5 transition flex flex-col gap-1.5 sm:gap-2 min-w-0">
                <div class="flex items-center justify-between">
                    <span class="text-xs sm:text-sm font-bold truncate ${current ? 'text-brandRed' : 'text-white'}">${label}</span>
                    ${current ? '<span class="hidden sm:inline text-[9px] font-bold uppercase tracking-wider text-brandRed bg-brandRed/10 px-1.5 py-0.5 rounded">Τώρα</span>' : ''}
                </div>
                <div>
                    <p class="hidden sm:block text-[10px] text-gray-500 uppercase tracking-wider font-semibold">Καθαρό</p>
                    <p class="text-sm sm:text-xl font-black ${netColor} leading-tight truncate">${empty ? '—' : money(st.net)}</p>
                </div>
                ${empty ? '' : `<div class="sm:hidden text-[10px] leading-snug"><p class="text-green-400 truncate">+${money(st.paid)}</p><p class="text-orange-400 truncate">${st.exp ? '−' + money(st.exp) : '0€'}</p></div>`}
                <div class="hidden sm:block space-y-1">
                    <div class="flex items-center gap-2 text-[11px]">
                        <div class="flex-1 h-1.5 bg-white/5 rounded-full overflow-hidden"><div class="h-full bg-green-500 rounded-full" style="width:${st.paid / maxFlow * 100}%"></div></div>
                        <span class="text-gray-300 w-16 text-right">${money(st.paid)}</span>
                    </div>
                    <div class="flex items-center gap-2 text-[11px]">
                        <div class="flex-1 h-1.5 bg-white/5 rounded-full overflow-hidden"><div class="h-full bg-orange-500 rounded-full" style="width:${st.exp / maxFlow * 100}%"></div></div>
                        <span class="text-gray-400 w-16 text-right">${st.exp ? '−' + money(st.exp) : '0€'}</span>
                    </div>
                </div>
                <p class="hidden sm:block text-[10px] text-gray-500">Τζίρος <b class="text-gray-300 font-semibold">${money(st.revenue)}</b></p>
            </button>`;
    }).join('');
}

function renderClients() {
    const grid = $('clientsGrid');
    const q = $('clientSearch').value.trim().toLowerCase();
    const filter = $('clientFilter').value;
    const weight = (s) => s === 'active' ? 1 : (s === 'paused' ? 2 : 3);

    const list = db.clients
        .map(c => ({ c, total: clientTotal(c), paid: clientPaid(c), owed: clientOwed(c) }))
        .filter(({ c, owed }) => {
            if (q && !(c.name.toLowerCase().includes(q) || (c.info.afm || '').includes(q) || (c.info.phone || '').includes(q))) return false;
            if (filter === 'active') return c.status === 'active';
            if (filter === 'owed') return owed > 0;
            if (filter === 'recurring') return !!c.recurring;
            if (filter === 'video' || filter === 'landing') return c.type === filter;
            return true;
        })
        .sort((a, b) => weight(a.c.status) - weight(b.c.status) || b.owed - a.owed || a.c.name.localeCompare(b.c.name, 'el'));

    $('clientCount').innerText = list.length === db.clients.length ? db.clients.length : `${list.length} / ${db.clients.length}`;
    if (list.length === 0) {
        grid.innerHTML = `<div class="col-span-full text-center py-12 border border-dashed border-white/10 rounded-xl">
            <p class="text-gray-400 text-sm">${db.clients.length ? 'Κανένας πελάτης δεν ταιριάζει στο φίλτρο.' : 'Δεν υπάρχουν projects ακόμα.'}</p>
            ${db.clients.length ? '' : '<button onclick="openNewClientModal()" class="btn btn-red mt-3">+ Νέο Project</button>'}
        </div>`;
        return;
    }

    grid.innerHTML = list.map(({ c, total, paid, owed }) => {
        const isInactive = c.status === 'inactive', isPaused = c.status === 'paused', isActive = !isInactive && !isPaused;
        const dim = isInactive ? 'opacity-50' : (isPaused ? 'opacity-75' : '');
        const border = owed > 0 && isActive ? 'border-brandRed/25' : 'border-white/[0.07]';
        const initials = c.name.trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?';
        const avatar = c.type === 'video' ? 'bg-brandRed/15 text-brandRed' : 'bg-blue-500/15 text-blue-400';
        const statusDot = isInactive ? 'bg-gray-500' : (isPaused ? 'bg-yellow-500' : 'bg-green-500');
        const statusText = isInactive ? 'Ανενεργός' : (isPaused ? 'Παύση' : 'Ενεργός');
        const pipe = c.pipeline || (c.type === 'landing' ? 'Κατασκευή' : 'Σενάρια');
        const pi = pipelineColors[pipe] || pipelineColors['Σενάρια'];
        const stateChip = isActive
            ? `<span class="chip ${pi.bg} ${pi.text}">${pipe}</span>`
            : `<span class="chip ${isPaused ? 'bg-yellow-500/10 text-yellow-500' : 'bg-white/5 text-gray-400'}">${statusText}</span>`;
        const sum = (f) => c.months.reduce((s, m) => s + parseInt(m[f] || 0), 0);
        const lastX = [...c.months].reverse().find(m => num(m.xQty) > 0);
        const services = [[sum('videos'), 'videos'], [sum('edits'), 'edits'], [sum('lps'), 'landing'], [sum('xQty'), lastX ? esc(lastX.xLabel) : 'άλλα']]
            .filter(([n]) => n > 0).map(([n, l]) => `<b class="text-gray-300 font-semibold">${n}</b> ${l}`).join(' · ') || 'Χωρίς υπηρεσίες';
        const pct = total > 0 ? Math.min(100, Math.round(paid / total * 100)) : 100;
        const nextNote = c.notes.filter(n => !n.done && n.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0];
        const overdueNotes = c.notes.filter(n => !n.done && n.date < today).length;
        const balance = owed > 0 ? money(owed) : (owed < 0 ? `+${money(-owed)}` : 'Εξοφλήθηκε');

        return `
            <div class="bg-cardDark border ${border} ${dim} rounded-xl p-4 hover:border-white/20 hover:-translate-y-0.5 cursor-pointer transition flex flex-col" onclick="openModal(${c.id})">
                <div class="flex items-start gap-3">
                    <div class="w-10 h-10 rounded-lg ${avatar} flex items-center justify-center font-black text-sm shrink-0">${esc(initials)}</div>
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-2">
                            <h3 class="font-bold truncate">${esc(c.name)}</h3>
                            <span class="w-2 h-2 rounded-full ${statusDot} shrink-0" title="${statusText}"></span>
                        </div>
                        <div class="flex items-center gap-1.5 mt-1 flex-wrap">
                            <span class="chip bg-white/5 text-gray-400">${c.type === 'video' ? 'Video' : 'Landing'}</span>
                            ${stateChip}
                            ${c.recurring ? '<span class="chip bg-white/5 text-gray-300" title="Μηνιαίο πακέτο">🔁 μηνιαίο</span>' : ''}
                        </div>
                    </div>
                </div>
                <p class="text-xs text-gray-500 mt-3 truncate">${services}</p>
                ${nextNote ? `<p class="mt-2 text-[11px] text-blue-300 bg-blue-500/10 rounded-md px-2 py-1 truncate"><b>${formatDate(nextNote.date).slice(0, 5)}</b> · ${esc(nextNote.text)}</p>` : ''}
                ${overdueNotes ? `<p class="mt-1.5 text-[11px] text-yellow-400">⚠ ${overdueNotes} εκκρεμότητ${overdueNotes === 1 ? 'α' : 'ες'} πέρασε η ημερομηνία</p>` : ''}
                <div class="mt-auto pt-4">
                    <div class="flex items-baseline justify-between mb-1.5 gap-2">
                        <span class="text-[11px] text-gray-500 whitespace-nowrap">${money(paid)} / ${money(total)}</span>
                        <span class="text-sm font-bold ${owed > 0 ? 'text-brandRed' : 'text-green-500'} whitespace-nowrap">${balance}</span>
                    </div>
                    <div class="h-1.5 bg-white/5 rounded-full overflow-hidden"><div class="h-full rounded-full ${owed > 0 ? 'bg-brandRed' : 'bg-green-500'}" style="width:${pct}%"></div></div>
                </div>
            </div>`;
    }).join('');
}

// ================= ΜΑΣ ΧΡΩΣΤΑΝΕ / ΥΠΕΝΘΥΜΙΣΕΙΣ =================
function openOverdueModal() { renderOverdue(); show('overdueModal'); }
function closeOverdueModal() { hide('overdueModal'); }
function reminderText(c, owed) {
    return String(settings().reminderText || DEFAULT_SETTINGS.reminderText).replaceAll('{όνομα}', c.name).replaceAll('{ποσό}', money(owed));
}
function intlPhone(phone) {
    let d = String(phone || '').replace(/\D/g, '');
    if (d.startsWith('00')) d = d.slice(2);
    if (d.length === 10 && (d.startsWith('69') || d.startsWith('2'))) d = '30' + d;
    return d;
}
function renderOverdue() {
    const rows = db.clients.map(c => ({ c, owed: clientOwed(c) })).filter(x => x.owed > 0).sort((a, b) => b.owed - a.owed);
    const total = rows.reduce((s, x) => s + x.owed, 0);
    $('overdueSummary').innerText = rows.length ? `${rows.length} πελάτες · σύνολο ${money(total)}` : '';
    if (!rows.length) { $('overdueList').innerHTML = '<p class="text-center text-gray-400 py-8">🎉 Κανείς δεν χρωστάει!</p>'; return; }
    $('overdueList').innerHTML = rows.map(({ c, owed }) => {
        const lastPay = [...c.payments].sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];
        const since = lastPay ? daysBetween(lastPay.date, today) : null;
        const msg = encodeURIComponent(reminderText(c, owed));
        const phone = intlPhone(c.info.phone);
        const age = since === null ? 'Καμία πληρωμή ακόμα' : `Τελευταία πληρωμή ${formatDate(lastPay.date)} (${since} μέρες)`;
        return `<div class="panel !p-3">
            <div class="flex items-start justify-between gap-3">
                <button onclick="closeOverdueModal(); openModal(${c.id})" class="text-left min-w-0">
                    <p class="font-bold truncate hover:underline">${esc(c.name)}</p>
                    <p class="text-[11px] ${since === null || since > 30 ? 'text-yellow-400' : 'text-gray-500'}">${age}</p>
                </button>
                <p class="text-lg font-black text-brandRed whitespace-nowrap">${money(owed)}</p>
            </div>
            <div class="flex flex-wrap gap-1.5 mt-2">
                <button onclick="copyReminder(${c.id})" class="btn btn-ghost !py-1 !px-2 text-xs">📋 Αντιγραφή μηνύματος</button>
                ${phone ? `<a href="https://wa.me/${phone}?text=${msg}" target="_blank" rel="noopener" class="btn btn-ghost !py-1 !px-2 text-xs">WhatsApp</a>
                <a href="viber://chat?number=%2B${phone}&draft=${msg}" class="btn btn-ghost !py-1 !px-2 text-xs">Viber</a>
                <a href="sms:+${phone}?&body=${msg}" class="btn btn-ghost !py-1 !px-2 text-xs">SMS</a>` : ''}
                ${c.info.email ? `<a href="mailto:${esc(c.info.email)}?subject=${encodeURIComponent('Υπενθύμιση πληρωμής')}&body=${msg}" class="btn btn-ghost !py-1 !px-2 text-xs">Email</a>` : ''}
                ${!phone && !c.info.email ? '<span class="text-[11px] text-gray-500 self-center">Πρόσθεσε τηλέφωνο/email στα στοιχεία του για αποστολή με ένα πάτημα.</span>' : ''}
            </div>
        </div>`;
    }).join('');
}
async function copyReminder(id) {
    const c = db.clients.find(x => x.id === id);
    const text = reminderText(c, clientOwed(c));
    try { await navigator.clipboard.writeText(text); toast('Το μήνυμα αντιγράφηκε'); }
    catch (e) { prompt('Αντίγραψε το μήνυμα:', text); }
}

// ================= ΔΙΟΡΘΩΣΗ ΜΗΝΩΝ =================
function openFixMonths() { renderFixMonths(); show('fixMonthsModal'); }
function closeFixMonths() { hide('fixMonthsModal'); }
function renderFixMonths() {
    const items = unparsedMonths();
    if (!items.length) { $('fixMonthsList').innerHTML = '<p class="text-center text-green-400 py-6">✓ Όλοι οι μήνες είναι εντάξει.</p>'; return; }
    $('fixMonthsList').innerHTML = items.map(({ c, m }) => `
        <div class="flex items-center justify-between gap-2 bg-[#0a0a0a] border border-white/5 rounded-lg px-3 py-2">
            <div class="min-w-0"><p class="font-semibold truncate">${esc(c.name)}</p><p class="text-[11px] text-gray-500 truncate">«${esc(m.name || 'χωρίς όνομα')}» · ${money(grossCost(m))}</p></div>
            <input type="month" onchange="setFixMonth(${c.id}, ${m.id}, this.value)" class="field !py-1 [color-scheme:dark]">
        </div>`).join('');
}
function setFixMonth(cid, mid, val) {
    if (!/^\d{4}-\d{2}$/.test(val)) return;
    const m = db.clients.find(x => x.id === cid).months.find(x => x.id === mid);
    m.ym = val; m.name = ymLabel(val);
    saveToServer(); renderFixMonths();
}

// ================= EXPENSES =================
function fillCategorySelect() {
    const used = [...new Set(db.expenses.map(e => e.category))].filter(c => !EXPENSE_CATEGORIES.includes(c));
    const sel = $('expCategory'); const v = sel.value;
    sel.innerHTML = [...EXPENSE_CATEGORIES, ...used].map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
    if (v) sel.value = v;
}
function openExpensesModal() {
    fillCategorySelect();
    cancelEditExpense();
    renderExpensesList();
    show('expensesModal');
}
function closeExpensesModal() { hide('expensesModal'); cancelEditExpense(); }
function cancelEditExpense() {
    editingExpId = null;
    $('expDate').value = today; $('expDesc').value = ''; $('expAmount').value = '';
    $('expVat').value = String(num(settings().vatRate) || 24);
    $('expRecurring').checked = false;
    $('expFormTitle').innerText = 'Νέο έξοδο';
    $('expSubmitBtn').innerText = '+ Καταχώρηση';
    $('expRecurringWrap').hidden = false;
    hide('expCancelBtn');
}
function editExpense(id) {
    const e = db.expenses.find(x => x.id === id); if (!e) return;
    editingExpId = id;
    $('expDate').value = e.date; $('expCategory').value = e.category; $('expDesc').value = e.desc;
    $('expAmount').value = e.amount; $('expVat').value = String(num(e.vatRate));
    $('expFormTitle').innerText = 'Επεξεργασία εξόδου';
    $('expSubmitBtn').innerText = '✓ Αποθήκευση';
    $('expRecurringWrap').hidden = true;
    show('expCancelBtn');
    $('expensesModal').querySelector('.modal-body').scrollTo({ top: 0, behavior: 'smooth' });
}
function addExpense() {
    const desc = $('expDesc').value.trim(), amount = num($('expAmount').value);
    if (!desc || !amount) { toast('Συμπλήρωσε αιτιολογία και ποσό'); return; }
    const data = { date: $('expDate').value || today, category: $('expCategory').value, desc, amount, vatRate: num($('expVat').value) };
    if (editingExpId) {
        Object.assign(db.expenses.find(x => x.id === editingExpId), data);
        toast('Το έξοδο ενημερώθηκε');
    } else {
        const exp = { id: newId(), ...data };
        if ($('expRecurring').checked) {
            const rule = { id: newId(), desc, category: data.category, amount, vatRate: data.vatRate, day: Math.min(28, Number(data.date.slice(8, 10)) || 1), lastYm: data.date.slice(0, 7) };
            db.recurringExpenses.push(rule);
            exp.recurringId = rule.id;
            toast('Καταχωρήθηκε — θα μπαίνει αυτόματα κάθε μήνα');
        } else toast('Το έξοδο καταχωρήθηκε');
        db.expenses.push(exp);
    }
    saveToServer(); cancelEditExpense(); renderExpensesList();
}
function deleteExpense(id) {
    const e = db.expenses.find(x => x.id === id);
    if (!e || !confirm(`Διαγραφή εξόδου «${e.desc}» (${money(e.amount)});`)) return;
    db.expenses = db.expenses.filter(x => x.id !== id);
    if (editingExpId === id) cancelEditExpense();
    saveToServer(); renderExpensesList();
}
function stopRecurringExpense(id) {
    const r = db.recurringExpenses.find(x => x.id === id);
    if (!r || !confirm(`Να σταματήσει το μηνιαίο έξοδο «${r.desc}»;\n(Τα παλιά έξοδα μένουν.)`)) return;
    db.recurringExpenses = db.recurringExpenses.filter(x => x.id !== id);
    saveToServer(); renderExpensesList();
}
function renderExpensesList() {
    const rec = db.recurringExpenses;
    $('recurringExpensesBox').hidden = rec.length === 0;
    $('recurringExpensesList').innerHTML = rec.map(r => `
        <div class="flex items-center justify-between gap-2 text-sm bg-[#111] border border-white/5 rounded-lg px-3 py-2">
            <span class="min-w-0 truncate"><b>${esc(r.desc)}</b> <span class="text-gray-500 text-xs">· ${esc(r.category)} · κάθε ${r.day} του μήνα</span></span>
            <span class="flex items-center gap-2 shrink-0"><b class="text-orange-400">${money(r.amount)}</b><button onclick="stopRecurringExpense(${r.id})" class="text-xs text-gray-500 hover:text-red-400 underline">διακοπή</button></span>
        </div>`).join('');

    const q = $('expSearch').value.trim().toLowerCase();
    const list = $('expensesList');
    const grouped = {};
    db.expenses.filter(e => !q || (e.desc || '').toLowerCase().includes(q) || (e.category || '').toLowerCase().includes(q))
        .forEach(e => { const k = (e.date || '').substring(0, 7) || 'χωρίς'; (grouped[k] = grouped[k] || []).push(e); });
    const months = Object.keys(grouped).sort().reverse();
    if (months.length === 0) { list.innerHTML = `<p class="text-gray-500 text-sm text-center mt-4">${q ? 'Δεν βρέθηκε έξοδο.' : 'Δεν υπάρχουν έξοδα ακόμα.'}</p>`; return; }

    list.innerHTML = months.map(k => {
        const items = grouped[k].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
        const total = items.reduce((s, e) => s + num(e.amount), 0);
        const byCat = {};
        items.forEach(e => byCat[e.category] = (byCat[e.category] || 0) + num(e.amount));
        const catLine = Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([c, v]) => `${esc(c)}: ${money(v)}`).join(' · ');
        return `
            <div>
                <div class="bg-[#1a1a1a] p-3 rounded-t-xl border border-white/[0.07] border-b-0">
                    <div class="flex justify-between items-center">
                        <h4 class="font-bold">${/^\d{4}-\d{2}$/.test(k) ? ymLabel(k) : 'Χωρίς ημερομηνία'}</h4>
                        <span class="text-sm font-black text-orange-400">${money(total)}</span>
                    </div>
                    <p class="text-[10px] text-gray-500 mt-1">${catLine}</p>
                </div>
                <div class="bg-black/30 border border-white/[0.07] rounded-b-xl p-2 space-y-1.5">
                    ${items.map(e => `
                        <div class="flex justify-between items-center bg-[#111] p-2.5 rounded-lg border ${editingExpId === e.id ? 'border-brandRed/50' : 'border-white/5'} text-sm gap-2">
                            <div class="flex-1 flex flex-col md:flex-row md:items-center gap-1 md:gap-2 min-w-0">
                                <span class="text-gray-400 text-xs whitespace-nowrap md:w-[72px]">${formatDate(e.date)}</span>
                                <span class="chip bg-white/5 text-gray-300 w-max">${esc(e.category || 'Γενικά')}</span>
                                <span class="text-gray-200 truncate" title="${esc(e.desc)}">${e.recurringId ? '🔁 ' : ''}${esc(e.desc)}</span>
                            </div>
                            <div class="flex items-center gap-1 shrink-0">
                                <span class="text-right">
                                    <span class="font-bold text-orange-400 whitespace-nowrap block">−${money(e.amount)}</span>
                                    ${num(e.vatRate) ? `<span class="text-[10px] text-gray-500 block">ΦΠΑ ${money(vatInside(e.amount, e.vatRate))}</span>` : ''}
                                </span>
                                <button onclick="editExpense(${e.id})" class="row-btn" title="Επεξεργασία">✎</button>
                                <button onclick="deleteExpense(${e.id})" class="row-btn del text-lg" title="Διαγραφή">&times;</button>
                            </div>
                        </div>`).join('')}
                </div>
            </div>`;
    }).join('');
}

// ================= CALENDAR =================
function openCalendarModal() { renderCalendar(); show('calendarModal'); }
function closeCalendarModal() { hide('calendarModal'); }
function changeCalendarMonth(offset) {
    currentCalMonth += offset;
    if (currentCalMonth < 0) { currentCalMonth = 11; currentCalYear--; }
    else if (currentCalMonth > 11) { currentCalMonth = 0; currentCalYear++; }
    renderCalendar();
}
function renderCalendar() {
    $('calendarMonthYear').innerText = ymLabel(`${currentCalYear}-${pad(currentCalMonth + 1)}`);
    const events = {};
    db.clients.forEach(c => {
        if (c.status === 'inactive') return;
        c.notes.forEach(n => { (events[n.date] = events[n.date] || []).push({ id: c.id, client: c.name, text: n.text, done: n.done }); });
    });
    let firstDay = new Date(currentCalYear, currentCalMonth, 1).getDay();
    firstDay = firstDay === 0 ? 6 : firstDay - 1;
    const daysInMonth = new Date(currentCalYear, currentCalMonth + 1, 0).getDate();
    let html = '';
    for (let i = 0; i < firstDay; i++) html += `<div class="bg-cardDark/30 border border-gray-800/50 rounded-lg"></div>`;
    for (let day = 1; day <= daysInMonth; day++) {
        const ds = `${currentCalYear}-${pad(currentCalMonth + 1)}-${pad(day)}`;
        const isToday = ds === today;
        const ev = (events[ds] || []).map(e => `
            <div onclick="closeCalendarModal(); openModal(${e.id})" class="mt-1 ${e.done ? 'bg-white/5 text-gray-500 line-through' : 'bg-brandRed/20 border border-brandRed/30 text-white'} text-[9px] md:text-[10px] p-1 rounded leading-tight overflow-hidden text-ellipsis whitespace-nowrap cursor-pointer hover:bg-brandRed/40" title="${esc(e.client)}: ${esc(e.text)}">
                <strong class="${e.done ? '' : 'text-brandRed'}">${esc(e.client)}</strong>: ${esc(e.text)}
            </div>`).join('');
        html += `
            <div class="calendar-day bg-[#111] border border-gray-800 rounded-lg p-1 md:p-2 flex flex-col ${isToday ? 'ring-1 ring-brandRed' : ''}">
                <span class="text-xs font-bold ${isToday ? 'text-brandRed bg-brandRed/10 rounded px-1.5 w-fit' : 'text-gray-400'}">${day}</span>
                <div class="flex-1 overflow-y-auto mt-1">${ev}</div>
            </div>`;
    }
    $('calendarDaysGrid').innerHTML = html;
}

// ================= CLIENT MODAL =================
function updatePipelineSelect(type, selectedVal) {
    const select = $('modalClientPipeline');
    const opts = type === 'video' ? ['Σενάρια', 'Γυρίσματα', 'Αναμονή', 'Παραδόθηκε'] : ['Κατασκευή', 'Παραδόθηκε'];
    if (!opts.includes(selectedVal)) selectedVal = opts[0];
    select.innerHTML = opts.map(o => `<option value="${o}">${o}</option>`).join('');
    select.value = selectedVal;
    updatePipelineColor(selectedVal);
    return selectedVal;
}
function updatePipelineColor(val) {
    $('modalClientPipeline').className = 'field !py-1 !px-2 text-xs font-bold ' + (pipelineColors[val]?.text || 'text-white');
}

function openModal(id) {
    activeClientId = id; const c = getClient();
    if (!c) return;
    $('modalClientStatus').value = c.status || 'active';
    $('modalClientType').value = c.type || 'video';
    updatePipelineSelect(c.type || 'video', c.pipeline);
    $('newNoteDate').value = today;
    $('showDoneNotes').checked = false;
    ['afm', 'phone', 'email', 'address'].forEach(f => $('info' + f.charAt(0).toUpperCase() + f.slice(1)).value = c.info[f] || '');
    cancelEditPayment();
    refreshModalUI();
    show('clientModal');
}
function closeModal() { activeClientId = null; editingPayId = null; hide('clientModal'); }

function packageSummary(p) {
    const parts = [[p.videos, 'videos'], [p.edits, 'edits'], [p.lps, 'landing'], [p.xQty, esc(p.xLabel)]].filter(([n]) => n > 0).map(([n, l]) => `${n} ${l}`);
    return (parts.join(' · ') || 'χωρίς υπηρεσίες') + ` = ${money(monthCost(p))}`;
}

function refreshModalUI() {
    const c = getClient();
    if (!c) return;
    const total = clientTotal(c), paid = clientPaid(c), owed = clientOwed(c);
    const r = num(settings().vatRate);
    $('modalClientName').innerText = c.name;
    $('modalTotalCostDisplay').innerText = money(total);
    $('modalTotalVatInfo').innerText = r ? (settings().pricesIncludeVat ? `περιέχει ΦΠΑ ${money(vatInside(total, r))}` : `καθαρά ${money(total / (1 + r / 100))} + ΦΠΑ ${r}%`) : '';
    const owedEl = $('modalOwed');
    owedEl.innerText = owed < 0 ? `+${money(-owed)} (προπληρωμή)` : money(owed);
    owedEl.className = 'font-black ' + (owed > 0 ? 'text-brandRed' : 'text-green-500');
    $('payFullBtn').hidden = owed <= 0;

    $('modalRecurring').checked = !!c.recurring;
    $('modalRecurringInfo').innerHTML = c.recurring ? `Κάθε μήνα: ${packageSummary(c.recurring)}${c.status !== 'active' ? ' <span class="text-yellow-500">(σε αναμονή όσο δεν είναι ενεργός)</span>' : ''}` : 'Κάθε νέο μήνα προστίθεται μόνος του με τις ίδιες υπηρεσίες.';
    $('modalRecurringUpdate').hidden = !c.recurring;

    const priceInput = (m, field, def) => `<input type="number" step="any" value="${m[field] !== undefined ? m[field] : def}" onchange="updateMonth(${m.id}, '${field}', this.value)" class="no-spinners bg-transparent text-right w-10 outline-none p-0 border-b border-gray-700 focus:border-brandRed">€`;
    const qtyCell = (m, dot, label, field, priceField, def) => `
        <div>
            <label class="flex justify-between items-center text-[10px] text-gray-500 mb-1 px-1">
                <span class="flex items-center gap-1"><i class="w-1.5 h-1.5 rounded-full ${dot}"></i>${label}</span>
                <span class="flex items-center text-gray-400">${priceInput(m, priceField, def)}</span>
            </label>
            <input type="number" inputmode="numeric" value="${m[field] || 0}" onchange="updateMonth(${m.id}, '${field}', this.value)" class="w-full bg-black border border-gray-700 rounded text-center py-1.5 focus:border-brandRed outline-none font-bold">
        </div>`;

    const months = [...c.months].sort((a, b) => (b.ym || '').localeCompare(a.ym || ''));
    $('modalMonthsList').innerHTML = months.map(m => `
        <div class="bg-[#111] p-3 rounded-lg border border-white/5 text-sm mb-2">
            <div class="flex justify-between items-center mb-2.5 pb-2 border-b border-white/5 gap-2">
                <input type="month" value="${m.ym || ''}" onchange="updateMonth(${m.id}, 'ym', this.value)" class="bg-transparent text-white font-bold outline-none text-sm [color-scheme:dark]" title="${esc(m.name)}">
                ${m.ym ? '' : `<span class="text-[10px] text-yellow-500 truncate" title="Όρισε μήνα για να μετράει στα στατιστικά">⚠ ${esc(m.name)}</span>`}
                <button onclick="deleteMonth(${m.id})" class="text-gray-500 hover:text-red-500 text-xs font-bold whitespace-nowrap">&times; Διαγραφή</button>
            </div>
            <div class="grid grid-cols-3 sm:grid-cols-5 gap-2">
                ${qtyCell(m, 'bg-brandRed', 'Vids', 'videos', 'vPrice', 50)}
                ${qtyCell(m, 'bg-blue-400', 'Edits', 'edits', 'ePrice', 25)}
                ${qtyCell(m, 'bg-green-400', 'LP', 'lps', 'lpPrice', 350)}
                <div>
                    <label class="flex justify-between items-center text-[10px] text-gray-500 mb-1 px-1 gap-1">
                        <span class="flex items-center min-w-0 gap-1"><i class="w-1.5 h-1.5 rounded-full bg-purple-400 shrink-0"></i><input type="text" maxlength="20" value="${esc(m.xLabel || 'Άλλο')}" onchange="updateMonth(${m.id}, 'xLabel', this.value)" title="Όνομα χρέωσης" class="bg-transparent outline-none border-b border-gray-700 focus:border-purple-400 p-0 w-full min-w-0 text-purple-300"></span>
                        <span class="flex items-center text-gray-400 shrink-0">${priceInput(m, 'xPrice', 0)}</span>
                    </label>
                    <input type="number" inputmode="numeric" value="${m.xQty || 0}" onchange="updateMonth(${m.id}, 'xQty', this.value)" class="w-full bg-black border border-gray-700 rounded text-center py-1.5 focus:border-brandRed outline-none font-bold">
                </div>
                <div class="col-span-2 sm:col-span-1">
                    <label class="block text-[10px] text-brandRed mb-1 text-right mt-1">Σύνολο €</label>
                    <input type="number" step="any" inputmode="decimal" value="${m.cost}" onchange="updateMonth(${m.id}, 'cost', this.value)" class="w-full bg-black border border-gray-700 rounded text-right pr-2 py-1.5 focus:border-brandRed outline-none text-brandRed font-black">
                </div>
            </div>
        </div>
    `).join('') || '<p class="text-gray-500 text-xs text-center py-2">Κανένας μήνας.</p>';

    $('modalTotalPaid').innerText = money(paid);
    const pays = [...c.payments].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    $('modalPaymentsList').innerHTML = pays.map(p => `
        <div class="flex items-center gap-2 bg-[#111] px-2.5 py-2 rounded-lg border ${editingPayId === p.id ? 'border-green-500/60' : 'border-white/5'} text-sm">
            <span class="text-gray-400 text-xs whitespace-nowrap">${formatDate(p.date)}</span>
            ${p.method ? `<span class="chip bg-white/5 text-gray-300">${PAY_METHODS[p.method] || esc(p.method)}</span>` : ''}
            <span class="text-[11px] text-gray-500 truncate flex-1" title="${esc(p.doc)}">${p.doc ? '#' + esc(p.doc) : ''}</span>
            <span class="font-bold whitespace-nowrap">+${money(p.amount)}</span>
            <button onclick="editPayment(${p.id})" class="row-btn" title="Επεξεργασία">✎</button>
            <button onclick="deletePayment(${p.id})" class="row-btn del text-lg" title="Διαγραφή">&times;</button>
        </div>
    `).join('') || '<p class="text-gray-600 text-xs text-center py-1">Καμία πληρωμή ακόμα.</p>';

    const showDone = $('showDoneNotes').checked;
    const notes = [...c.notes].filter(n => showDone || !n.done).sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const doneCount = c.notes.filter(n => n.done).length;
    $('modalNotesList').innerHTML = notes.map(n => {
        const late = !n.done && n.date < today;
        return `<div class="bg-[#111] p-2.5 rounded-lg border ${late ? 'border-yellow-500/30' : 'border-white/5'} text-sm flex items-start gap-2.5 group ${n.done ? 'opacity-50' : ''}">
            <input type="checkbox" ${n.done ? 'checked' : ''} onchange="toggleNote(${n.id})" class="mt-0.5" title="Ολοκληρώθηκε">
            <div class="flex-1 min-w-0">
                <div class="text-[10px] ${late ? 'text-yellow-400' : n.done ? 'text-gray-500' : 'text-blue-400'} font-bold">${formatDate(n.date)}${late ? ' · εκπρόθεσμη' : ''}</div>
                <div class="text-gray-200 break-words ${n.done ? 'line-through' : ''} cursor-text" onclick="editNote(${n.id})" title="Πάτα για επεξεργασία">${esc(n.text)}</div>
            </div>
            <button onclick="deleteNote(${n.id})" class="row-btn del text-lg md:opacity-0 md:group-hover:opacity-100" title="Διαγραφή">&times;</button>
        </div>`;
    }).join('') || `<p class="text-gray-600 text-xs text-center py-1">Καμία ανοιχτή εκκρεμότητα${doneCount ? ` (${doneCount} ολοκληρωμένες)` : ''}.</p>`;

    const phone = intlPhone(c.info.phone);
    $('infoPhoneLink').hidden = !phone; if (phone) $('infoPhoneLink').href = `tel:+${phone}`;
    $('infoEmailLink').hidden = !c.info.email; if (c.info.email) $('infoEmailLink').href = `mailto:${c.info.email}`;
}

function renameClient() {
    const c = getClient();
    const name = prompt('Νέο όνομα πελάτη:', c.name);
    if (name && name.trim() && name.trim() !== c.name) { c.name = name.trim(); saveToServer(); refreshModalUI(); }
}
function updateStatus(val) { getClient().status = val; saveToServer(); refreshModalUI(); }
function updateClientType(val) {
    const c = getClient();
    c.type = val;
    c.pipeline = updatePipelineSelect(val, c.pipeline);
    saveToServer(); refreshModalUI();
}
function updatePipeline(val) { getClient().pipeline = val; updatePipelineColor(val); saveToServer(); }
function updateInfo(field, val) { getClient().info[field] = String(val).trim(); saveToServer(); refreshModalUI(); }

function latestMonth(c) {
    return [...c.months].filter(m => m.ym).sort((a, b) => a.ym.localeCompare(b.ym)).pop() || c.months[c.months.length - 1];
}
function toggleRecurring(on) {
    const c = getClient();
    if (on) {
        const last = latestMonth(c);
        c.recurring = last ? packageFromMonth(last) : packageFromMonth({});
        toast('Μηνιαίο πακέτο ενεργό — κάθε νέο μήνα θα προστίθεται αυτόματα');
    } else c.recurring = null;
    saveToServer(); refreshModalUI();
}
function setRecurringFromLast() {
    const c = getClient(); const last = latestMonth(c);
    if (!last) return;
    c.recurring = packageFromMonth(last);
    saveToServer(); refreshModalUI();
    toast('Το πακέτο ενημερώθηκε');
}

function addMonth() {
    const c = getClient();
    const last = latestMonth(c);
    const ym = last && last.ym ? shiftYm(last.ym, 1) : currentYm;
    if (c.months.some(m => m.ym === ym) && !confirm(`Υπάρχει ήδη ${ymLabel(ym)}. Προσθήκη ξανά;`)) return;
    if (c.recurring) c.months.push(monthFromPackage(ym, c.recurring));
    else {
        const p = last ? packageFromMonth(last) : packageFromMonth({});
        c.months.push({ id: newId(), name: ymLabel(ym), ym, ...p, videos: 0, edits: 0, lps: 0, xQty: 0, cost: 0 });
    }
    saveToServer(); refreshModalUI();
    toast(`Προστέθηκε ${ymLabel(ym)}`);
}
function updateMonth(mId, field, val) {
    const m = getClient().months.find(m => m.id === mId);
    if (!m) return;
    if (field === 'ym') {
        if (!/^\d{4}-\d{2}$/.test(val)) return;
        m.ym = val; m.name = ymLabel(val);
    } else if (field === 'xLabel') {
        m.xLabel = String(val).trim() || 'Άλλο';
    } else {
        m[field] = num(val);
        if (['videos', 'edits', 'lps', 'xQty', 'vPrice', 'ePrice', 'lpPrice', 'xPrice'].includes(field)) m.cost = monthCost(m);
    }
    saveToServer(); refreshModalUI();
}
function deleteMonth(mId) {
    const c = getClient(); const m = c.months.find(x => x.id === mId);
    if (!m || !confirm(`Διαγραφή μήνα ${m.ym ? ymLabel(m.ym) : m.name} (${money(grossCost(m))});`)) return;
    c.months = c.months.filter(x => x.id !== mId); saveToServer(); refreshModalUI();
}

// Πληρωμές
function fillFullPayment() {
    const owed = clientOwed(getClient());
    if (owed > 0) $('newPayAmount').value = owed;
}
function cancelEditPayment() {
    editingPayId = null;
    $('newPayDate').value = today; $('newPayAmount').value = ''; $('newPayDoc').value = '';
    $('newPayMethod').value = localStorageGet('cnc_tam_paymethod') || 'bank';
    $('payFormTitle').innerText = 'Νέα πληρωμή';
    $('paySubmitBtn').innerText = '+ Καταχώρηση πληρωμής';
    hide('payCancelBtn');
    if (activeClientId) refreshModalUI();
}
function editPayment(pid) {
    const p = getClient().payments.find(x => x.id === pid); if (!p) return;
    editingPayId = pid;
    $('newPayDate').value = p.date; $('newPayAmount').value = p.amount;
    $('newPayMethod').value = p.method || 'bank'; $('newPayDoc').value = p.doc || '';
    $('payFormTitle').innerText = 'Επεξεργασία πληρωμής';
    $('paySubmitBtn').innerText = '✓ Αποθήκευση';
    show('payCancelBtn');
    refreshModalUI();
    $('payForm').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function addPayment() {
    const amount = num($('newPayAmount').value);
    if (!amount) { toast('Βάλε ποσό'); return; }
    const data = { date: $('newPayDate').value || today, amount, method: $('newPayMethod').value, doc: $('newPayDoc').value.trim() };
    localStorageSet('cnc_tam_paymethod', data.method);
    const c = getClient();
    if (editingPayId) {
        Object.assign(c.payments.find(x => x.id === editingPayId), data);
        toast('Η πληρωμή ενημερώθηκε');
    } else {
        c.payments.push({ id: newId(), ...data });
        toast(`Είσπραξη ${money(amount)} καταχωρήθηκε`);
    }
    saveToServer(); cancelEditPayment();
}
function deletePayment(pid) {
    const c = getClient(); const p = c.payments.find(x => x.id === pid);
    if (!p || !confirm(`Διαγραφή πληρωμής ${money(p.amount)} (${formatDate(p.date)});`)) return;
    c.payments = c.payments.filter(x => x.id !== pid);
    if (editingPayId === pid) cancelEditPayment();
    saveToServer(); refreshModalUI();
}

// Εκκρεμότητες
function addNote() {
    const text = $('newNoteText').value.trim();
    if (!text) return;
    getClient().notes.push({ id: newId(), date: $('newNoteDate').value || today, text, done: false });
    saveToServer(); refreshModalUI(); $('newNoteText').value = '';
}
function toggleNote(nid) { const n = getClient().notes.find(x => x.id === nid); n.done = !n.done; saveToServer(); refreshModalUI(); }
function editNote(nid) {
    const n = getClient().notes.find(x => x.id === nid);
    const text = prompt('Επεξεργασία:', n.text);
    if (text === null || !text.trim()) return;
    const date = prompt('Ημερομηνία (ΕΕΕΕ-ΜΜ-ΗΗ):', n.date);
    n.text = text.trim();
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) n.date = date;
    saveToServer(); refreshModalUI();
}
function deleteNote(nid) { const c = getClient(); c.notes = c.notes.filter(n => n.id !== nid); saveToServer(); refreshModalUI(); }
function deleteCurrentClient() {
    const c = getClient();
    if (confirm(`Διαγραφή του project «${c.name}» οριστικά;\n(Θα χαθούν και οι πληρωμές του)`)) {
        db.clients = db.clients.filter(x => x.id !== activeClientId); closeModal(); saveToServer();
    }
}

// ================= ΠΑΡΑΘΥΡΑ: Esc & κλικ έξω =================
const MODALS = [['fixMonthsModal', closeFixMonths], ['overdueModal', closeOverdueModal], ['settingsModal', closeSettingsModal], ['calendarModal', closeCalendarModal], ['expensesModal', closeExpensesModal], ['newClientModal', closeNewClientModal], ['clientModal', closeModal]];
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const open = MODALS.find(([id]) => isOpen(id));
    if (open) open[1]();
});
MODALS.forEach(([id, close]) => {
    const el = $(id);
    el.addEventListener('mousedown', (e) => { el._downOnBackdrop = e.target === el; });
    el.addEventListener('click', (e) => { if (e.target === el && el._downOnBackdrop) close(); });
});

// ================= OFFLINE / APP =================
if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => navigator.serviceWorker.register('/tam/sw.js', { scope: '/tam/' }).catch(() => {}));
}

// Αυτόματη είσοδος αν έχει αποθηκευτεί PIN
if (localStorageGet(PIN_KEY)) unlockApp(true);
