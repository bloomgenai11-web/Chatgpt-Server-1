const fs = require('fs');
const path = require('path');
const https = require('https');
const http = require('http');
const { AsyncLocalStorage } = require('async_hooks');

/** Tag log per task. ALS supaya request paralel tidak saling timpa nomor. */
const _als = new AsyncLocalStorage();
function setChatgptLogCtx({ cookieId, poolSlot } = {}) {
    const ctx = {
        cookieId: cookieId ? String(cookieId) : '',
        poolSlot: poolSlot != null && poolSlot !== '' ? String(poolSlot) : '',
    };
    const store = _als.getStore();
    if (store) Object.assign(store, ctx);
    else _als.enterWith(ctx);
}
function chatgptTag() {
    const _logCtx = _als.getStore() || { cookieId: '', poolSlot: '' };
    const parts = [];
    if (_logCtx.cookieId) {
        const m = String(_logCtx.cookieId).match(/(\d+)\s*$/);
        parts.push(m ? ('CHATGPT_' + m[1]) : _logCtx.cookieId);
    }
    if (_logCtx.poolSlot) parts.push('P' + _logCtx.poolSlot);
    return parts.length ? '[' + parts.join('|') + '] ' : '';
}

(function patchChatgptConsole() {
    if (global.__chatgptLogPatched) return;
    global.__chatgptLogPatched = true;
    const _orig = console.log.bind(console);
    const _err = console.error.bind(console);
    function stamp(args) {
        if (!args.length || typeof args[0] !== 'string') return args;
        if (!args[0].includes('[CHATGPT]')) return args;
        const tag = chatgptTag().trim();
        if (!tag) return args;
        // Hindari double-tag
        if (args[0].includes(tag)) return args;
        const out = args.slice();
        out[0] = out[0].replace('[CHATGPT]', tag.trim());
        return out;
    }
    console.log = (...a) => _orig(...stamp(a));
    console.error = (...a) => {
        if (a.length && typeof a[0] === 'string' && a[0].includes('[CHATGPT]')) {
            return _err(...stamp(a));
        }
        return _err(...a);
    };
})();

function chatgptLog(...args) {
    if (args.length && typeof args[0] === 'string') {
        args[0] = args[0].replace(/\[CHATGPT\]/g, '[CHATGPT] ' + chatgptTag().trimEnd()).replace(/\[CHATGPT\] \[/g, '[CHATGPT] [');
        // Normalize: [CHATGPT] [cookie] message
        if (args[0].startsWith('[CHATGPT]') && chatgptTag()) {
            const tag = chatgptTag().trim();
            if (!args[0].includes(tag)) {
                args[0] = args[0].replace('[CHATGPT]', '[CHATGPT] ' + tag);
            }
        }
    }
    console.log(...args);
}

// =====================================================================
// ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã‚ÂÃƒÂ¢Ã¢â€šÂ¬Ã‹Å“ FUNGSI SEDOT NATIVE (Menggunakan Context Playwright)
// =====================================================================
async function sedotNative(urlTarget, destPath, context) {
    const cookiesArray = await context.cookies();
    const cookieStr = cookiesArray.map(c => `${c.name}=${c.value}`).join('; ');
    
    return new Promise((resolve, reject) => {
        const lib = urlTarget.startsWith('https') ? https : http;
        const req = lib.get(urlTarget, { 
            headers: { 
                'Cookie': cookieStr, 
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:130.0) Gecko/20100101 Firefox/130.0', 
                'Referer': 'https://chatgpt.com/'
            } 
        }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                sedotNative(res.headers.location, destPath, context).then(resolve).catch(reject);
            } else if (res.statusCode === 200 || res.statusCode === 206) {
                const file = fs.createWriteStream(destPath);
                res.pipe(file); file.on('finish', () => { file.close(); resolve(true); });
            } else { reject(new Error(`HTTP Status ${res.statusCode}`)); }
        });
        req.on('error', reject); req.setTimeout(30000, () => { req.destroy(); reject(new Error("Timeout")); });
    });
}

// =====================================================================
// ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œÃƒâ€šÃ‚Â¸ STEP SHOT (dari Script 2)
// =====================================================================
async function stepShot(page, folderHasil, label) {
    try {
        if (!folderHasil) return;
        const safe = String(label || 'step').replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 60);
        const fp = path.join(folderHasil, `step_${Date.now()}_${safe}.png`);
        await page.screenshot({ path: fp, fullPage: false }).catch(() => {});
        console.log(`[CHATGPT] ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œÃƒâ€šÃ‚Â¸ ${label} ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬ ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ ${path.basename(fp)}`);
    } catch (_) {}
}

