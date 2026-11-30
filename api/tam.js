const KEY = 'clickclip_crm';
const BACKUP_TTL_SECONDS = 60 * 60 * 24 * 90; // ημερήσια backups κρατιούνται 90 μέρες

export default async function handler(req, res) {
    res.setHeader('Cache-Control', 'no-store');

    // 1. Έλεγχος ασφαλείας (PIN) — αν δεν έχει οριστεί SECRET_PIN, δεν μπαίνει κανείς
    const secret = process.env.SECRET_PIN;
    if (!secret || req.headers['x-pin'] !== secret) {
        return res.status(401).json({ error: 'Unauthorized' });
    }

    // 2. Κωδικοί του Vercel KV (Upstash)
    const kvUrl = process.env.KV_REST_API_URL;
    const kvToken = process.env.KV_REST_API_TOKEN;
    const auth = { Authorization: `Bearer ${kvToken}` };

    async function kvGet(key) {
        const r = await fetch(`${kvUrl}/get/${key}`, { headers: auth });
        if (!r.ok) throw new Error(`KV get ${r.status}`);
        const data = await r.json();
        if (!data.result) return null;
        return typeof data.result === 'string' ? JSON.parse(data.result) : data.result;
    }

    async function kvCommand(cmd) {
        const r = await fetch(kvUrl, {
            method: 'POST',
            headers: { ...auth, 'Content-Type': 'application/json' },
            body: JSON.stringify(cmd)
        });
        const data = await r.json().catch(() => ({}));
        if (!r.ok || data.error) throw new Error(`KV ${cmd[0]} failed`);
        return data;
    }

    // --- ΖΗΤΗΣΗ ΔΕΔΟΜΕΝΩΝ (GET) ---
    if (req.method === 'GET') {
        try {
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
