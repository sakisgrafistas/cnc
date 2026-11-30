import { timingSafeEqual } from 'node:crypto';

const KEY = 'clickclip_crm';
const BACKUP_TTL_SECONDS = 60 * 60 * 24 * 90; // ημερήσια backups κρατιούνται 90 μέρες
const MAX_FAILS = 5;                           // λάθος PIN πριν κλειδώσει
const LOCK_SECONDS = 15 * 60;                  // κλείδωμα 15 λεπτά
const BACKUP_KEY_RE = /^clickclip_crm:(prev|backup:\d{4}-\d{2}-\d{2})$/;

function samePin(a, b) {
    const x = Buffer.from(String(a || ''));
    const y = Buffer.from(String(b || ''));
    return x.length === y.length && timingSafeEqual(x, y);
}

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');

    const kvUrl = process.env.KV_REST_API_URL;
    const kvToken = process.env.KV_REST_API_TOKEN;
    const auth = { Authorization: `Bearer ${kvToken}` };

    async function kvGetRaw(key) {
        const r = await fetch(`${kvUrl}/get/${encodeURIComponent(key)}`, { headers: auth });
        if (!r.ok) throw new Error(`KV get ${r.status}`);
        return (await r.json()).result;
    }
    async function kvGet(key) {
        const v = await kvGetRaw(key);
        if (!v) return null;
        return typeof v === 'string' ? JSON.parse(v) : v;
    }
    async function kvCommand(cmd) {
        const r = await fetch(kvUrl, {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify(cmd)
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok || data.error) throw new Error(`KV ${cmd[0]} failed`);
        return data.result;
    }

    // 1. Προστασία από μαντεψιές PIN: 5 λάθη -> κλείδωμα 15 λεπτά (ανά IP)
    const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
    const failKey = `${KEY}:fail:${ip}`;
    let fails = 0;
    try { fails = Number(await kvGetRaw(failKey)) || 0; } catch (e) { /* αν δεν απαντά το KV, συνεχίζουμε */ }
    if (fails >= MAX_FAILS) {
        return res.status(429).json({ error: 'locked', minutes: Math.round(LOCK_SECONDS / 60) });
    }

    // 2. Έλεγχος PIN — αν δεν έχει οριστεί SECRET_PIN, δεν μπαίνει κανείς
    const secret = process.env.SECRET_PIN;
    if (!secret || !samePin(req.headers['x-pin'], secret)) {
        try {
            await kvCommand(['INCR', failKey]);
            await kvCommand(['EXPIRE', failKey, String(LOCK_SECONDS)]);
        } catch (e) { /* συνεχίζουμε */ }
        return res.status(401).json({ error: 'Unauthorized', remaining: Math.max(0, MAX_FAILS - fails - 1) });
    }
    if (fails > 0) { try { await kvCommand(['DEL', failKey]); } catch (e) {} }

    const query = new URL(req.url || '/', 'http://local').searchParams;

    // --- ΖΗΤΗΣΗ ΔΕΔΟΜΕΝΩΝ (GET) ---
    if (req.method === 'GET') {
        try {
            // Λίστα διαθέσιμων backups
            if (query.has('backups')) {
                const keys = [`${KEY}:prev`, ...((await kvCommand(['KEYS', `${KEY}:backup:*`])) || [])];
                const values = keys.length ? await kvCommand(['MGET', ...keys]) : [];
                const list = keys.map((key, i) => {
                    if (!values[i]) return null;
                    try {
                        const d = JSON.parse(values[i]);
                        return {
                            key,
                            date: key.endsWith(':prev') ? null : key.split(':').pop(),
                            savedAt: d.savedAt || null,
                            clients: Array.isArray(d.clients) ? d.clients.length : 0,
                            expenses: Array.isArray(d.expenses) ? d.expenses.length : 0
                        };
                    } catch (e) { return null; }
                }).filter(Boolean);
                return res.status(200).json(list);
            }
            // Ένα συγκεκριμένο backup
            if (query.has('backup')) {
                const key = query.get('backup');
                if (!BACKUP_KEY_RE.test(key)) return res.status(400).json({ error: 'Invalid backup' });
                const data = await kvGet(key);
                if (!data) return res.status(404).json({ error: 'Not found' });
                return res.status(200).json(data);
            }

            const db = (await kvGet(KEY)) || { clients: [], expenses: [], rev: 0 };
            return res.status(200).json(db);
        } catch (error) {
            return res.status(500).json({ error: 'Failed to read database' });
        }
    }

    // --- ΑΠΟΘΗΚΕΥΣΗ (POST) ---
    if (req.method === 'POST') {
        const body = req.body;
        // Προστασία: ποτέ μην γράψεις κενά/χαλασμένα δεδομένα πάνω στα σωστά
        if (!body || !Array.isArray(body.clients) || !Array.isArray(body.expenses)) {
            return res.status(400).json({ error: 'Invalid data' });
        }

        try {
            const current = await kvGet(KEY);
            const currentRev = (current && current.rev) || 0;

            // Αν άλλη συσκευή έχει αποθηκεύσει στο μεταξύ, μην την πατήσεις
            if (current && (body.rev || 0) !== currentRev) {
                return res.status(409).json({ error: 'conflict', data: current });
            }

            const next = { ...body, rev: currentRev + 1, savedAt: new Date().toISOString() };

            // Backups (δεν μπλοκάρουν την αποθήκευση αν αποτύχουν)
            if (current) {
                const day = new Date().toISOString().slice(0, 10);
                const old = JSON.stringify(current);
                try {
                    await kvCommand(['SET', `${KEY}:prev`, old]);
                    await kvCommand(['SET', `${KEY}:backup:${day}`, old, 'EX', String(BACKUP_TTL_SECONDS), 'NX']);
                } catch (e) { /* συνεχίζουμε */ }
            }

            const r = await fetch(`${kvUrl}/set/${KEY}`, {
                method: 'POST',
                headers: auth,
                body: JSON.stringify(next)
            });
            if (!r.ok) throw new Error(`KV set ${r.status}`);

            return res.status(200).json({ success: true, rev: next.rev, savedAt: next.savedAt });
        } catch (error) {
            return res.status(500).json({ error: 'Failed to write to database' });
        }
    }

    res.status(405).json({ error: 'Method Not Allowed' });
}