// =====================================================================
// ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã‹Å“Ãƒâ€šÃ‚Â¤ TUNGGU PROFIL SIAP (dari Script 2)
// =====================================================================
async function deteksiLoginAtauSignup(page) {
    return page.evaluate(() => {
        const texts = [];
        const ambil = (el) => {
            const t = (el.innerText || el.textContent || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
            if (t && t.length < 80) texts.push(t);
            el.querySelectorAll('img[alt]').forEach((img) => {
                const alt = (img.getAttribute('alt') || '').replace(/\s+/g, ' ').trim();
                if (alt && alt.length < 80) texts.push(alt);
            });
        };
        document.querySelectorAll('button, a, [role="button"]').forEach(ambil);
        const body = (document.body && document.body.innerText) ? document.body.innerText.slice(0, 4000) : '';
        const judul = Array.from(document.querySelectorAll('h1, h2')).map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ');

        const patterns = [
            /^log\s*in$/i,
            /^sign\s*up$/i,
            /^sign\s*up\s*\/?\s*log\s*in$/i,
            /^create\s*account$/i,
            /^masuk$/i,
            /^daftar$/i,
            /^log\s*in\s*\/\s*sign\s*up$/i,
        ];
        for (const t of texts) {
            for (const re of patterns) {
                if (re.test(t.trim())) return { hit: true, via: 'btn:' + t };
            }
        }
        if (/log in or sign up/i.test(body) || (/welcome to chatgpt/i.test(body) && /log in/i.test(body))) {
            return { hit: true, via: 'body-auth-wall' };
        }
        if (/登录或注册|sign up or log in|masuk atau daftar|daftar atau masuk/i.test(judul + '\n' + body)) {
            return { hit: true, via: 'judul-auth' };
        }
        if (document.querySelector('[data-testid="login-button"], [data-testid="signup-button"]')) {
            return { hit: true, via: 'testid-auth' };
        }
        const url = String(location.href || '');
        if (/auth\.openai\.com|\/auth\/login|\/log-in(?:\/|$|\?)/i.test(url)) {
            return { hit: true, via: 'url-auth' };
        }

        const composerAda = () => {
            const cukup = (el) => {
                if (!el) return false;
                const st = window.getComputedStyle(el);
                if (!st || st.display === 'none' || st.visibility === 'hidden') return false;
                const r = el.getBoundingClientRect();
                return r.width > 20 && r.height > 10;
            };
            if (cukup(document.querySelector('#prompt-textarea'))) return true;
            if (cukup(document.querySelector('[data-testid="prompt-textarea"]'))) return true;
            return !!document.querySelector('div.ProseMirror[contenteditable="true"]');
        };
        if (composerAda()) return { hit: false, via: '' };

        const adaMerek = texts.some((t) => /google/i.test(t)) || texts.some((t) => /\bapple\b/i.test(t));
        const adaEmail = Array.from(document.querySelectorAll('input')).some((el) => {
            const bag = [el.type, el.name, el.id, el.getAttribute('autocomplete'), el.getAttribute('placeholder'), el.getAttribute('aria-label')].join(' ');
            return el.type === 'email' || /email|e-mail|username|邮箱/i.test(bag);
        });
        if (adaMerek && adaEmail) return { hit: true, via: 'form-oauth' };
        if (texts.some((t) => /google/i.test(t)) && texts.some((t) => /\bapple\b/i.test(t))) {
            return { hit: true, via: 'oauth-duo' };
        }
        return { hit: false, via: '' };
    });
}

function halamanMasihPindah(err) {
    const m = (err && err.message) ? err.message : String(err || '');
    return /Execution context was destroyed|most likely because of a navigation|Target closed|Target page, context or browser has been closed/i.test(m);
}

/**
 * Validasi sesi cookie: BUKAN lewat profil.
 * - Ada Login/Sign up → cookie invalid → throw COOKIE_INVALID
 * - Halaman pindah / reload → masih dimuat, ulang di browser yang sama
 * - Composer siap / tidak ada auth wall → lanjut
 */
async function tungguSesiValid(page, timeoutMs = 45000) {
    console.log('[CHATGPT] Cek sesi (login/signup = cookie invalid)...');
    const t0 = Date.now();
    let lastLog = 0;

    while (Date.now() - t0 < timeoutMs) {
        let auth = { hit: false, via: '' };
        try {
            auth = await deteksiLoginAtauSignup(page);
        } catch (e) {
            if (!halamanMasihPindah(e)) throw e;
            if (Date.now() - lastLog > 2500) {
                lastLog = Date.now();
                console.log(`[CHATGPT] sesi… halaman pindah, tunggu lagi ${Date.now() - t0}ms`);
            }
            await page.waitForTimeout(600);
            continue;
        }
        if (auth.hit) {
            console.log(`[CHATGPT] Auth wall: ${auth.via}`);
            throw new Error('COOKIE_INVALID: terdeteksi tombol/halaman Login atau Sign up (' + auth.via + ')');
        }

        // Composer muncul = sesi cukup untuk lanjut (tanpa wajib profil)
        const composer = await page.evaluate(() => {
            const a = document.querySelector('#prompt-textarea');
            if (a) {
                const st = window.getComputedStyle(a);
                if (st && st.display !== 'none' && st.visibility !== 'hidden') return true;
            }
            return !!(
                document.querySelector('[data-testid="prompt-textarea"]') ||
                document.querySelector('div.ProseMirror[contenteditable="true"]')
            );
        }).catch((e) => {
            if (halamanMasihPindah(e)) return false;
            return false;
        });

        if (composer) {
            console.log(`[CHATGPT] Sesi OK (composer ada, tanpa login wall) ${Date.now() - t0}ms`);
            return;
        }

        if (Date.now() - lastLog > 2500) {
            lastLog = Date.now();
            console.log(`[CHATGPT] sesi… ${Date.now() - t0}ms (tunggu composer / cek auth)`);
        }
        await page.waitForTimeout(400);
    }

    // Timeout: cek auth sekali lagi. Reload bukan cookie mati.
    let auth2 = { hit: false, via: '' };
    try {
        auth2 = await deteksiLoginAtauSignup(page);
    } catch (e) {
        if (!halamanMasihPindah(e)) throw e;
        console.log('[CHATGPT] Timeout cek sesi, halaman masih pindah — lanjut ke composer');
        return;
    }
    if (auth2.hit) {
        throw new Error('COOKIE_INVALID: terdeteksi Login/Sign up (' + auth2.via + ')');
    }
    console.log('[CHATGPT] Timeout cek sesi tanpa auth wall — lanjut ke composer');
}

/** Klik nyata di area kosong (pinggir kanan tengah / bawah tengah) untuk menutup NUX/overlay */
async function klikAreaKosong(page) {
    try {
        const vp = page.viewportSize() || { width: 1920, height: 1080 };
        // Tengah-kanan (bukan di atas dialog tengah)
        const x1 = Math.floor(vp.width * 0.92);
        const y1 = Math.floor(vp.height * 0.50);
        // Bawah-tengah
        const x2 = Math.floor(vp.width * 0.50);
        const y2 = Math.floor(vp.height * 0.92);

        await page.mouse.click(x1, y1, { delay: 40 });
        await page.waitForTimeout(120);
        await page.mouse.click(x2, y2, { delay: 40 });
        await page.waitForTimeout(150);
    } catch (_) {}
}

// =====================================================================
// ÃƒÆ’Ã‚Â¢Ãƒâ€šÃ‚ÂÃƒâ€šÃ‚Â³ TUNGGU COMPOSER SIAP (dari Script 2)
// =====================================================================
/** Cari elemen composer di semua varian UI ChatGPT */
function composerFinderScript() {
    return (() => {
        const visible = (el) => {
            if (!el) return false;
            const st = window.getComputedStyle(el);
            if (!st || st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return false;
            const r = el.getBoundingClientRect();
            return r.width > 20 && r.height > 10;
        };
        const candidates = [];
        const push = (el, how) => { if (el && visible(el)) candidates.push({ el, how }); };

        push(document.querySelector('#prompt-textarea'), 'id');
        push(document.querySelector('[data-testid="prompt-textarea"]'), 'testid');
        document.querySelectorAll('div.ProseMirror[contenteditable="true"], [contenteditable="true"].ProseMirror').forEach((el) => push(el, 'prose'));
        // UI penuh: placeholder "Ask ChatGPT" / "Tanyakan apa saja" ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â contenteditable di form utama
        document.querySelectorAll('[contenteditable="true"]').forEach((el) => {
            const ph = (el.getAttribute('data-placeholder') || el.getAttribute('aria-placeholder') || el.getAttribute('placeholder') || '').toLowerCase();
            const al = (el.getAttribute('aria-label') || '').toLowerCase();
            if (/ask chatgpt|tanyakan|message|pesan|prompt/i.test(ph + ' ' + al)) push(el, 'ph');
            else if (visible(el) && el.closest('form')) push(el, 'form-ce');
        });
        // textarea biasa
        document.querySelectorAll('textarea').forEach((el) => {
            const ph = (el.getAttribute('placeholder') || '').toLowerCase();
            if (/ask|tanya|message|chatgpt/i.test(ph) || el.id === 'prompt-textarea') push(el, 'textarea');
        });

        if (!candidates.length) return null;
        // prioritaskan yang di tengah bawah viewport (composer utama)
        candidates.sort((a, b) => {
            const rb = b.el.getBoundingClientRect();
            const ra = a.el.getBoundingClientRect();
            return (rb.y + rb.height) - (ra.y + ra.height);
        });
        return candidates[0].how;
    })();
}

async function tungguComposerSiap(page, timeoutMs = 60000) {
    console.log('[CHATGPT] ÃƒÆ’Ã‚Â¢Ãƒâ€šÃ‚ÂÃƒâ€šÃ‚Â³ Menunggu kolom teks (composer) siap...');
    await page.waitForFunction(() => {
        const visible = (el) => {
            if (!el) return false;
            const st = window.getComputedStyle(el);
            if (!st || st.display === 'none' || st.visibility === 'hidden') return false;
            const r = el.getBoundingClientRect();
            return r.width > 20 && r.height > 10;
        };
        if (visible(document.querySelector('#prompt-textarea'))) return true;
        if (visible(document.querySelector('[data-testid="prompt-textarea"]'))) return true;
        if (document.querySelector('div.ProseMirror[contenteditable="true"]')) return true;
        for (const el of document.querySelectorAll('[contenteditable="true"]')) {
            if (!visible(el)) continue;
            const ph = (el.getAttribute('data-placeholder') || el.getAttribute('aria-label') || '').toLowerCase();
            if (/ask|tanya|message|chatgpt|prompt/i.test(ph) || el.closest('form')) return true;
        }
        for (const el of document.querySelectorAll('textarea')) {
            if (visible(el)) return true;
        }
        // UI "Ask ChatGPT" pill: ada tombol mic/send di bar yang sama
        if (document.querySelector('[data-testid="send-button"], button[aria-label*="Send" i], button[aria-label*="Kirim" i]')) {
            if (document.querySelector('[contenteditable="true"], textarea')) return true;
        }
        return false;
    }, { timeout: timeoutMs });
    console.log('[CHATGPT] ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ Composer siap');
}

async function suntikPromptKeComposer(page, promptTeks) {
    // Klik nyata ke area composer dulu (aktifkan focus di UI penuh)
    const clicked = await page.evaluate(() => {
        const visible = (el) => {
            if (!el) return false;
            const st = window.getComputedStyle(el);
            if (!st || st.display === 'none' || st.visibility === 'hidden') return false;
            const r = el.getBoundingClientRect();
            return r.width > 20 && r.height > 10;
        };
        const list = [];
        const add = (el) => { if (visible(el)) list.push(el); };
        add(document.querySelector('#prompt-textarea'));
        add(document.querySelector('[data-testid="prompt-textarea"]'));
        document.querySelectorAll('div.ProseMirror[contenteditable="true"], [contenteditable="true"]').forEach(add);
        document.querySelectorAll('textarea').forEach(add);
        if (!list.length) return null;
        list.sort((a, b) => b.getBoundingClientRect().y - a.getBoundingClientRect().y);
        const el = list[0];
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + Math.min(r.height / 2, 24) };
    });

    if (clicked) {
        await page.mouse.click(clicked.x, clicked.y, { delay: 30 });
        await page.waitForTimeout(150);
    }

    const ok = await page.evaluate((teks) => {
        const visible = (el) => {
            if (!el) return false;
            const st = window.getComputedStyle(el);
            if (!st || st.display === 'none' || st.visibility === 'hidden') return false;
            const r = el.getBoundingClientRect();
            return r.width > 20 && r.height > 10;
        };
        const list = [];
        const add = (el) => { if (visible(el)) list.push(el); };
        add(document.querySelector('#prompt-textarea'));
        add(document.querySelector('[data-testid="prompt-textarea"]'));
        document.querySelectorAll('div.ProseMirror[contenteditable="true"], [contenteditable="true"]').forEach(add);
        document.querySelectorAll('textarea').forEach(add);
        if (!list.length) return false;
        list.sort((a, b) => b.getBoundingClientRect().y - a.getBoundingClientRect().y);
        const el = list[0];
        el.focus();
        try {
            document.execCommand('selectAll', false, null);
            document.execCommand('insertText', false, teks);
        } catch (e) {
            if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
                el.value = teks;
                el.dispatchEvent(new Event('input', { bubbles: true }));
            } else {
                el.textContent = teks;
                el.dispatchEvent(new InputEvent('input', { bubbles: true, data: teks }));
            }
        }
        return (el.innerText || el.textContent || el.value || '').trim().length > 0;
    }, promptTeks);

    if (!ok) {
        // Fallback keyboard type
        await page.keyboard.type(promptTeks, { delay: 8 });
    }
    return true;
}

/**
 * Sinyal tombol composer ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â hanya elemen TERLIHAT (abaikan salinan hidden).
 * Dari HTML nyata (ID + EN):
 *   send_ready : #composer-submit-button[data-testid=send-button]  aria "Kirim perintah" | "Send" | "Send prompt"
 *   processing : #composer-submit-button[data-testid=stop-button]  aria "Hentikan jawaban" | "Stop"
 *   uploading  : tombol submit ber-spinner (lampiran belum selesai) ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â nanti berganti jadi Stop
 *   idle       : aria "Mulai Suara" | "Start Voice"  (bukan #composer-submit-button)
 * Selesai tugas = idle (suara) DAN tombol salin baru:
 *   [data-testid=copy-turn-action-button] aria "Salin respons" | "Copy"
 */
async function bacaStatusTombolComposer(page) {
    return page.evaluate(() => {
        const terlihat = (el) => {
            if (!el || !el.isConnected) return false;
            if (el.closest('[hidden]')) return false;
            if (el.getAttribute('aria-hidden') === 'true') return false;
            const r = el.getBoundingClientRect();
            if (r.width < 4 || r.height < 4) return false;
            let p = el;
            while (p && p !== document.documentElement) {
                if (p.hasAttribute && p.hasAttribute('hidden')) return false;
                const cs = window.getComputedStyle(p);
                if (cs.display === 'none' || cs.visibility === 'hidden') return false;
                p = p.parentElement;
            }
            return true;
        };
        const composerKosong = () => {
            const nodes = Array.from(document.querySelectorAll('#prompt-textarea, textarea, [contenteditable="true"]'));
            const el = nodes.find((n) => {
                const r = n.getBoundingClientRect();
                return r.width > 20 && r.height > 8;
            });
            if (!el) return false;
            const t = (el.innerText || el.value || '').replace(/[\u200b\u00a0]/g, '').trim();
            return t.length === 0;
        };
        const meta = (b) => {
            const r = b.getBoundingClientRect();
            return {
                id: b.id || '',
                testid: b.getAttribute('data-testid') || '',
                aria: (b.getAttribute('aria-label') || '').trim(),
                spin: !!(
                    b.querySelector('.animate-spin, [class*="animate-spin"]') ||
                    b.getAttribute('aria-busy') === 'true'
                ),
                right: r.right,
                w: r.width,
                h: r.height,
                inForm: !!b.closest('form'),
                plus: b.id === 'composer-plus-btn' ||
                    b.getAttribute('data-testid') === 'composer-plus-btn' ||
                    b.getAttribute('data-composer-navigation-target') === 'add-context',
                submitId: b.id === 'composer-submit-button',
                typeSubmit: (b.getAttribute('type') || '').toLowerCase() === 'submit',
                busy: b.getAttribute('aria-busy') === 'true',
                disabled: !!b.disabled || b.getAttribute('aria-disabled') === 'true',
                // Ikon ini sama di semua bahasa. Yang berubah hanya aria-label.
                // Hash file svg (icons-XXXX.svg) dan class Icon-XXXX boleh berubah; nama ikon tidak.
                iconVoice: Array.from(b.querySelectorAll('use')).some((u) => {
                    const h = u.getAttribute('href') || u.getAttribute('xlink:href') || '';
                    return h.includes('codex-icon-voice');
                }),
                iconStop: Array.from(b.querySelectorAll('use')).some((u) => {
                    const h = u.getAttribute('href') || u.getAttribute('xlink:href') || '';
                    return /codex-icon-stop|icon-player-stop|icon-stop/i.test(h);
                })
            };
        };
        const list = Array.from(document.querySelectorAll('button')).filter(terlihat).map(meta);
        const kosong = composerKosong();
        const isStop = (x) =>
            x.testid === 'stop-button' ||
            x.iconStop ||
            /^hentikan jawaban$/i.test(x.aria) ||
            /^stop$/i.test(x.aria);
        const isSend = (x) =>
            !isStop(x) && (
                x.testid === 'send-button' ||
                (x.submitId && !kosong) ||
                (x.typeSubmit && x.inForm && !kosong) ||
                /^kirim perintah$/i.test(x.aria) ||
                /^kirim$/i.test(x.aria) ||
                /^send prompt$/i.test(x.aria) ||
                /^send$/i.test(x.aria) ||
                /^send message$/i.test(x.aria)
            );
        const isVoiceAria = (x) =>
            /^(mulai suara|start voice)$/i.test(x.aria) ||
            /voice|suara|microphone|mikrofon|dictate|dictation/i.test(x.aria);
        const stop = list.find(isStop);
        const send = list.find(isSend);
        let voice = list.find((x) => !x.plus && !isStop(x) && !isSend(x) && x.iconVoice);
        let via = voice ? 'icon' : '';
        if (!voice) {
            voice = list.find((x) => !x.plus && !isStop(x) && !isSend(x) && isVoiceAria(x));
            if (voice) via = 'aria';
        }
        // Cadangan terakhir: kolom kosong, tombol bulat paling kanan, bukan plus dan bukan submit.
        if (!voice && !stop && !send && kosong) {
            const calon = list.filter((x) =>
                x.inForm && !x.plus && !x.submitId &&
                x.w >= 16 && x.w <= 64 && x.h >= 16 && x.h <= 64
            );
            calon.sort((a, b) => b.right - a.right);
            if (calon[0]) {
                voice = calon[0];
                via = 'struktur';
            }
        }
        // Lampiran belum selesai: tombol submit berputar, aria-busy, disabled.
        // Tidak punya id Kirim/Stop dan labelnya beda tiap bahasa
        // ("File upload pending" / "Pengunggahan file tertunda"). Jangan pakai teks.
        const isUpload = (x) =>
            !x.plus && !isStop(x) && x.inForm && x.spin && (x.busy || x.disabled) &&
            (x.typeSubmit || x.submitId || x.testid === 'send-button' || x.testid === 'composer-submit-button');
        const upload = !stop && list.find(isUpload);
        const isCopy = (x) =>
            x.testid === 'copy-turn-action-button' ||
            /^salin respons$/i.test(x.aria) ||
            /^copy$/i.test(x.aria) ||
            /^copy response$/i.test(x.aria) ||
            /^copy message$/i.test(x.aria);
        const copyCount = list.filter(isCopy).length;
        let status = 'unknown';
        if (stop) status = 'processing';
        else if (upload) status = 'uploading';
        else if (send) status = 'send_ready';
        else if (voice) status = 'idle';
        if (status === 'uploading') via = 'aria-busy';
        const top = stop || upload || send || voice || {};
        return {
            status,
            aria: top.aria || '',
            testid: top.testid || '',
            copyCount,
            voice: !!voice,
            stop: !!stop,
            via
        };
    }).catch(() => ({ status: 'unknown', aria: '', testid: '', copyCount: 0, voice: false, stop: false, via: '' }));
}

async function tungguStartVoice(page, timeoutMs = 45000) {
    console.log('[CHATGPT] ðŸ‘ Menunggu Start Voice / Mulai Suara sebelum upload/aksi...');
    const t0 = Date.now();
    let lastLog = 0;
    while (Date.now() - t0 < timeoutMs) {
        const st = await bacaStatusTombolComposer(page);
        if (st.status === 'idle' && st.voice) {
            console.log(`[CHATGPT] âœ… Composer idle (${Date.now() - t0}ms) via=${st.via || '?'} aria="${st.aria}"`);
            return st;
        }
        // send_ready juga berarti composer siap input (kadang voice diganti kirim kosong)
        // Paneer minta khusus Start Voice â€” jangan anggap send_ready cukup.
        if (Date.now() - lastLog > 2500) {
            lastLog = Date.now();
            console.log(`[CHATGPT] tunggu voiceâ€¦ ${Date.now() - t0}ms status=${st.status} voice=${st.voice} aria="${st.aria}"`);
        }
        await page.waitForTimeout(400);
    }
    throw new Error('TIMEOUT: Start Voice / Mulai Suara tidak muncul dalam ' + timeoutMs + 'ms');
}

/** Tutup dialog "which image" tanpa Escape â€” Escape bisa melepas pill Buat gambar. */
async function tutupDialogPengganggu(page) {
    await page.evaluate(() => {
        const dialogs = Array.from(document.querySelectorAll('[role="dialog"]'));
        for (const d of dialogs) {
            const t = (d.innerText || '').toLowerCase();
            if (!/which image do you like|gambar mana yang|which response|which answer/.test(t)) continue;
            const btn = Array.from(d.querySelectorAll('button')).find((b) => {
                const label = ((b.innerText || '') + ' ' + (b.getAttribute('aria-label') || '')).toLowerCase();
                return /skip|lewati|not now|nanti|close|tutup|batal|cancel|later/.test(label);
            });
            if (btn) {
                try { btn.click(); } catch (e) {}
            }
        }
    }).catch(() => {});
}

/**
 * Klik koordinat nyata (mouse), bukan locator.click.
 * locator.click sering timeout padahal elemen sudah ketemu.
 */
async function klikDiTitik(page, cari) {
    const box = await page.evaluate(cari).catch(() => null);
    if (!box || !Number.isFinite(box.x) || !Number.isFinite(box.y)) return '';
    await page.mouse.click(box.x, box.y, { delay: 40 });
    return box.label || 'mouse';
}

async function klikSendMouse(page) {
    const info = await page.evaluate(() => {
        const terlihat = (el) => {
            if (!el || !el.isConnected) return false;
            if (el.getAttribute('aria-hidden') === 'true') return false;
            const r = el.getBoundingClientRect();
            if (r.width < 8 || r.height < 8) return false;
            const cs = window.getComputedStyle(el);
            return cs.display !== 'none' && cs.visibility !== 'hidden';
        };
        const buttons = Array.from(document.querySelectorAll('button')).filter(terlihat);
        const cocok = (b) => {
            const testid = b.getAttribute('data-testid') || '';
            const aria = (b.getAttribute('aria-label') || '').trim();
            if (testid === 'stop-button' || /^stop$/i.test(aria) || /^hentikan jawaban$/i.test(aria)) return false;
            const type = (b.getAttribute('type') || '').toLowerCase();
            const form = b.closest('form[data-chatgpt-composer]');
            if (form && type === 'submit') return true;
            return b.id === 'composer-submit-button' ||
                testid === 'send-button' ||
                /^kirim perintah$/i.test(aria) ||
                /^kirim$/i.test(aria) ||
                /^send prompt$/i.test(aria) ||
                /^send message$/i.test(aria) ||
                /^send$/i.test(aria);
        };
        const list = buttons.filter(cocok);
        list.sort((a, b) => {
            const skor = (el) => (el.id === 'composer-submit-button' ? 2 : 0) + (el.getAttribute('data-testid') === 'send-button' ? 1 : 0);
            return skor(b) - skor(a);
        });
        const btn = list[0];
        if (!btn) return null;
        let r = btn.getBoundingClientRect();
        if (r.top < 0 || r.left < 0 || r.bottom > window.innerHeight || r.right > window.innerWidth) {
            btn.scrollIntoView({ block: 'center', inline: 'nearest' });
            r = btn.getBoundingClientRect();
        }
        const x = r.x + r.width / 2;
        const y = r.y + r.height / 2;
        const top = document.elementFromPoint(x, y);
        const kena = !!(top && (top === btn || btn.contains(top)));
        const penutup = (!kena && top)
            ? String(top.getAttribute('aria-label') || top.getAttribute('class') || top.tagName).slice(0, 80)
            : '';
        return {
            x, y, kena, penutup,
            label: 'mouse:' + (btn.getAttribute('aria-label') || btn.id || 'send')
        };
    }).catch(() => null);
    if (info && info.kena) {
        await page.mouse.click(info.x, info.y, { delay: 40 });
        await page.waitForTimeout(500);
        return info.label;
    }
    if (info && !info.kena) {
        console.log(`[CHATGPT] Titik kirim tertutup oleh: ${info.penutup}. Klik tombolnya langsung.`);
        const ok = await page.evaluate(() => {
            const terlihat = (el) => {
                if (!el || !el.isConnected) return false;
                const r = el.getBoundingClientRect();
                if (r.width < 8 || r.height < 8) return false;
                const cs = window.getComputedStyle(el);
                return cs.display !== 'none' && cs.visibility !== 'hidden';
            };
            const buttons = Array.from(document.querySelectorAll('button')).filter(terlihat);
            const btn = buttons.find((b) => {
                const type = (b.getAttribute('type') || '').toLowerCase();
                return type === 'submit' && b.closest('form[data-chatgpt-composer]');
            });
            if (!btn) return false;
            btn.click();
            return true;
        }).catch(() => false);
        await page.waitForTimeout(500);
        if (ok) return info.label + '_langsung';
    }
    const pending = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll('form button'));
        return buttons.some((b) => {
            if (b.id === 'composer-plus-btn') return false;
            const type = (b.getAttribute('type') || '').toLowerCase();
            const busy = b.getAttribute('aria-busy') === 'true' || b.disabled || b.getAttribute('aria-disabled') === 'true';
            const spin = !!b.querySelector('[class*="animate-spin"]') || b.getAttribute('aria-busy') === 'true';
            return type === 'submit' && busy && spin;
        });
    }).catch(() => false);
    if (pending) return 'upload-pending';
    return '';
}

async function klikSendAtauEnter(page) {
    const how = await klikSendMouse(page);
    if (how) return how;
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
    return 'enter';
}

async function kirimTerkonfirmasi(page, promptTeks) {
    const cup = (promptTeks || '').trim().slice(0, 48);
    const t0 = Date.now();
    while (Date.now() - t0 < 8000) {
        const st = await bacaStatusTombolComposer(page);
        // Stop, ATAU spinner upload (prompt masih di kolom sampai lampiran selesai, lalu jadi Stop sendiri).
        if (st.status === 'processing' || st.status === 'uploading' || st.stop) {
            if (st.status === 'uploading') console.log(`[CHATGPT] Kirim diterima: upload tertunda via=${st.via} aria="${st.aria}"`);
            return true;
        }
        const masihDiKolom = await page.evaluate((cuplikan) => {
            if (!cuplikan) return false;
            const nodes = Array.from(document.querySelectorAll('#prompt-textarea, textarea, [contenteditable="true"]'));
            return nodes.some((el) => ((el.innerText || el.value || '').trim()).includes(cuplikan));
        }, cup).catch(() => false);
        // Prompt sudah keluar dari kolom = kirim terjadi, meski tombol belum sempat berganti jadi Stop.
        if (!masihDiKolom) return true;
        await page.waitForTimeout(400);
    }
    return false;
}

let nomorLaporanKirim = 0;

async function tekanEnterComposer(page) {
    const pos = await page.evaluate(() => {
        const terlihat = (el) => {
            if (!el) return false;
            const r = el.getBoundingClientRect();
            return r.width > 20 && r.height > 8;
        };
        const list = [];
        const add = (el) => { if (terlihat(el)) list.push(el); };
        add(document.querySelector('#prompt-textarea'));
        add(document.querySelector('[data-testid="prompt-textarea"]'));
        document.querySelectorAll('div.ProseMirror[contenteditable="true"], [contenteditable="true"]').forEach(add);
        if (!list.length) return null;
        list.sort((a, b) => b.getBoundingClientRect().y - a.getBoundingClientRect().y);
        const el = list[0];
        el.focus();
        const r = el.getBoundingClientRect();
        return { x: r.x + Math.min(28, r.width / 2), y: r.y + Math.min(18, r.height / 2) };
    }).catch(() => null);
    if (pos) await page.mouse.click(pos.x, pos.y, { delay: 30 }).catch(() => {});
    await page.waitForTimeout(150);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(400);
}

async function simpanLaporanGagalKirim(folderHasil, htmlSebelum, page) {
    if (!folderHasil) return;
    const root = path.join(folderHasil, 'laporan');
    fs.mkdirSync(root, { recursive: true });
    let n = nomorLaporanKirim;
    if (!n) {
        const ada = fs.readdirSync(root).filter((name) => /^fail_send_\d+$/.test(name));
        const max = ada.reduce((m, name) => Math.max(m, parseInt(name.slice(10), 10) || 0), 0);
        n = max;
    }
    n += 1;
    nomorLaporanKirim = n;
    const dir = path.join(root, `fail_send_${n}`);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'before.html'), htmlSebelum || '', 'utf8');
    const htmlSesudah = await page.content().catch(() => '');
    fs.writeFileSync(path.join(dir, 'after.html'), htmlSesudah || '', 'utf8');
    console.log(`[CHATGPT] Laporan gagal kirim → laporan/fail_send_${n}/before.html + after.html`);
}

function slugJejak(s) {
    return String(s || 'tanpa').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || 'tanpa';
}

function buatJejakKirim(folderHasil) {
    if (!folderHasil) return null;
    const root = path.join(folderHasil, 'laporan');
    fs.mkdirSync(root, { recursive: true });
    const id = Date.now();
    const dir = path.join(root, `kirim_${id}_berjalan`);
    fs.mkdirSync(dir, { recursive: true });
    return { id, dir, root, langkah: 0, daftar: [] };
}

async function simpanHtmlJejak(jejak, page, nama) {
    if (!jejak) return '';
    jejak.langkah += 1;
    const file = `${String(jejak.langkah).padStart(2, '0')}_${slugJejak(nama)}.html`;
    const html = await page.content().catch(() => '');
    fs.writeFileSync(path.join(jejak.dir, file), html || '', 'utf8');
    jejak.daftar.push(file);
    console.log(`[CHATGPT] HTML ${file}`);
    return file.replace(/\.html$/, '');
}

function tutupJejakKirim(jejak, hasil, langkah) {
    if (!jejak) return;
    const tanda = hasil === 'berhasil'
        ? `kirim_${jejak.id}_berhasil_${slugJejak(langkah)}`
        : `kirim_${jejak.id}_gagal`;
    try {
        fs.writeFileSync(path.join(jejak.dir, 'keterangan.txt'), [
            `hasil=${hasil}`,
            `langkah=${langkah || '-'}`,
            ...jejak.daftar
        ].join('\n'));
    } catch (e) {}
    const dest = path.join(jejak.root, tanda);
    try {
        fs.renameSync(jejak.dir, dest);
        console.log(`[CHATGPT] Jejak kirim → laporan/${tanda}/`);
    } catch (e) {
        console.log(`[CHATGPT] Jejak kirim tidak ter-rename: ${e.message}`);
    }
}

/** Chip di composer saja. Bukan gambar lain di halaman. */
async function lihatChipLampiran(page) {
    return page.evaluate(() => {
        const root = document.querySelector('[data-composer-attachments]')
            || document.querySelector('form[data-chatgpt-composer]');
        if (!root) return { uploading: false, blob: 0, data: 0, chip: 0 };
        const bars = Array.from(root.querySelectorAll('[role="progressbar"]'));
        const uploading = bars.length > 0;
        let blob = 0;
        let data = 0;
        root.querySelectorAll('img').forEach((img) => {
            const src = img.getAttribute('src') || '';
            if (src.startsWith('blob:')) blob += 1;
            else if (src.startsWith('data:image')) data += 1;
        });
        const chip = root.querySelectorAll('[role="button"][aria-label], .composer-attachment-surface[role="button"]').length;
        return { uploading, blob, data, chip };
    }).catch(() => ({ uploading: false, blob: 0, data: 0, chip: 0 }));
}

async function bacaLingkaranLampiran(page) {
    return page.evaluate(() => {
        const root = document.querySelector('[data-composer-attachments]');
        if (!root) return { bar: false, now: null };
        const bars = Array.from(root.querySelectorAll('[role="progressbar"]'));
        if (!bars.length) return { bar: false, now: null };
        const nums = bars
            .map((b) => Number(b.getAttribute('aria-valuenow')))
            .filter((n) => Number.isFinite(n));
        return { bar: true, now: nums.length ? Math.max(...nums) : null };
    }).catch(() => ({ bar: false, now: null }));
}

/** Kalau lingkaran sudah 100 atau tidak ada, langsung kembali. Tidak mengubah klik yang sudah berhasil. */
async function tungguLingkaranPenuh(page, timeoutMs = 12000) {
    const t0 = Date.now();
    let terakhir = await bacaLingkaranLampiran(page);
    if (!terakhir.bar || terakhir.now === 100) return terakhir;
    console.log(`[CHATGPT] Lingkaran lampiran belum 100 (now=${terakhir.now}). Menunggu sebelum klik.`);
    while (Date.now() - t0 < timeoutMs) {
        await page.waitForTimeout(250);
        terakhir = await bacaLingkaranLampiran(page);
        if (!terakhir.bar || terakhir.now === 100) break;
    }
    console.log(`[CHATGPT] Lingkaran sebelum klik: bar=${terakhir.bar} now=${terakhir.now} tunggu=${Date.now() - t0}ms`);
    return terakhir;
}

async function promptMasihDiKolom(page, promptTeks) {
    const cup = (promptTeks || '').trim().slice(0, 48);
    if (!cup) return false;
    return page.evaluate((cuplikan) => {
        const nodes = Array.from(document.querySelectorAll('#prompt-textarea, textarea, [contenteditable="true"]'));
        return nodes.some((el) => ((el.innerText || el.value || '').trim()).includes(cuplikan));
    }, cup).catch(() => false);
}

/** Hanya dipakai saat chip sudah macet. Tidak dipanggil pada klik pertama yang berhasil. */
async function hapusChipLampiran(page) {
    for (let i = 0; i < 4; i++) {
        const ada = await page.evaluate(() => {
            const root = document.querySelector('[data-composer-attachments]');
            return !!(root && root.querySelector('button'));
        }).catch(() => false);
        if (!ada) break;
        const how = await klikDiTitik(page, () => {
            const terlihat = (el) => {
                if (!el || !el.isConnected) return false;
                const r = el.getBoundingClientRect();
                if (r.width < 4 || r.height < 4) return false;
                const cs = window.getComputedStyle(el);
                return cs.display !== 'none' && cs.visibility !== 'hidden';
            };
            const root = document.querySelector('[data-composer-attachments]');
            const btn = root && Array.from(root.querySelectorAll('button')).filter(terlihat)[0];
            if (!btn) return null;
            const r = btn.getBoundingClientRect();
            return { x: r.x + r.width / 2, y: r.y + r.height / 2, label: 'remove-chip' };
        });
        if (!how) {
            await page.evaluate(() => {
                const root = document.querySelector('[data-composer-attachments]');
                const btn = root && root.querySelector('button');
                if (btn) btn.click();
            }).catch(() => {});
        }
        await page.waitForTimeout(300);
    }
    await page.evaluate(() => {
        document.querySelectorAll('input[type="file"]').forEach((input) => {
            try { input.value = ''; } catch (e) {}
        });
    }).catch(() => {});
}

async function tempelUlangDanTungguOverlay(page, files) {
    const sisa = await lihatChipLampiran(page);
    if (sisa.blob > 0 || sisa.data > 0 || sisa.uploading) {
        console.log(`[CHATGPT] Chip lama masih ada (blob=${sisa.blob} data=${sisa.data}). Tidak menempel ulang, supaya tidak jadi (1).`);
        return false;
    }
    let terpasang = false;
    await page.waitForSelector('input[type="file"]', { state: 'attached', timeout: 5000 }).catch(() => {});
    const inputs = await page.locator('input[type="file"]').all();
    for (const input of inputs) {
        try {
            await input.setInputFiles(files);
            terpasang = true;
            break;
        } catch (e) {}
    }
    if (!terpasang) return false;
    const t0 = Date.now();
    while (Date.now() - t0 < 20000) {
        const k = await lihatChipLampiran(page);
        if (k.uploading && k.blob > 0) return true;
        await page.waitForTimeout(300);
    }
    return false;
}

async function catatLampiranDiHalaman(page, jejak, validFiles) {
    let namaHalaman = [];
    try {
        namaHalaman = await page.evaluate(() => {
            const out = [];
            document.querySelectorAll('input[type="file"]').forEach((inp) => {
                if (!inp.files) return;
                for (let i = 0; i < inp.files.length; i++) out.push(inp.files[i].name);
            });
            return out;
        });
    } catch (e) {}
    const j = jejak || {};
    console.log(
        `[JEJAK] HALAMAN sesi=${j.sesi ?? '-'} jenis=${j.jenis || '-'} giliran=${j.giliran || '-'} ` +
        `lampiran_diterima=${j.lampiran_diterima || '-'} lampiran_kirim=${j.lampiran_kirim || '-'} ` +
        `lampiran_disk=${(validFiles || []).map((f) => path.basename(f)).join(',') || '-'} ` +
        `lampiran_di_halaman=${namaHalaman.join(',') || '-'}`
    );
}

function namaHasilJejak(jejak, i) {
    const j = jejak || {};
    const bersih = (s) => String(s || '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 80);
    if (j.sesi == null && !j.jenis) return `chatgpt_IMG_${Date.now()}_${i + 1}.webp`;
    const sesi = j.sesi != null ? `s${j.sesi}` : 's0';
    const jenis = bersih(j.jenis) || 'tugas';
    const giliran = bersih(j.giliran) || 'na';
    const wajah = bersih(j.lampiran_diterima) || 'wajah';
    return `${sesi}_${jenis}_${giliran}_${wajah}_IMG_${Date.now()}_${i + 1}.webp`;
}

// =====================================================================


// =====================================================================
// ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸Ãƒâ€¦Ã‚Â¡ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ EKSEKUTOR UTAMA CHATGPT (HIBRIDA MURNI)
// =====================================================================
/**
 * @param {object} [options]
 * @param {import('playwright').Page} [options.page] - page pool yang sudah READY (skip goto/sesi/composer boot)
 * @param {boolean} [options.holdPage] - jangan tutup page di finally (default true jika options.page)
 */
function normalTerimaFile(nilai) {
    if (nilai == null || nilai === '') return 'semua';
    if (nilai === true || nilai === 'semua' || nilai === 'all' || nilai === '*') return 'semua';
    if (nilai === false || nilai === 'tidak' || nilai === 'none' || nilai === 'teks' || nilai === 'text') return 'tidak';
    if (nilai === 'gambar' || nilai === 'image' || nilai === 'images') return 'gambar';
    const daftar = Array.isArray(nilai) ? nilai : String(nilai).split(/[,\s]+/);
    return daftar.map((s) => String(s || '').trim().replace(/^\./, '').toLowerCase()).filter(Boolean);
}

function ekstensiGambar(ext) {
    return ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'heic', 'svg'].includes(ext);
}

function bolehBerkas(nama, mode) {
    if (mode === 'tidak') return false;
    if (mode === 'semua') return true;
    const ext = path.extname(String(nama || '')).replace(/^\./, '').toLowerCase();
    if (mode === 'gambar') return ekstensiGambar(ext);
    const set = new Set(mode);
    if ((set.has('gambar') || set.has('image')) && ekstensiGambar(ext)) return true;
    return set.has(ext);
}

function namaHasilBerkas(asli, i) {
    const ext = path.extname(String(asli || '')) || '.bin';
    const stem = path.basename(String(asli || 'hasil'), ext)
        .replace(/[^A-Za-z0-9._-]+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 80) || 'hasil';
    return `${stem}_${Date.now()}_${i + 1}${ext.toLowerCase()}`;
}

async function unduhKartuBerkas(page, folderHasil, mode) {
    if (mode === 'tidak' || mode === 'gambar') return [];
    const rows = page.locator('[class*="group/resource-row"]');
    const n = await rows.count().catch(() => 0);
    const tersimpan = [];
    for (let i = 0; i < n; i++) {
        const row = rows.nth(i);
        let nama = '';
        try {
            nama = (await row.locator('span.truncate').first().innerText({ timeout: 2000 })).trim();
        } catch (e) {}
        if (!nama || !bolehBerkas(nama, mode)) {
            if (nama) console.log(`[CHATGPT] lewati berkas ${nama}`);
            continue;
        }
        const tombol = row.locator('button:not([class*="absolute"])').last();
        try {
            await row.hover({ timeout: 3000 }).catch(() => {});
            const unduhan = page.waitForEvent('download', { timeout: 30000 });
            try {
                await tombol.click({ timeout: 8000 });
            } catch (e) {
                await tombol.click({ timeout: 8000, force: true });
            }
            const file = await unduhan;
            const saran = file.suggestedFilename() || nama;
            const fileName = namaHasilBerkas(saran, i);
            const dest = path.join(folderHasil, fileName);
            await file.saveAs(dest);
            if (fs.existsSync(dest) && fs.statSync(dest).size > 0) {
                tersimpan.push(fileName);
                console.log(`[CHATGPT] berkas tersimpan ${fileName} byte=${fs.statSync(dest).size}`);
            }
        } catch (e) {
            console.log(`[CHATGPT] gagal unduh berkas ${nama}: ${e.message}`);
        }
    }
    return tersimpan;
}

function daftarBerkas(folderHasil, nama) {
    return (nama || []).map((name) => {
        const penuh = path.join(folderHasil, name);
        return {
            name,
            bytes: fs.existsSync(penuh) ? fs.statSync(penuh).size : 0,
            ext: path.extname(name).replace(/^\./, '').toLowerCase(),
        };
    });
}

async function eksekusiChatGPT(tipeTugas, promptTeks, isThinkingMode, fileInputData, folderHasil, context, options = {}) {
    return _als.run({ cookieId: '', poolSlot: '' }, () => _eksekusiChatGPTImpl(
        tipeTugas, promptTeks, isThinkingMode, fileInputData, folderHasil, context, options
    ));
}

async function _eksekusiChatGPTImpl(tipeTugas, promptTeks, isThinkingMode, fileInputData, folderHasil, context, options = {}) {
    let fileTersimpanArray = [];
    let arrayFile = Array.isArray(fileInputData) ? fileInputData : (fileInputData ? [fileInputData] : []);
    const validFiles = arrayFile.filter(f => fs.existsSync(f));
    const terimaFile = normalTerimaFile(options && options.terimaFile);

    // Prefix log: cookie_chatgpt_N dan/atau pool#M
    setChatgptLogCtx({
        cookieId: (options && (options.cookieId || options.cookieKey || options.worker)) || '',
        poolSlot: (options && (options.poolSlot != null ? options.poolSlot : options.slotId)) ?? '',
    });
    if (String(tipeTugas || '').toUpperCase() === 'GAMBAR') {
        const raw = String(promptTeks || '').trim();
        promptTeks = /^\[create image\]/i.test(raw) ? raw : `[Create Image] ${raw}`.trim();
        console.log(`[CHATGPT] Mode gambar tanpa klik plus. Prompt diawali [Create Image]`);
    }

    const jejak = (options && options.jejak && typeof options.jejak === 'object') ? options.jejak : {};
    console.log(
        `[JEJAK] MULAI sesi=${jejak.sesi ?? '-'} jenis=${jejak.jenis || '-'} giliran=${jejak.giliran || '-'} ` +
        `lampiran_diterima=${jejak.lampiran_diterima || '-'} lampiran_kirim=${jejak.lampiran_kirim || '-'} ` +
        `lampiran_disk=${validFiles.map((f) => path.basename(f)).join(',') || '-'} ` +
        `cookie=${(options && options.cookieId) || '-'}`
    );

    if (chatgptTag()) {
        console.log(`[CHATGPT] ${chatgptTag()}task=${tipeTugas} thinking=${!!isThinkingMode} files=${validFiles.length}`);
    }

    const existingPage = options && options.page ? options.page : null;
    const holdPage = existingPage ? (options.holdPage !== false) : false;
    let page = existingPage;

    if (!page) {
        page = await context.newPage();
        // setViewportSize HANG di Camoufox headless+Xvfb Codespace (proven smoke test).
        // Window size sudah dari launch Camoufox (width/height). Jangan panggil ini.
        // await page.setViewportSize({ width: 1920, height: 1080 });

        // ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸Ãƒâ€¦Ã¢â‚¬â„¢Ãƒâ€¦Ã‚Â¸ SISTEM PEMBUNUH POP-UP OTONOM (selalu nyala, termasuk memory NUX)
        await page.addInitScript(() => {
            const dismissPopups = () => {
                const btns = document.querySelectorAll('button');
                for (const btn of btns) {
                    const txt = (btn.textContent || '').trim().toLowerCase();
                    if (
                        txt === 'got it' ||
                        txt === 'ÃƒÆ’Ã‚Â§Ãƒâ€¦Ã‚Â¸Ãƒâ€šÃ‚Â¥ÃƒÆ’Ã‚Â©Ãƒâ€šÃ‚ÂÃƒÂ¢Ã¢â€šÂ¬Ã…â€œÃƒÆ’Ã‚Â¤Ãƒâ€šÃ‚ÂºÃƒÂ¢Ã¢â€šÂ¬ ' ||
                        txt === 'okay' ||
                        txt === 'ok' ||
                        txt === 'stay logged out' ||
                        txt === 'continue'
                    ) {
                        try { btn.click(); } catch (e) {}
                    }
                    if (
                        btn.querySelector('svg') &&
                        (btn.getAttribute('aria-label') === 'Close' || btn.getAttribute('aria-label') === 'Tutup')
                    ) {
                        try { btn.click(); } catch (e) {}
                    }
                }

                document.querySelectorAll('[role="dialog"]').forEach((d) => {
                    const t = d.innerText || '';
                    if (
                        t.includes('More relevant') ||
                        t.includes('personalized replies') ||
                        t.includes('ÃƒÆ’Ã‚Â¤Ãƒâ€šÃ‚Â¸Ãƒâ€šÃ‚ÂªÃƒÆ’Ã‚Â¦ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬Ãƒâ€šÃ‚Â§ÃƒÆ’Ã‚Â¥Ãƒâ€¦Ã¢â‚¬â„¢ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“') ||
                        t.includes('already uploaded')
                    ) {
                        const gotIt = Array.from(d.querySelectorAll('button')).find((b) =>
                            /^\s*got it\s*$/i.test((b.textContent || '').trim())
                        );
                        if (gotIt) {
                            try { gotIt.click(); } catch (e) {}
                        } else {
                            try { d.remove(); } catch (e) {}
                        }
                    }
                });
            };

            const observer = new MutationObserver(() => dismissPopups());
            observer.observe(document.documentElement, { childList: true, subtree: true });
            setInterval(dismissPopups, 800);
            dismissPopups();
        });
    }

    try {
        if (!existingPage) {
            // ---------------------------------------------------------
            // 1) Navigasi (cold start only)
            // ---------------------------------------------------------
            console.log(`\n[CHATGPT] ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸Ãƒâ€¦Ã¢â‚¬â„¢Ãƒâ€šÃ‚Â Membuka ChatGPT...`);
            await page.goto('https://chatgpt.com/', { waitUntil: 'domcontentloaded', timeout: 90000 }).catch(()=>{});
            await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
            await stepShot(page, folderHasil, '01_after_goto');

            await klikAreaKosong(page);

            // ---------------------------------------------------------
            // 2) Validasi cookie: Login/Sign up = invalid
            // ---------------------------------------------------------
            await tungguSesiValid(page, 45000);
            await stepShot(page, folderHasil, '02_after_session');
            await klikAreaKosong(page);

            // ---------------------------------------------------------
            // 3) Composer siap ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬ ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ baru ketik prompt
            // ---------------------------------------------------------
            await tungguComposerSiap(page, 60000);
            await stepShot(page, folderHasil, '03_composer_ready');
            await klikAreaKosong(page);
            await page.waitForTimeout(400);
        } else {
            console.log(`\n[CHATGPT] Lanjut di page pool (step 1-3 sudah selesai, tanpa goto)...`);
            if (!options.siapVoice) await tungguComposerSiap(page, 15000).catch(() => {});
        }

        let copyAwal = 0;
        let terkirim = false;
        let htmlSebelumKirim = null;
        let jejakKirim = null;
        let langkahBerhasil = '';
        for (let upayaKirim = 1; upayaKirim <= 2 && !terkirim; upayaKirim++) {
        if (upayaKirim > 1) {
            console.log('[CHATGPT] Prompt masih di kolom. Refresh halaman lalu ulang proses...');
            await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
            await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
            await klikAreaKosong(page);
            await tungguComposerSiap(page, 30000);
            await tutupDialogPengganggu(page);
            await simpanHtmlJejak(jejakKirim, page, `upaya${upayaKirim}_setelah_reload`);
        }

        // Upaya pertama: composer kosong, tunggu Start Voice.
        // Upaya ulang: draft masih di kolom, tombolnya Kirim/Send â€” jangan tunggu suara 45 detik.
        if (upayaKirim === 1 && !(existingPage && options.siapVoice)) {
            await tungguStartVoice(page, 45000);
            await stepShot(page, folderHasil, '03b_start_voice_ready');
        } else if (upayaKirim === 1 && options.siapVoice) {
            console.log('[CHATGPT] Start Voice sudah dicek pool â€” lanjut upload / prompt / kirim');
        } else {
            console.log('[CHATGPT] Upaya ulang: lewati tunggu Start Voice (draft membuat tombol tetap Kirim/Send)');
            await tutupDialogPengganggu(page);
        }

        if (isThinkingMode) {
            console.log(`[CHATGPT] ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸Ãƒâ€šÃ‚Â§  Mengaktifkan Thinking Mode...`);
            await page.keyboard.press('Control+Shift+M');
            await page.waitForTimeout(800);
        }

        // =================================================================
        // ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸Ãƒâ€¦Ã¢â‚¬â„¢Ãƒâ€¦Ã‚Â¸ LOGIKA PELAMPIRAN DUAL-CORE (BERDASARKAN CHATGPT_1 DAN CHATGPT_2)
        // =================================================================
        if (validFiles.length > 0) {
            console.log(`[CHATGPT] ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œÃƒâ€¦Ã‚Â½ Memproses ${validFiles.length} File...`);
            
            // Pemisahan Jenis File
            const imageExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.heic'];
            const imageFiles = validFiles.filter(f => imageExtensions.includes(path.extname(f).toLowerCase()));
            const docFiles = validFiles.filter(f => !imageExtensions.includes(path.extname(f).toLowerCase()));

            // -----------------------------------------------------------------
            // JURUS 1: UPLOAD DOKUMEN (Menggunakan logika murni chatgpt_2.js)
            // -----------------------------------------------------------------
            if (docFiles.length > 0) {
                console.log(`[CHATGPT] ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œÃƒÂ¢Ã¢â€šÂ¬Ã…Â¾ Mengunggah Dokumen (Mode chatgpt_2.js)...`);
                try {
                    try {
                        await page.locator('#composer-plus-btn, [data-testid="composer-plus-btn"]').click({ timeout: 3000 });
                        await page.waitForTimeout(500); 
                    } catch(e) {}

                    await page.evaluate(() => {
                        document.querySelectorAll('input[type="file"]').forEach(input => {
                            input.removeAttribute('accept'); 
                            input.removeAttribute('capture');
                        });
                    });

                    let nativeDocUploaded = false;
                    const fileInputs = await page.locator('input[type="file"]').all();
                    
                    for (let i = 0; i < fileInputs.length; i++) {
                        try { 
                            await fileInputs[i].setInputFiles(docFiles, { force: true }); 
                            nativeDocUploaded = true;
                        } catch (e) {}
                    }

                    if (!nativeDocUploaded) {
                        console.log(`[CHATGPT] ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã‚Â¡ ÃƒÆ’Ã‚Â¯Ãƒâ€šÃ‚Â¸Ãƒâ€šÃ‚Â Menggunakan Injeksi Clipboard untuk Dokumen...`);
                        await page.evaluate(() => {
                            const oldInput = document.getElementById('hacker-doc-input');
                            if (oldInput) oldInput.remove();
                            const input = document.createElement('input');
                            input.type = 'file'; input.multiple = true; input.id = 'hacker-doc-input'; input.style.display = 'none'; document.body.appendChild(input);
                        });
                        
                        const hackerInput = page.locator('#hacker-doc-input');
                        await hackerInput.setInputFiles(docFiles, { force: true });
                        
                        await page.evaluate(() => {
                            const input = document.getElementById('hacker-doc-input');
                            if (input && input.files.length > 0) {
                                const target = document.querySelector('#prompt-textarea');
                                if (target) {
                                    target.focus();
                                    const dt = new DataTransfer(); 
                                    for(let i = 0; i < input.files.length; i++) dt.items.add(input.files[i]);
                                    target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
                                }
                            }
                        });
                    }
                } catch (e) { console.log(`[CHATGPT] ÃƒÆ’Ã‚Â¢Ãƒâ€šÃ‚ÂÃƒâ€¦Ã¢â‚¬â„¢ Error Dokumen: ${e.message}`); }
            }

            // -----------------------------------------------------------------
            // JURUS 2: UPLOAD GAMBAR (Menggunakan logika murni chatgpt_1.js)
            // -----------------------------------------------------------------
            if (imageFiles.length > 0) {
                console.log(`[CHATGPT] ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã¢â‚¬Å“Ãƒâ€šÃ‚Â¼ÃƒÆ’Ã‚Â¯Ãƒâ€šÃ‚Â¸Ãƒâ€šÃ‚Â Mengunggah Gambar (Mode chatgpt_1.js)...`);
                try {
                    let nativeImgUploaded = false;
                    await page.waitForSelector('input[type="file"]', { state: 'attached', timeout: 5000 }).catch(()=>{});
                    const fileInputs = await page.locator('input[type="file"]').all();
                    
                    for (const input of fileInputs) {
                        try { 
                            await input.setInputFiles(imageFiles); 
                            nativeImgUploaded = true; 
                            break; // PENTING: Sesuai chatgpt_1.js
                        } catch (e) {}
                    }

                    if (!nativeImgUploaded) {
                        console.log(`[CHATGPT] ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã‚Â¡ ÃƒÆ’Ã‚Â¯Ãƒâ€šÃ‚Â¸Ãƒâ€šÃ‚Â Menggunakan Injeksi Clipboard untuk Gambar...`);
                        await page.evaluate(() => {
                            const oldInput = document.getElementById('hacker-image-input');
                            if (oldInput) oldInput.remove();
                            const input = document.createElement('input');
                            input.type = 'file'; input.multiple = true; input.id = 'hacker-image-input'; input.style.display = 'none'; document.body.appendChild(input);
                        });
                        
                        const hackerInput = page.locator('#hacker-image-input');
                        await hackerInput.setInputFiles(imageFiles);
                        
                        await page.evaluate(() => {
                            const input = document.getElementById('hacker-image-input');
                            if (input && input.files.length > 0) {
                                const target = document.querySelector('#prompt-textarea');
                                if (target) {
                                    target.focus();
                                    const dt = new DataTransfer(); 
                                    for(let i = 0; i < input.files.length; i++) dt.items.add(input.files[i]);
                                    target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
                                }
                            }
                        });
                    }
                } catch (e) { console.log(`[CHATGPT] ÃƒÆ’Ã‚Â¢Ãƒâ€šÃ‚ÂÃƒâ€¦Ã¢â‚¬â„¢ Error Gambar: ${e.message}`); }
            }

            await catatLampiranDiHalaman(page, jejak, validFiles);

            // Pantau lampiran (dari Script 2)
            console.log(`[CHATGPT] ÃƒÆ’Ã‚Â¢Ãƒâ€šÃ‚ÂÃƒâ€šÃ‚Â³ Menunggu visualisasi file di layar...`);
            try {
                await page.waitForFunction((expected) => {
                    const body = (document.body.innerText || '').toLowerCase();
                    if (body.includes('uploading')) return false;

                    const removeBtns = document.querySelectorAll(
                        'button[aria-label*="Remove" i], button[aria-label*="Hapus" i], button[aria-label*="remove file" i]'
                    );
                    if (removeBtns.length >= expected) return true;

                    const thumbs = document.querySelectorAll(
                        'img[src*="blob:"], img[alt*="attachment" i], div[data-testid*="file-thumbnail" i], div[class*="file-thumbnail"]'
                    );
                    if (thumbs.length >= expected) return true;

                    const composer =
                        document.querySelector('#prompt-textarea')?.closest('form') ||
                        document.querySelector('[data-testid="send-button"]')?.closest('form');
                    if (composer) {
                        const chips = composer.querySelectorAll('[data-testid*="file"], [class*="attachment"], [class*="thumbnail"]');
                        if (chips.length >= expected) return true;
                    }
                    return false;
                }, validFiles.length, { timeout: 45000 });
                console.log('[CHATGPT] ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ Lampiran terdeteksi');
                await stepShot(page, folderHasil, '04_attachment_ok');
            } catch (e) {
                console.log('[CHATGPT] ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã‚Â¡ ÃƒÆ’Ã‚Â¯Ãƒâ€šÃ‚Â¸Ãƒâ€šÃ‚Â Timeout pantau lampiran:', e.message);
                await stepShot(page, folderHasil, '04_attachment_timeout');
            }

        }


        // JANGAN klikAreaKosong di antara suntik dan send ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â itu menghilangkan fokus composer
        console.log(`[CHATGPT] ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã‚Â¡Ãƒâ€šÃ‚Â¡ Menyuntikkan Prompt...`);
        await suntikPromptKeComposer(page, promptTeks);
        await page.waitForTimeout(400);

        const sinyalSebelumKirim = await bacaStatusTombolComposer(page);
        copyAwal = sinyalSebelumKirim.copyCount || 0;
        console.log(`[CHATGPT] Mengirim tugas... btn=${sinyalSebelumKirim.status} aria="${sinyalSebelumKirim.aria}" copyAwal=${copyAwal}`);
        if (htmlSebelumKirim == null) {
            htmlSebelumKirim = await page.content().catch(() => '');
            console.log('[CHATGPT] HTML sebelum kirim diambil');
            jejakKirim = buatJejakKirim(folderHasil);
            await simpanHtmlJejak(jejakKirim, page, '00_sebelum_kirim');
        }
        let how = '';
        const extGambar = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.heic'];
        const berkasGambar = validFiles.filter((f) => extGambar.includes(path.extname(f).toLowerCase()));
        if (berkasGambar.length) {
            await tutupDialogPengganggu(page);
            how = await klikSendMouse(page);
            console.log(`[CHATGPT] Send method: ${how || 'tidak ada tombol'} (klik 1, mouse saja)`);
            terkirim = await kirimTerkonfirmasi(page, promptTeks);
            let nama = await simpanHtmlJejak(jejakKirim, page, `upaya${upayaKirim}_setelah_klik1_${how || 'tanpa'}${terkirim ? '_BERHASIL' : ''}`);
            if (terkirim) {
                langkahBerhasil = nama;
            } else {
                const chip = await lihatChipLampiran(page);
                console.log(`[CHATGPT] Klik pertama tidak mengunci. chip uploading=${chip.uploading} blob=${chip.blob} data=${chip.data}`);
                if (chip.data > 0 && !chip.uploading && !String(how).includes('langsung')) {
                    console.log('[CHATGPT] Foto sudah menjadi data dan tombol tetap Kirim. Satu klik langsung pada tombol, tanpa tempel ulang.');
                    const ok = await page.evaluate(() => {
                        const btn = Array.from(document.querySelectorAll('button')).find((b) => {
                            const type = (b.getAttribute('type') || '').toLowerCase();
                            return type === 'submit' && b.closest('form[data-chatgpt-composer]');
                        });
                        if (!btn) return false;
                        btn.click();
                        return true;
                    }).catch(() => false);
                    if (ok) {
                        terkirim = await kirimTerkonfirmasi(page, promptTeks);
                        nama = await simpanHtmlJejak(jejakKirim, page, `upaya${upayaKirim}_setelah_klik_langsung${terkirim ? '_BERHASIL' : ''}`);
                        if (terkirim) langkahBerhasil = nama;
                    }
                }
                if (chip.uploading && chip.blob > 0 && chip.data === 0 && !terkirim) {
                    console.log('[CHATGPT] Overlay Uploading masih ada. Satu klik mouse lagi, tanpa Enter.');
                    how = await klikSendMouse(page);
                    terkirim = await kirimTerkonfirmasi(page, promptTeks);
                    nama = await simpanHtmlJejak(jejakKirim, page, `upaya${upayaKirim}_setelah_klik2_${how || 'tanpa'}${terkirim ? '_BERHASIL' : ''}`);
                    if (terkirim) langkahBerhasil = nama;
                }
                for (let pulih = 1; pulih <= 2 && !terkirim; pulih++) {
                    const sekarang = await lihatChipLampiran(page);
                    console.log(`[CHATGPT] Pulih ${pulih}/2. Hapus chip macet lalu tempel ulang. data=${sekarang.data} blob=${sekarang.blob} uploading=${sekarang.uploading}`);
                    await hapusChipLampiran(page);
                    await simpanHtmlJejak(jejakKirim, page, `pulih${pulih}_setelah_hapus_chip`);
                    if (!(await promptMasihDiKolom(page, promptTeks))) {
                        console.log('[CHATGPT] Prompt hilang saat chip dihapus. Disuntik lagi.');
                        await suntikPromptKeComposer(page, promptTeks);
                    }
                    const overlay = await tempelUlangDanTungguOverlay(page, berkasGambar);
                    await simpanHtmlJejak(jejakKirim, page, `pulih${pulih}_${overlay ? 'overlay_ada' : 'overlay_tidak_ada'}`);
                    if (!overlay) {
                        console.log('[CHATGPT] Overlay Uploading tidak muncul. Tidak mengklik Send.');
                        continue;
                    }
                    how = await klikSendMouse(page);
                    console.log(`[CHATGPT] Send method: ${how || 'tidak ada tombol'} (pulih ${pulih}, mouse saja)`);
                    terkirim = await kirimTerkonfirmasi(page, promptTeks);
                    nama = await simpanHtmlJejak(jejakKirim, page, `pulih${pulih}_setelah_klik_${how || 'tanpa'}${terkirim ? '_BERHASIL' : ''}`);
                    if (terkirim) {
                        langkahBerhasil = nama;
                        break;
                    }
                }
            }
        } else {
            for (let klik = 1; klik <= 3 && !terkirim; klik++) {
                await tutupDialogPengganggu(page);
                how = await klikSendAtauEnter(page);
                console.log(`[CHATGPT] Send method: ${how} (klik ${klik}/3)`);
                terkirim = await kirimTerkonfirmasi(page, promptTeks);
                const namaKlik = await simpanHtmlJejak(jejakKirim, page, `upaya${upayaKirim}_setelah_klik${klik}_${how || 'tanpa'}${terkirim ? '_BERHASIL' : ''}`);
                if (terkirim) {
                    langkahBerhasil = namaKlik;
                    break;
                }
                if (how !== 'enter') {
                    console.log(`[CHATGPT] Send method: enter (klik ${klik}/3)`);
                    await tekanEnterComposer(page);
                    terkirim = await kirimTerkonfirmasi(page, promptTeks);
                    const namaEnter = await simpanHtmlJejak(jejakKirim, page, `upaya${upayaKirim}_setelah_enter${klik}${terkirim ? '_BERHASIL' : ''}`);
                    if (terkirim) {
                        langkahBerhasil = namaEnter;
                        break;
                    }
                }
                if (!terkirim) console.log('[CHATGPT] Kirim belum terkonfirmasi, klik lagi...');
            }
        }
        if (!terkirim) {
            console.log('[CHATGPT] Kirim belum terjadi (masih tombol Kirim / prompt masih di kolom). Tidak masuk radar.');
            try {
                if (folderHasil) {
                    const fp = path.join(folderHasil, `fail_send_${Date.now()}.png`);
                    await page.screenshot({ path: fp, fullPage: true }).catch(() => {});
                    console.log(`[CHATGPT] SS gagal kirim -> ${path.basename(fp)}`);
                }
            } catch (_) {}
            if (berkasGambar.length) break;
            continue;
        }
        console.log(`[CHATGPT] Kirim terkonfirmasi di ${langkahBerhasil}`);
        await stepShot(page, folderHasil, '08_after_send');
        }
        if (!terkirim) {
            tutupJejakKirim(jejakKirim, 'gagal', 'tidak_terkirim');
            await simpanLaporanGagalKirim(folderHasil, htmlSebelumKirim, page);
            throw new Error('SEND_GAGAL: tombol Kirim tidak mengirim tugas');
        }
        tutupJejakKirim(jejakKirim, 'berhasil', langkahBerhasil);

        // Radar: selesai saat tombol suara kembali (Mulai Suara / Start Voice).
        // Jangan tunggu tombol Salin ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â di page pool aria/testid salin sering tidak cocok
        // padahal jawaban sudah terlihat. Selama Hentikan jawaban / stop ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â€šÂ¬ ÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢ masih proses.
        const baseline = await page.evaluate(() => {
            const genImages = Array.from(document.querySelectorAll(
                '[data-testid="generated-image-gallery"] img, [class*="generated-image-preview"] img, img[src*="backend-api/estuary"]'
            )).filter((img) => {
                if (img.closest('.group\\/message-image')) return false;
                const src = img.currentSrc || img.src || '';
                if (!src || /auth0|oaistatic|use-case-icons|avatar/i.test(src)) return false;
                const r = img.getBoundingClientRect();
                return r.width > 40 && r.height > 40;
            });

            // Scope ketat: jangan naik ke parent sampai sidebar/seluruh page
            const scopeOf = (el) => {
                if (!el) return null;
                return (
                    el.closest('[data-turn-key]') ||
                    el.closest('[data-testid^="conversation-turn"]') ||
                    el.closest('article') ||
                    el.closest('.group.flex.min-w-0.flex-col') ||
                    el.closest('.group') ||
                    el.parentElement
                );
            };
            const cleanText = (root) => {
                if (!root) return '';
                return (root.innerText || '')
                    .replace(/^ChatGPT said:\s*/i, '')
                    .replace(/^You said:\s*/i, '')
                    .trim();
            };

            let assistantRoles = 0;
            let baselineText = '';
            document.querySelectorAll('[data-conversation-role="assistant"]').forEach((h) => {
                const root = scopeOf(h);
                const t = cleanText(root);
                // Header kosong / cuma "ChatGPT said:" tidak dihitung
                if (t.length > 15) {
                    assistantRoles++;
                    baselineText = t;
                }
            });
            let legacyAssist = 0;
            document.querySelectorAll('[data-message-author-role="assistant"]').forEach((el) => {
                const t = cleanText(el);
                if (t.length > 15) {
                    legacyAssist++;
                    baselineText = t;
                }
            });
            const turnKeys = document.querySelectorAll('[data-turn-key]').length;
            return {
                jumlahBubbleAwal: Math.max(assistantRoles, legacyAssist),
                jumlahGambarAwal: genImages.length,
                assistantRoles,
                legacyAssist,
                baselineTextLen: baselineText.length,
                baselineText: baselineText.slice(0, 240),
                turnKeys
            };
        });
        const jumlahBubbleAwal = baseline.jumlahBubbleAwal;
        const jumlahGambarAwal = baseline.jumlahGambarAwal;
        const baselineTextLen = baseline.baselineTextLen || 0;
        const baselineTextSnap = baseline.baselineText || '';
        console.log(`[CHATGPT] ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œÃƒâ€¦  Baseline radar roles=${baseline.assistantRoles} legacy=${baseline.legacyAssist} textLen=${baselineTextLen} turns=${baseline.turnKeys || 0} gambar=${jumlahGambarAwal}`);

        console.log('\n[CHATGPT] ÃƒÆ’Ã‚Â¢Ãƒâ€šÃ‚ÂÃƒâ€šÃ‚Â³ Mulai radar (selesai = Mulai Suara / Start Voice, lalu ambil teks terlihat)...');
        let hasilEktraksi = null;
        let waktuMulai = Date.now();
        let lastTextLen = 0;
        let stableTicks = 0;

        while (Date.now() - waktuMulai < 300000) {
            const btnSt = await bacaStatusTombolComposer(page);
            if (btnSt.status === 'processing' || btnSt.status === 'uploading') {
                if ((Date.now() - waktuMulai) % 6000 < 1400) {
                    console.log(`[CHATGPT] radar loading via=${btnSt.status} aria="${btnSt.aria}" testid="${btnSt.testid}"`);
                }
                await page.waitForTimeout(1000);
                continue;
            }

            // Selesai hanya jika ikon suara benar-benar kembali.
            // Cadangan struktur bisa mengira tombol Stop (Berhenti / 停止) sebagai suara
            // karena kolom sudah kosong, lalu gambar diambil sebelum jadi.
            const selesaiSinyal = btnSt.status === 'idle' && btnSt.voice && btnSt.via === 'icon';
            if (!selesaiSinyal) {
                if ((Date.now() - waktuMulai) % 8000 < 1400) {
                    console.log(`[CHATGPT] radar wait btn=${btnSt.status} aria="${btnSt.aria}" copy=${btnSt.copyCount || 0}/${copyAwal} voice=${btnSt.voice}`);
                }
                await page.waitForTimeout(1000);
                continue;
            }

            const state = await page.evaluate((args) => {
                const { bAwal, gAwal, mode, tAwal, tSnap, btnStatus, prompt } = args;
                const bodyText = (document.body.innerText || '').toLowerCase();
                if (bodyText.includes("you've reached our limit") || bodyText.includes('batas penggunaan')) {
                    return { status: 'error', msg: 'LIMIT_AKUN_TERCAPAI' };
                }

                // Hanya ekstrak saat tombol idle/send_ready/unknown (bukan Stop/uploading)
                // isGenerating sudah difilter di luar lewat btnStatus
                if (btnStatus === 'processing' || btnStatus === 'uploading') {
                    return { status: 'loading', via: 'composer:' + btnStatus };
                }

                // A/B image skip
                const isDoubleText = Array.from(document.querySelectorAll('p')).some(p => (p.innerText || '').includes('Which image do you like more?'));
                const skipSpans = Array.from(document.querySelectorAll('span')).filter(s => (s.innerText || '').trim().toLowerCase() === 'skip');
                if (isDoubleText && skipSpans.length > 0) {
                    const skipBtn = skipSpans[0].closest('button');
                    if (skipBtn) { skipBtn.click(); return { status: 'force_refresh', msg: 'A/B Test dilewati.' }; }
                }

                const getGenImages = () => Array.from(document.querySelectorAll(
                    '[data-testid="generated-image-gallery"] img, [class*="generated-image-preview"] img, [class*="imagegen-image"] img, img[src*="backend-api/estuary"], img[src*="oaiusercontent"]'
                )).filter((img) => {
                    if (img.closest('.group\\/message-image')) return false;
                    const src = img.currentSrc || img.src || '';
                    if (!src || /auth0|oaistatic|use-case-icons|avatar/i.test(src)) return false;
                    const r = img.getBoundingClientRect();
                    return r.width > 40 && r.height > 40;
                });

                const galleryMasihLoading = () => !!(
                    document.querySelector('[data-testid="image-gen-loading-game-board"]') ||
                    document.querySelector('[aria-label*="while your image is generating"]') ||
                    (document.querySelector('[data-testid="generated-image-gallery"]') && getGenImages().length === 0)
                );

                const extractAssistantText = () => {
                    const boxes = Array.from(document.querySelectorAll('[data-markdown-text-style="assistant-message"]'));
                    const texts = boxes.map((n) => (n.innerText || '').trim()).filter((t) => t.length > 0);
                    if (texts.length) return { text: texts[texts.length - 1], count: texts.length, via: 'markdown-assistant' };
                    const legacy = Array.from(document.querySelectorAll('[data-message-author-role="assistant"] .markdown, [data-message-author-role="assistant"]'));
                    if (legacy.length) {
                        const last = legacy[legacy.length - 1];
                        const t = (last.innerText || '').replace(/^ChatGPT said:\s*/i, '').trim();
                        if (t) return { text: t, count: legacy.length, via: 'legacy-role' };
                    }
                    return { text: '', count: 0, via: 'none' };
                };

                const textAfterPrompt = () => {
                    const main = document.querySelector('main') || document.body;
                    const lines = (main.innerText || '').split('\n').map((s) => s.trim()).filter(Boolean);
                    const p = (prompt || '').trim();
                    if (!p) return '';
                    let idx = -1;
                    for (let i = lines.length - 1; i >= 0; i--) {
                        if (lines[i] === p) { idx = i; break; }
                    }
                    if (idx < 0) return '';
                    const stopAt = [
                        'Tanya ChatGPT',
                        'Ask ChatGPT',
                        'Message ChatGPT',
                        'ChatGPT bisa membuat kesalahan',
                        'ChatGPT can make mistakes'
                    ];
                    const out = [];
                    for (let i = idx + 1; i < lines.length; i++) {
                        if (stopAt.some((m) => lines[i].includes(m))) break;
                        out.push(lines[i]);
                    }
                    return out.join('\n').trim();
                };

                                if (mode === 'GAMBAR') {
                    if (galleryMasihLoading()) return { status: 'waiting', phase: 'gambar-loading' };
                    const allGenImages = getGenImages();
                    if (allGenImages.length > gAwal) {
                        let uniqueImageUrls = [...new Set(allGenImages.slice(gAwal).map((img) => img.currentSrc || img.src))];
                        if (uniqueImageUrls.length > 1 || isDoubleText) uniqueImageUrls = [uniqueImageUrls[uniqueImageUrls.length - 1]];
                        return { status: 'done', images: uniqueImageUrls, text: '', via: 'gallery', textLen: 0 };
                    }
                    return { status: 'waiting', phase: 'gambar' };
                }

                // CHAT: hanya markdown asisten. Jangan seret prompt / tombol Edit.
                let extracted = extractAssistantText();
                if (!extracted.text) {
                    const vis = textAfterPrompt();
                    const bersih = vis.split('\n').map((line) => line.trim()).filter((line) => {
                        if (!line) return false;
                        if (line === (prompt || '').trim()) return false;
                        if (/^(edit|chatgpt said:?|you said:?|salin respons|copy|bagikan|share)$/i.test(line)) return false;
                        return true;
                    }).join('\n').trim();
                    if (bersih.length > 0) extracted = { text: bersih, count: 1, via: 'visible-after-prompt' };
                }
                const tBase = typeof tAwal === 'number' ? tAwal : 0;
                const snap = typeof tSnap === 'string' ? tSnap : '';
                const textChanged =
                    extracted.text.length > 15 &&
                    extracted.text.slice(0, 240) !== snap &&
                    (snap === '' || extracted.text.length !== tBase || !extracted.text.startsWith(snap.slice(0, 40)));
                const hasNew =
                    extracted.count > bAwal ||
                    (bAwal === 0 && extracted.text.length > 15) ||
                    (extracted.text.length > tBase + 10) ||
                    textChanged;
                if ((hasNew && extracted.text.length > 0) || (extracted.via === 'visible-after-prompt' && extracted.text.length > 0)) {
                    return {
                        status: 'done',
                        text: extracted.text,
                        images: [...new Set(getGenImages().map(img => img.src))],
                        via: extracted.via,
                        textLen: extracted.text.length,
                        count: extracted.count
                    };
                }

                return {
                    status: 'waiting',
                    textLen: extracted.text.length,
                    count: extracted.count,
                    via: extracted.via
                };
            }, {
                bAwal: jumlahBubbleAwal,
                gAwal: jumlahGambarAwal,
                mode: tipeTugas,
                tAwal: baselineTextLen,
                tSnap: baselineTextSnap,
                btnStatus: btnSt.status,
                prompt: promptTeks
            });

            if (state.status === 'loading') {
                stableTicks = 0;
            } else if (state.status === 'done' || (state.images && state.images.length)) {
                // Sinyal selesai: Mulai Suara / Start Voice, teks jawaban sudah terbaca
                if (state.textLen && state.textLen !== lastTextLen) {
                    lastTextLen = state.textLen;
                    stableTicks = 0;
                } else {
                    stableTicks++;
                }
                if (stableTicks >= 1) {
                    console.log(`[CHATGPT] ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ Radar done via=${state.via || '?'} len=${state.textLen || 0} btn=${btnSt.status} aria="${btnSt.aria}" copy=${btnSt.copyCount}`);
                    hasilEktraksi = state.status === 'done' ? state : { ...state, status: 'done', text: state.text || null };
                    break;
                }
            } else if (state.status === 'error') {
                throw new Error(state.msg);
            } else if (state.status === 'force_refresh') {
                console.log(`\n[CHATGPT] ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã‚Â¡Ãƒâ€šÃ‚Â¡ ${state.msg}`);
                break;
            } else {
                if ((Date.now() - waktuMulai) % 8000 < 1600) {
                    console.log(`[CHATGPT] radar wait btn=${btnSt.status} count=${state.count || 0} len=${state.textLen || 0} via=${state.via || '?'}`);
                }
            }

            await page.waitForTimeout(1200);
        }

        if (!hasilEktraksi && tipeTugas === 'GAMBAR') {
            hasilEktraksi = await page.evaluate(() => {
                const imgs = Array.from(document.querySelectorAll(
                    '[data-testid="generated-image-gallery"] img, [class*="generated-image-preview"] img, img[src*="backend-api/estuary"]'
                )).filter((img) => {
                    const src = img.currentSrc || img.src || '';
                    if (!src || /auth0|oaistatic|avatar/i.test(src)) return false;
                    const r = img.getBoundingClientRect();
                    return r.width > 40 && r.height > 40;
                });
                if (!imgs.length) return null;
                const boxes = Array.from(document.querySelectorAll('[data-markdown-text-style="assistant-message"]'));
                const caption = boxes.length ? (boxes[boxes.length - 1].innerText || '').trim() : null;
                return {
                    status: 'done',
                    text: caption,
                    images: [imgs[imgs.length - 1].currentSrc || imgs[imgs.length - 1].src],
                    via: 'gallery-final'
                };
            });
        }

        if (!hasilEktraksi) throw new Error("TIMEOUT: ChatGPT gagal memuat respon.");

        if (hasilEktraksi.images && hasilEktraksi.images.length > 0 && (terimaFile === 'semua' || terimaFile === 'gambar' || (Array.isArray(terimaFile) && terimaFile.some((ext) => ext === 'gambar' || ext === 'image' || ekstensiGambar(ext))))) {
            console.log(`\n[CHATGPT] ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã¢â‚¬Å“ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â¦ Mengunduh ${hasilEktraksi.images.length} gambar buatan AI...`);
            for (let i = 0; i < hasilEktraksi.images.length; i++) {
                const imgUrl = hasilEktraksi.images[i];
                const fileName = namaHasilJejak(jejak, i);
                const dest = path.join(folderHasil, fileName);
                try {
                    if (/^blob:|^data:/i.test(imgUrl)) {
                        const dataUrl = await page.evaluate(async (u) => {
                            if (String(u).startsWith('data:')) return u;
                            const r = await fetch(u);
                            const blob = await r.blob();
                            return await new Promise((resolve, reject) => {
                                const fr = new FileReader();
                                fr.onload = () => resolve(typeof fr.result === 'string' ? fr.result : '');
                                fr.onerror = () => reject(new Error('FileReader'));
                                fr.readAsDataURL(blob);
                            });
                        }, imgUrl);
                        const m = String(dataUrl || '').match(/^data:[^;]+;base64,(.+)$/);
                        if (!m || !m[1]) throw new Error('blob bukan base64');
                        fs.writeFileSync(dest, Buffer.from(m[1], 'base64'));
                        console.log('[CHATGPT] Gambar via blob FileReader');
                    } else {
                        await sedotNative(imgUrl, dest, context);
                    }
                    if (fs.existsSync(dest) && fs.statSync(dest).size > 0) {
                        fileTersimpanArray.push(fileName);
                        console.log(
                            `[JEJAK] HASIL sesi=${jejak.sesi ?? '-'} jenis=${jejak.jenis || '-'} giliran=${jejak.giliran || '-'} ` +
                            `lampiran_diterima=${jejak.lampiran_diterima || '-'} lampiran_kirim=${jejak.lampiran_kirim || '-'} ` +
                            `lampiran_disk=${validFiles.map((f) => path.basename(f)).join(',') || '-'} hasil=${fileName}`
                        );
                    }
                } catch (e) {
                    console.log(`[CHATGPT] ÃƒÆ’Ã‚Â¢Ãƒâ€¦Ã‚Â¡ ÃƒÆ’Ã‚Â¯Ãƒâ€šÃ‚Â¸Ãƒâ€šÃ‚Â Gagal unduh gambar: ${e.message}`);
                }
            }
        } 

        const kartu = await unduhKartuBerkas(page, folderHasil, terimaFile);
        for (const nama of kartu) {
            if (!fileTersimpanArray.includes(nama)) fileTersimpanArray.push(nama);
        }

        if (tipeTugas === 'GAMBAR') {
            if (!fileTersimpanArray.length) throw new Error('GAMBAR: hasil gambar tidak tersimpan');
            return { text: '', files: fileTersimpanArray, berkas: daftarBerkas(folderHasil, fileTersimpanArray) };
        }
        return { text: hasilEktraksi.text, files: fileTersimpanArray, berkas: daftarBerkas(folderHasil, fileTersimpanArray) };

    } catch (err) {
        console.log(`\n[CHATGPT ÃƒÆ’Ã‚Â¢Ãƒâ€šÃ‚ÂÃƒâ€¦Ã¢â‚¬â„¢ CRITICAL ERROR]:`, err.message);
        try {
            const errFilePath = path.join(folderHasil, `error_trace_${Date.now()}.png`);
            await page.screenshot({ path: errFilePath, fullPage: true }).catch(()=>{});
            console.log(`ÃƒÆ’Ã‚Â°Ãƒâ€¦Ã‚Â¸ÃƒÂ¢Ã¢â€šÂ¬Ã…â€œÃƒâ€šÃ‚Â¸ FOTO BUKTI ERROR DISIMPAN DI: ${errFilePath}`);
        } catch (screenshotErr) {}
        throw err;
    } finally {
        if (!holdPage && page) {
            await page.close().catch(()=>{});
        }
    }
}

async function persiapkanHalaman(page, folderHasil, options = {}) {
    const ctx = {
        cookieId: (options && options.cookieId) || '',
        poolSlot: options && options.poolSlot != null ? String(options.poolSlot) : '',
    };
    const skipShots = !!(options && options.skipShots);
    return _als.run(ctx, async () => {
        setChatgptLogCtx(ctx);
        console.log('\n[CHATGPT] Cek sehat (goto, sesi, composer, Start Voice)...');
        await page.goto('https://chatgpt.com/', { waitUntil: 'domcontentloaded', timeout: 90000 }).catch(() => {});
        await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
        if (!skipShots) await stepShot(page, folderHasil, '01_after_goto');
        await klikAreaKosong(page);
        await tungguSesiValid(page, 45000);
        if (!skipShots) await stepShot(page, folderHasil, '02_after_session');
        await klikAreaKosong(page);
        await tungguComposerSiap(page, 60000);
        if (!skipShots) await stepShot(page, folderHasil, '03_composer_ready');
        await klikAreaKosong(page);
        await tungguStartVoice(page, 45000);
        if (!skipShots) await stepShot(page, folderHasil, '03b_start_voice_ready');
        console.log('[CHATGPT] Cookie sehat â€” Start Voice ada');
    });
}

module.exports = { eksekusiChatGPT, setChatgptLogCtx, persiapkanHalaman };
