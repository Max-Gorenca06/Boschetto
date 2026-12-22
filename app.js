// App Mobile Albergo Boschetto — Dipendenti + Modalità Capo (Senza Timbratore)
// Collegata al Supabase Cloud attuale di Boschetto (fwmixkwojjdgljcynycu)

const SUPABASE_URL = 'https://fwmixkwojjdgljcynycu.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZ3bWl4a3dvampkZ2xqY3lueWN1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjE3MjU1MzYsImV4cCI6MjA3NzMwMTUzNn0.Nun5QolQqtGZX61RbC8gFqL6ojA9KmoiZI7T6JtSmss';
const supabaseClient = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const DAYS_ORDER = ['Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato', 'Domenica'];
const NOMI_GIORNI_BASE = ['Domenica', 'Lunedì', 'Martedì', 'Mercoledì', 'Giovedì', 'Venerdì', 'Sabato'];
const DAY_COLORS = {
    'Lunedì': '#3b82f6',
    'Martedì': '#ef4444',
    'Mercoledì': '#10b981',
    'Giovedì': '#f59e0b',
    'Venerdì': '#8b5cf6',
    'Sabato': '#ec4899',
    'Domenica': '#06b6d4'
};

let isBossMode = false;
let currentProfile = null;
let realtimeChannel = null;
let currentNotifications = [];
let activeBossWeek = null;
let activeBossDayIso = null;
let missingStaffCache = [];
let sessionLoginPin = null;
let isFirstLoginPinPrompt = false;

function esc(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function capitalize(str) {
    if (!str) return '';
    return str.charAt(0).toUpperCase() + str.slice(1);
}

function formatDateIT(dateStr) {
    if (!dateStr) return '';
    const parts = String(dateStr).split('T')[0].split('-');
    if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
    return dateStr;
}

function getMondayLabel(dataLunedi) {
    return formatDateIT(dataLunedi);
}

function getGreeting() {
    const h = new Date().getHours();
    if (h >= 14 && h < 18) return 'Buon pomeriggio,';
    if (h >= 18) return 'Buonasera,';
    return 'Buongiorno,';
}

function showToast(title, message) {
    let toast = document.getElementById('app-toast');
    if (!toast) {
        toast = document.createElement('div');
        toast.id = 'app-toast';
        toast.style.cssText = 'position:fixed; top:18px; left:50%; transform:translateX(-50%); background:#0f172a; color:#fff; padding:13px 18px; border-radius:16px; box-shadow:0 12px 28px rgba(0,0,0,0.28); z-index:9999; width:90%; max-width:360px; font-size:13.5px; transition:opacity 0.25s;';
        document.body.appendChild(toast);
    }
    toast.innerHTML = `<div style="font-weight:800; margin-bottom:2px;">${esc(title)}</div><div style="color:#cbd5e1;">${esc(message)}</div>`;
    toast.style.opacity = '1';
    toast.style.display = 'block';
    clearTimeout(toast._t);
    toast._t = setTimeout(() => {
        toast.style.opacity = '0';
        setTimeout(() => { toast.style.display = 'none'; }, 250);
    }, 4200);
}

function setActiveTab(targetId) {
    document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.target === targetId));
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === targetId));
}

function updateHeaderAndProfile() {
    const name = isBossMode ? 'Capo' : (currentProfile.name || 'Staff');
    document.getElementById('greeting').textContent = getGreeting();
    document.getElementById('user-name').textContent = name;
    document.getElementById('user-avatar').textContent = name.charAt(0).toUpperCase();
    document.getElementById('role-pill').textContent = isBossMode ? 'Responsabile' : (currentProfile.group || 'Staff');

    document.getElementById('prof-name').textContent = isBossMode ? 'Responsabile (ADMIN)' : currentProfile.name;
    document.getElementById('prof-email').textContent = currentProfile.email || '—';
    document.getElementById('prof-role').textContent = isBossMode ? 'Amministratore' : (currentProfile.group || 'Staff');
}

function enterEmployeeMode(profile, options = {}) {
    isBossMode = false;
    currentProfile = {
        id: profile.id,
        name: profile.name,
        email: profile.email || '',
        group: profile.group || 'Staff',
        pin_cambiato: profile.pin_cambiato === true
    };
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('app-screen').style.display = 'flex';

    document.getElementById('nav-turni').style.display = 'flex';
    document.getElementById('nav-richieste').style.display = 'flex';
    document.getElementById('nav-boss-giorno').style.display = 'none';
    document.getElementById('nav-boss-conferme').style.display = 'none';
    document.getElementById('nav-boss-assenze').style.display = 'none';
    document.getElementById('boss-open-grid-link').style.display = 'none';
    const changePinBtn = document.getElementById('btn-open-change-pin');
    if (changePinBtn) changePinBtn.style.display = 'block';

    updateHeaderAndProfile();
    setActiveTab('view-turni');

    loadEmployeeShifts();
    loadEmployeeAbsences();
    loadNotifications();
    setupRealtime();
    checkPushStatus();

    const shouldAskPinChange =
        options.justLoggedIn === true &&
        currentProfile.pin_cambiato !== true &&
        localStorage.getItem('boschetto_pin_seen_' + currentProfile.id) !== '1';

    if (shouldAskPinChange) {
        openChangePinModal(true);
    } else {
        maybeShowPushPrompt();
    }
}

function openChangePinModal(firstLoginMode = false) {
    const modal = document.getElementById('change-pin-modal');
    if (!modal || isBossMode || !currentProfile) return;

    isFirstLoginPinPrompt = Boolean(firstLoginMode);
    const titleEl = document.getElementById('pin-modal-title');
    const descEl = document.getElementById('pin-modal-desc');
    const currentWrap = document.getElementById('pin-current-wrap');
    const skipBtn = document.getElementById('pin-skip-btn');
    const errEl = document.getElementById('pin-modal-error');

    document.getElementById('pin-current').value = '';
    document.getElementById('pin-new').value = '';
    document.getElementById('pin-confirm').value = '';
    errEl.style.display = 'none';

    if (isFirstLoginPinPrompt && sessionLoginPin) {
        titleEl.textContent = '🔐 Vuoi cambiare il tuo PIN?';
        descEl.textContent = 'È il tuo primo accesso: puoi scegliere un PIN personale (almeno 4 caratteri) oppure tenere quello attuale.';
        currentWrap.style.display = 'none';
        skipBtn.textContent = 'Mantieni PIN attuale';
    } else {
        titleEl.textContent = '🔑 Cambia il tuo PIN';
        descEl.textContent = 'Inserisci il PIN attuale e scegli un nuovo PIN di almeno 4 caratteri.';
        currentWrap.style.display = 'block';
        skipBtn.textContent = 'Annulla';
    }

    modal.style.display = 'flex';
}

function enterBossMode(user) {
    isBossMode = true;
    currentProfile = {
        id: user.id,
        name: 'ADMIN',
        email: user.email || '',
        group: 'Responsabile'
    };
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('app-screen').style.display = 'flex';

    document.getElementById('nav-turni').style.display = 'none';
    document.getElementById('nav-richieste').style.display = 'none';
    document.getElementById('nav-boss-giorno').style.display = 'flex';
    document.getElementById('nav-boss-conferme').style.display = 'flex';
    document.getElementById('nav-boss-assenze').style.display = 'flex';
    document.getElementById('boss-open-grid-link').style.display = 'block';
    const changePinBtn = document.getElementById('btn-open-change-pin');
    if (changePinBtn) changePinBtn.style.display = 'none';

    updateHeaderAndProfile();
    setActiveTab('view-boss-giorno');

    loadBossConferme();
    loadBossAssenze();
    loadNotifications();
    setupRealtime();
    checkPushStatus();
    maybeShowPushPrompt();
}

// =========================================
// INIT & LOGIN UNIFICATO
// =========================================
document.addEventListener('DOMContentLoaded', async () => {
    if ('serviceWorker' in navigator) {
        const hadController = !!navigator.serviceWorker.controller;
        let swReloading = false;
        navigator.serviceWorker.addEventListener('controllerchange', () => {
            if (!hadController || swReloading) return;
            swReloading = true;
            window.location.reload();
        });
        navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' })
            .then(registration => {
                registration.update().catch(() => {});
                document.addEventListener('visibilitychange', () => {
                    if (!document.hidden) registration.update().catch(() => {});
                });
                setInterval(() => registration.update().catch(() => {}), 5 * 60 * 1000);
            })
            .catch(() => {});
    }

    // Bind nav tabs
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', () => setActiveTab(item.dataset.target));
    });

    // Bind notifiche modal
    const bell = document.getElementById('notif-bell');
    const notifModal = document.getElementById('notif-modal');
    const notifClose = document.getElementById('notif-close');
    const notifMarkRead = document.getElementById('notif-mark-read');

    bell?.addEventListener('click', () => {
        notifModal.style.display = 'flex';
        loadNotifications();
    });
    notifClose?.addEventListener('click', () => { notifModal.style.display = 'none'; });
    notifModal?.addEventListener('click', (e) => {
        if (e.target === notifModal) notifModal.style.display = 'none';
    });
    notifMarkRead?.addEventListener('click', markAllNotificationsRead);

    // Bind push prompt modal
    const promptModal = document.getElementById('push-prompt-modal');
    document.getElementById('push-prompt-later-btn')?.addEventListener('click', () => {
        sessionStorage.setItem('boschetto_push_dismissed', '1');
        promptModal.style.display = 'none';
    });
    document.getElementById('push-prompt-enable-btn')?.addEventListener('click', async () => {
        const fb = document.getElementById('push-prompt-feedback');
        fb.style.display = 'none';
        const ok = await handleSubscribePush();
        if (ok) {
            promptModal.style.display = 'none';
        } else {
            fb.textContent = 'Tocca "Consenti" nel popup del telefono per ricevere gli avvisi.';
            fb.style.display = 'block';
        }
    });

    document.getElementById('push-btn')?.addEventListener('click', handleSubscribePush);
    document.getElementById('absence-form')?.addEventListener('submit', submitEmployeeAbsence);

    // Bind cambio PIN
    document.getElementById('btn-open-change-pin')?.addEventListener('click', () => openChangePinModal(false));

    document.getElementById('pin-skip-btn')?.addEventListener('click', async () => {
        const modal = document.getElementById('change-pin-modal');
        const wasFirst = isFirstLoginPinPrompt;
        if (modal) modal.style.display = 'none';
        if (wasFirst && currentProfile) {
            isFirstLoginPinPrompt = false;
            localStorage.setItem('boschetto_pin_seen_' + currentProfile.id, '1');
            if (sessionLoginPin) {
                try {
                    await supabaseClient.rpc('mark_staff_pin_kept', {
                        p_staff_id: currentProfile.id,
                        p_current_password: sessionLoginPin
                    });
                } catch (_) {}
            }
            maybeShowPushPrompt();
        }
    });

    document.getElementById('pin-save-btn')?.addEventListener('click', async () => {
        const errEl = document.getElementById('pin-modal-error');
        const saveBtn = document.getElementById('pin-save-btn');
        const modal = document.getElementById('change-pin-modal');
        const useSessionPin = isFirstLoginPinPrompt && sessionLoginPin;
        const oldPin = useSessionPin ? sessionLoginPin : document.getElementById('pin-current').value.trim();
        const newPin = document.getElementById('pin-new').value.trim();
        const confirmPin = document.getElementById('pin-confirm').value.trim();

        errEl.style.display = 'none';

        if (!oldPin) {
            errEl.textContent = 'Inserisci il tuo PIN attuale.';
            errEl.style.display = 'block';
            return;
        }
        if (newPin.length < 4) {
            errEl.textContent = 'Il nuovo PIN deve avere almeno 4 caratteri.';
            errEl.style.display = 'block';
            return;
        }
        if (newPin !== confirmPin) {
            errEl.textContent = 'I due nuovi PIN non coincidono.';
            errEl.style.display = 'block';
            return;
        }

        saveBtn.disabled = true;
        saveBtn.textContent = 'Salvataggio...';

        try {
            const { data: ok, error } = await supabaseClient.rpc('change_staff_pin', {
                p_staff_id: currentProfile.id,
                p_old_password: oldPin,
                p_new_password: newPin
            });

            if (error) throw error;

            if (ok !== true) {
                errEl.textContent = 'Il PIN attuale non è corretto.';
                errEl.style.display = 'block';
                return;
            }

            sessionLoginPin = newPin;
            currentProfile.pin_cambiato = true;
            localStorage.setItem('boschetto_app_employee', JSON.stringify(currentProfile));
            localStorage.setItem('boschetto_pin_seen_' + currentProfile.id, '1');

            const wasFirst = isFirstLoginPinPrompt;
            isFirstLoginPinPrompt = false;
            modal.style.display = 'none';
            showToast('✅ PIN aggiornato!', 'D\'ora in poi potrai entrare con il tuo nuovo PIN.');

            if (wasFirst) {
                maybeShowPushPrompt();
            }
        } catch (ex) {
            console.error('Errore cambio PIN:', ex);
            errEl.textContent = ex.message || 'Errore durante il cambio PIN.';
            errEl.style.display = 'block';
        } finally {
            saveBtn.disabled = false;
            saveBtn.textContent = '💾 Salva Nuovo PIN';
        }
    });

    document.getElementById('logout-btn')?.addEventListener('click', async () => {
        localStorage.removeItem('boschetto_app_employee');
        localStorage.removeItem('boschetto_app_mode');
        try { await supabaseClient.auth.signOut(); } catch (_) {}
        window.location.reload();
    });

    // Ripristina sessione esistente
    const savedMode = localStorage.getItem('boschetto_app_mode');
    const savedEmp = localStorage.getItem('boschetto_app_employee');

    if (savedMode === 'boss') {
        try {
            const { data: { session } } = await supabaseClient.auth.getSession();
            if (session && session.user) {
                enterBossMode(session.user);
                return;
            }
        } catch (_) {}
    }

    if (savedEmp) {
        try {
            const profile = JSON.parse(savedEmp);
            if (profile && profile.name) {
                enterEmployeeMode(profile);
                return;
            }
        } catch (_) {
            localStorage.removeItem('boschetto_app_employee');
        }
    }

    // Controllo fallback se esiste già una sessione Supabase Admin attiva
    try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        if (session && session.user) {
            localStorage.setItem('boschetto_app_mode', 'boss');
            enterBossMode(session.user);
        }
    } catch (_) {}

    // Login Form Submit
    document.getElementById('login-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const login = document.getElementById('login-user').value.trim();
        const password = document.getElementById('login-password').value.trim();
        const btn = document.getElementById('login-btn');
        const err = document.getElementById('login-error');

        btn.disabled = true;
        btn.textContent = 'Accesso in corso...';
        err.style.display = 'none';

        try {
            // 1. Prova prima login dipendente tramite RPC sicura
            let staffProfile = null;
            const { data: rpcData, error: rpcErr } = await supabaseClient.rpc('verify_staff_credentials', {
                p_login: login,
                p_password: password
            });
            if (!rpcErr && Array.isArray(rpcData) && rpcData.length > 0) {
                staffProfile = rpcData[0];
            } else if (rpcErr && rpcErr.code === 'PGRST202') {
                // Fallback diretto prima dell'esecuzione dello script SQL
                const { data: rows } = await supabaseClient.from('staff').select('*');
                if (Array.isArray(rows)) {
                    staffProfile = rows.find(r =>
                        r.password &&
                        String(r.password).trim() === password &&
                        (
                            String(r.name || '').toLowerCase() === login.toLowerCase() ||
                            String(r.email || '').toLowerCase() === login.toLowerCase()
                        )
                    ) || null;
                }
            }

            if (staffProfile) {
                sessionLoginPin = password;
                localStorage.removeItem('boschetto_app_mode');
                localStorage.setItem('boschetto_app_employee', JSON.stringify(staffProfile));
                enterEmployeeMode(staffProfile, { justLoggedIn: true });
                return;
            }

            // 2. Se non è un dipendente, prova accesso Responsabile/Capo (Supabase Auth)
            if (login.includes('@')) {
                const { data: authData, error: authErr } = await supabaseClient.auth.signInWithPassword({
                    email: login,
                    password
                });
                if (!authErr && authData && authData.user) {
                    localStorage.removeItem('boschetto_app_employee');
                    localStorage.setItem('boschetto_app_mode', 'boss');
                    enterBossMode(authData.user);
                    return;
                }
            }

            err.textContent = 'Nome/Email o PIN/Password non validi.';
            err.style.display = 'block';
        } catch (ex) {
            console.error(ex);
            err.textContent = 'Errore di connessione. Riprova.';
            err.style.display = 'block';
        } finally {
            btn.disabled = false;
            btn.textContent = 'Accedi';
        }
    });
});

// =========================================
// CARICAMENTO SETTIMANE PUBBLICATE (Boschetto: turni_salvati id=2 + storico_turni)
// =========================================
async function fetchPublishedWeeks(limitStorico = 6) {
    const [{ data: liveRow }, { data: storicoRows }] = await Promise.all([
        supabaseClient.from('turni_salvati').select('id, dati_griglia, updated_at').eq('id', 2).maybeSingle(),
        supabaseClient.from('storico_turni').select('id, dati_griglia').order('id', { ascending: false }).limit(limitStorico)
    ]);

    const weeks = [];
    const seen = new Set();

    if (liveRow && liveRow.dati_griglia && liveRow.dati_griglia._metadata_start_date) {
        const weekId = liveRow.dati_griglia._metadata_start_date;
        weeks.push({ data_lunedi: weekId, dati_griglia: liveRow.dati_griglia, isLive: true });
        seen.add(weekId);
    }

    (storicoRows || []).forEach(r => {
        if (!r || !r.id || seen.has(r.id)) return;
        weeks.push({ data_lunedi: r.id, dati_griglia: r.dati_griglia || {}, isLive: false });
        seen.add(r.id);
    });

    weeks.sort((a, b) => b.data_lunedi.localeCompare(a.data_lunedi));
    return weeks;
}

function requiresShiftConfirmation(person) {
    if (!person) return false;
    const nameUpper = String(person.name || '').trim().toUpperCase();
    if (nameUpper === 'LUCA MARGA' || nameUpper === 'SOFIA') return true;
    const groupLower = String(person.group || '').trim().toLowerCase();
    return groupLower === 'sala' && !Boolean(person.is_fisso);
}

// =========================================
// DIPENDENTE: TURNI & CONFERMA LETTURA
// =========================================
async function loadEmployeeShifts() {
    const list = document.getElementById('turni-list');
    if (!list || !currentProfile) return;

    try {
        const staffQuery = currentProfile.id
            ? supabaseClient.from('staff').select('name, group, is_fisso').eq('id', currentProfile.id).maybeSingle()
            : supabaseClient.from('staff').select('name, group, is_fisso').ilike('name', currentProfile.name).maybeSingle();

        const [weeks, { data: confermeData }, { data: staffRow }] = await Promise.all([
            fetchPublishedWeeks(1),
            supabaseClient
                .from('conferme_turni')
                .select('data_lunedi, confermato_il')
                .eq('nome_dipendente', currentProfile.name),
            staffQuery
        ]);

        const needsConfirm = requiresShiftConfirmation(staffRow || currentProfile);

        if (!weeks || weeks.length === 0) {
            list.innerHTML = '<div class="empty-state"><div class="empty-icon">🏖️</div><div>Nessun turno pubblicato al momento.</div></div>';
            return;
        }

        const confermeMap = {};
        (confermeData || []).forEach(c => { confermeMap[c.data_lunedi] = c.confermato_il; });

        const currentWeek = weeks.find(w => w.isLive) || weeks[0];
        let html = '';
        [currentWeek].forEach(w => {
            const dati = w.dati_griglia || {};
            const myShifts = [];

            for (const [key, people] of Object.entries(dati)) {
                if (key.startsWith('_metadata') || !Array.isArray(people)) continue;
                const match = people.find(p => p && String(p.name || '').trim().toLowerCase() === currentProfile.name.trim().toLowerCase());
                if (match) {
                    const parts = key.split('-');
                    const day = capitalize(parts[0]);
                    const shift = capitalize(parts.slice(1).join(' ').replace(/_/g, ' '));
                    myShifts.push({ day, shift, inDubbio: Boolean(match.inDubbio) });
                }
            }

            const titoloGriglia = (dati._metadata_title || '').trim();
            const label = titoloGriglia || `Settimana del ${getMondayLabel(w.data_lunedi)}`;
            const liveBadge = w.isLive ? ' <span style="background:#dcfce7;color:#166534;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;">ONLINE</span>' : '';
            html += `<div style="font-size:12.5px; color:#64748b; margin:18px 0 8px; font-weight:700; text-transform:uppercase;">${esc(label)}${liveBadge}</div>`;

            if (myShifts.length === 0) {
                html += `<div class="card" style="text-align:center; color:#64748b; font-size:14px;">Nessun turno assegnato in questa settimana.</div>`;
                return;
            }

            const confirmedAt = confermeMap[w.data_lunedi];
            if (w.isLive && needsConfirm) {
                if (confirmedAt) {
                    const d = new Date(confirmedAt);
                    const when = `${d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' })} alle ${d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`;
                    html += `<div style="background:#dcfce7; border:1px solid #86efac; color:#166534; padding:12px 14px; border-radius:14px; font-size:13.5px; font-weight:700; margin-bottom:12px; text-align:center;">✅ Turni confermati il ${when}</div>`;
                } else {
                    html += `<button type="button" onclick="window.confermaTurniSettimana('${esc(w.data_lunedi)}', this)" style="width:100%; background:#10b981; color:#fff; border:none; border-radius:14px; padding:14px 16px; font-size:15px; font-weight:800; margin-bottom:12px; cursor:pointer; box-shadow:0 6px 14px rgba(16,185,129,0.28);">✅ Ho visto e confermo questi turni</button>`;
                }
            }

            const weekDays = buildWeekDays(w.data_lunedi);
            weekDays.forEach(dayObj => {
                const dayName = dayObj.dayName;
                const dayLabel = dayObj.dayNum ? `${dayName} ${dayObj.dayNum}` : dayName;
                const dayShifts = myShifts.filter(s => s.day === dayName);
                if (dayShifts.length > 0) {
                    const desc = dayShifts.map(s => `${esc(s.shift)}${s.inDubbio ? ' <strong style="color:#d97706;">(?)</strong>' : ''}`).join(', ');
                    html += `
                        <div class="shift-card" style="border-left-color:${DAY_COLORS[dayName] || '#3b82f6'};">
                            <div>
                                <div class="shift-day">${esc(dayLabel)}</div>
                                <div class="shift-time">${desc}</div>
                            </div>
                            <span class="shift-role">${esc(currentProfile.group)}</span>
                        </div>
                    `;
                } else {
                    html += `
                        <div class="shift-card" style="border-left-color:#cbd5e1; background:#f8fafc; box-shadow:none;">
                            <div>
                                <div class="shift-day" style="color:#94a3b8;">${esc(dayLabel)}</div>
                                <div class="shift-time" style="color:#94a3b8; font-weight:500;">Riposo</div>
                            </div>
                        </div>
                    `;
                }
            });
        });

        list.innerHTML = html;
    } catch (err) {
        console.error(err);
        list.innerHTML = '<div style="color:#ef4444; text-align:center; padding:20px;">Errore caricamento turni.</div>';
    }
}

window.confermaTurniSettimana = async function (dataLunedi, btnEl) {
    if (!currentProfile || !dataLunedi) return;
    if (btnEl) {
        btnEl.disabled = true;
        btnEl.textContent = 'Invio conferma...';
    }

    try {
        const { error } = await supabaseClient
            .from('conferme_turni')
            .upsert([{
                data_lunedi: dataLunedi,
                nome_dipendente: currentProfile.name,
                confermato_il: new Date().toISOString()
            }], { onConflict: 'data_lunedi,nome_dipendente' });

        if (error) throw error;

        if (window.BoschettoNotifications) {
            await window.BoschettoNotifications.notifyAdmin(supabaseClient, {
                titolo: `✅ Turni confermati da ${currentProfile.name}`,
                messaggio: `${currentProfile.name} ha visto e confermato i turni della settimana del ${getMondayLabel(dataLunedi)}.`,
                tipo: 'conferma_turni',
                url: './app.html'
            });
        }

        showToast('✅ Conferma inviata!', 'Il responsabile ha ricevuto la conferma.');
        loadEmployeeShifts();
    } catch (err) {
        console.error(err);
        showToast('Errore', 'Impossibile confermare ora. Riprova.');
        if (btnEl) {
            btnEl.disabled = false;
            btnEl.textContent = '✅ Ho visto e confermo questi turni';
        }
    }
};

// =========================================
// DIPENDENTE: RICHIESTE ASSENZA
// =========================================
async function submitEmployeeAbsence(e) {
    e.preventDefault();
    const start = document.getElementById('abs-start').value;
    const end = document.getElementById('abs-end').value;
    const turno = document.getElementById('abs-type').value;
    const note = document.getElementById('abs-note').value.trim();
    const statusEl = document.getElementById('abs-status');
    const btn = document.getElementById('abs-submit-btn');

    if (!start || !end || end < start) {
        statusEl.style.color = '#ef4444';
        statusEl.textContent = 'Controlla le date inserite.';
        return;
    }

    btn.disabled = true;
    statusEl.style.color = '#64748b';
    statusEl.textContent = 'Invio in corso...';

    try {
        const { error } = await supabaseClient.from('assenze_globali').insert([{
            nome_dipendente: currentProfile.name,
            data_inizio: start,
            data_fine: end,
            turno_specifico: turno,
            motivo: note || null,
            stato: 'IN ATTESA'
        }]);
        if (error) throw error;

        if (window.BoschettoNotifications) {
            const periodo = start === end ? `il ${formatDateIT(start)}` : `dal ${formatDateIT(start)} al ${formatDateIT(end)}`;
            window.BoschettoNotifications.notifyAdmin(supabaseClient, {
                titolo: `🏖️ Nuova richiesta da ${currentProfile.name}`,
                messaggio: `${currentProfile.name} ha chiesto assenza (${turno.replace(/_/g, ' ')}) ${periodo}.`,
                tipo: 'nuova_richiesta',
                url: './app.html'
            });
        }

        statusEl.style.color = '#10b981';
        statusEl.textContent = '✅ Richiesta inviata al responsabile!';
        document.getElementById('absence-form').reset();
        loadEmployeeAbsences();
    } catch (err) {
        console.error(err);
        statusEl.style.color = '#ef4444';
        statusEl.textContent = 'Errore durante l\'invio.';
    } finally {
        btn.disabled = false;
    }
}

async function loadEmployeeAbsences() {
    const div = document.getElementById('my-absences');
    if (!div || !currentProfile) return;

    try {
        const { data } = await supabaseClient
            .from('assenze_globali')
            .select('*')
            .ilike('nome_dipendente', currentProfile.name)
            .order('created_at', { ascending: false })
            .limit(12);

        if (!data || data.length === 0) {
            div.innerHTML = '<div style="font-size:13.5px; color:#64748b; text-align:center; padding:12px;">Nessuna richiesta recente.</div>';
            return;
        }

        div.innerHTML = data.map(a => {
            const color = a.stato === 'APPROVATA' ? '#10b981' : (a.stato === 'RIFIUTATA' ? '#ef4444' : '#f59e0b');
            const bg = a.stato === 'APPROVATA' ? '#dcfce7' : (a.stato === 'RIFIUTATA' ? '#fee2e2' : '#fef3c7');
            const periodo = a.data_inizio === a.data_fine ? formatDateIT(a.data_inizio) : `${formatDateIT(a.data_inizio)} - ${formatDateIT(a.data_fine)}`;
            return `
                <div class="card" style="display:flex; justify-content:space-between; align-items:center; gap:10px; padding:13px 15px;">
                    <div>
                        <div style="font-weight:700; font-size:14px;">${periodo}</div>
                        <div style="font-size:12px; color:#64748b;">${esc((a.turno_specifico || 'TUTTI').replace(/_/g, ' '))}${a.motivo ? ' • ' + esc(a.motivo) : ''}</div>
                    </div>
                    <span style="background:${bg}; color:${color}; padding:4px 9px; border-radius:999px; font-size:11px; font-weight:800; flex-shrink:0;">${esc(a.stato)}</span>
                </div>
            `;
        }).join('');
    } catch (err) {
        console.error(err);
    }
}

// =========================================
// CAPO: TURNI DEL GIORNO & CONFERME
// =========================================
function buildWeekDays(startDateStr) {
    const now = new Date();
    const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    const parts = String(startDateStr || '').split('T')[0].split('-').map(Number);
    if (parts.length !== 3 || parts.some(n => !Number.isFinite(n))) {
        return DAYS_ORDER.map(dayName => ({
            iso: dayName.toLowerCase(),
            dayName,
            dayKey: dayName.toLowerCase(),
            shortName: dayName.slice(0, 3),
            dayNum: '',
            fullLabel: dayName,
            isToday: false
        }));
    }

    const base = new Date(parts[0], parts[1] - 1, parts[2]);
    if (isNaN(base.getTime())) {
        return DAYS_ORDER.map(dayName => ({
            iso: dayName.toLowerCase(),
            dayName,
            dayKey: dayName.toLowerCase(),
            shortName: dayName.slice(0, 3),
            dayNum: '',
            fullLabel: dayName,
            isToday: false
        }));
    }

    const days = [];
    for (let i = 0; i < 7; i++) {
        const d = new Date(base);
        d.setDate(base.getDate() + i);
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const dayName = NOMI_GIORNI_BASE[d.getDay()];
        days.push({
            iso,
            dayName,
            dayKey: dayName.toLowerCase(),
            shortName: dayName.slice(0, 3),
            dayNum: String(d.getDate()),
            fullLabel: capitalize(d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })),
            isToday: iso === todayIso
        });
    }
    return days;
}

function buildDailyRosterHtml(datiGriglia, dayObj) {
    const prefix = `${dayObj.dayKey}-`;
    const buckets = {};
    const extraKeys = [];
    const standardKeys = new Set(['camere', 'cucina_pranzo', 'cucina_cena', 'sala_pranzo', 'sala_cena']);

    for (const [key, people] of Object.entries(datiGriglia || {})) {
        if (key.startsWith('_metadata') || !Array.isArray(people)) continue;
        const keyLower = key.toLowerCase();
        if (!keyLower.startsWith(prefix)) continue;
        const shiftKey = keyLower.slice(prefix.length);
        const clean = people
            .filter(p => p && p.name && String(p.name).trim())
            .map(p => ({ name: String(p.name).trim(), inDubbio: Boolean(p.inDubbio) }));
        if (!clean.length) continue;
        buckets[shiftKey] = (buckets[shiftKey] || []).concat(clean);
        if (!standardKeys.has(shiftKey) && !extraKeys.includes(shiftKey)) {
            extraKeys.push(shiftKey);
        }
    }

    const sortEntries = (arr) => (arr || []).slice().sort((a, b) => {
        if (a.inDubbio !== b.inDubbio) return a.inDubbio ? 1 : -1;
        return a.name.localeCompare(b.name, 'it');
    });

    const renderChips = (arr, emptyText) => {
        const sorted = sortEntries(arr);
        if (!sorted.length) {
            return `<span style="font-size:12.5px; color:#94a3b8; font-style:italic;">${emptyText}</span>`;
        }
        return sorted.map(p => (
            p.inDubbio
                ? `<span class="boss-staff-chip dubbio">❓ ${esc(p.name)}</span>`
                : `<span class="boss-staff-chip">${esc(p.name)}</span>`
        )).join('');
    };

    const workingUnique = new Set();
    const dubbioUnique = new Set();
    Object.values(buckets).forEach(arr => {
        arr.forEach(p => {
            const key = p.name.toLowerCase();
            if (p.inDubbio) dubbioUnique.add(key);
            else workingUnique.add(key);
        });
    });
    // Se una persona lavora confermata su un turno e in dubbio su un altro, contiamola comunque anche in dubbio
    const deptBadge = (items) => {
        const work = new Set();
        const dub = new Set();
        items.forEach(p => {
            const k = p.name.toLowerCase();
            if (p.inDubbio) dub.add(k);
            else work.add(k);
        });
        if (!work.size && !dub.size) return '<span style="font-size:12px; color:#94a3b8; font-weight:700;">0</span>';
        if (!dub.size) return `<span style="font-size:12px; color:#334155; font-weight:800; background:#f1f5f9; padding:2px 9px; border-radius:999px;">${work.size}</span>`;
        return `<span style="font-size:12px; color:#92400e; font-weight:800; background:#fef3c7; border:1px solid #fde68a; padding:2px 9px; border-radius:999px;">${work.size} + ${dub.size} ?</span>`;
    };

    const deptCard = (icon, title, color, allItems, bodyHtml) => `
        <div class="card" style="padding:14px 16px; margin-bottom:10px; border-left:4px solid ${color};">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                <div style="font-size:14.5px; font-weight:800; color:#0f172a;">${icon} ${title}</div>
                ${deptBadge(allItems)}
            </div>
            ${bodyHtml}
        </div>
    `;

    const camereItems = buckets['camere'] || [];
    const cucinaPranzo = buckets['cucina_pranzo'] || [];
    const cucinaCena = buckets['cucina_cena'] || [];
    const salaPranzo = buckets['sala_pranzo'] || [];
    const salaCena = buckets['sala_cena'] || [];

    const renderSubRow = (label, arr) => `
        <div style="display:flex; flex-direction:column; gap:6px;">
            <div style="font-size:11.5px; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:0.3px;">${label}</div>
            <div style="display:flex; flex-wrap:wrap; gap:6px;">${renderChips(arr, 'Nessuno')}</div>
        </div>
    `;

    let cardsHtml = '';
    cardsHtml += deptCard(
        '🛏️', 'Camere', '#0284c7', camereItems,
        `<div style="display:flex; flex-wrap:wrap; gap:6px;">${renderChips(camereItems, 'Nessuno assegnato')}</div>`
    );
    cardsHtml += deptCard(
        '👨‍🍳', 'Cucina', '#ea580c', cucinaPranzo.concat(cucinaCena),
        `<div style="display:flex; flex-direction:column; gap:11px;">
            ${renderSubRow('☀️ Pranzo', cucinaPranzo)}
            <div style="border-top:1px solid #f1f5f9;"></div>
            ${renderSubRow('🌙 Cena', cucinaCena)}
        </div>`
    );
    cardsHtml += deptCard(
        '🍽️', 'Sala', '#7c3aed', salaPranzo.concat(salaCena),
        `<div style="display:flex; flex-direction:column; gap:11px;">
            ${renderSubRow('☀️ Pranzo', salaPranzo)}
            <div style="border-top:1px solid #f1f5f9;"></div>
            ${renderSubRow('🌙 Cena', salaCena)}
        </div>`
    );

    if (extraKeys.length > 0) {
        const extraItems = extraKeys.flatMap(k => buckets[k] || []);
        const extraBody = extraKeys.map((k, idx) => {
            const label = capitalize(k.replace(/_/g, ' '));
            return `${idx > 0 ? '<div style="border-top:1px solid #f1f5f9;"></div>' : ''}${renderSubRow(esc(label), buckets[k] || [])}`;
        }).join('');
        cardsHtml += deptCard('📌', 'Altro', '#64748b', extraItems, `<div style="display:flex; flex-direction:column; gap:11px;">${extraBody}</div>`);
    }

    const totalDubbio = dubbioUnique.size;
    return `
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:6px; margin-bottom:10px; padding:2px 2px 0;">
            <div style="display:flex; align-items:center; gap:7px;">
                <strong style="font-size:15px; color:#0f172a;">${esc(dayObj.fullLabel)}</strong>
                ${dayObj.isToday ? '<span style="background:#dcfce7; color:#15803d; font-size:10px; font-weight:800; padding:2px 7px; border-radius:999px;">OGGI</span>' : ''}
            </div>
            <div style="display:flex; align-items:center; gap:6px;">
                <span style="background:#eff6ff; color:#1d4ed8; border:1px solid #bfdbfe; font-size:11.5px; font-weight:700; padding:3px 9px; border-radius:999px;">👥 ${workingUnique.size} al lavoro</span>
                ${totalDubbio > 0 ? `<span style="background:#fef3c7; color:#92400e; border:1px dashed #f59e0b; font-size:11.5px; font-weight:700; padding:3px 9px; border-radius:999px;">❓ ${totalDubbio} in dubbio</span>` : ''}
            </div>
        </div>
        ${cardsHtml}
        ${totalDubbio > 0 ? '<div style="font-size:11.5px; color:#92400e; font-weight:600; margin:2px 2px 4px;">❓ = Persona messa in dubbio in griglia</div>' : ''}
    `;
}

async function loadBossConferme(overrideWeek = null) {
    const giornoEl = document.getElementById('boss-giorno-content');
    const el = document.getElementById('boss-conferme-content');
    if ((!giornoEl && !el) || !isBossMode) return;
    if (overrideWeek) activeBossWeek = overrideWeek;

    try {
        const [weeks, { data: staffRows }] = await Promise.all([
            fetchPublishedWeeks(8),
            supabaseClient.from('staff').select('name, group, is_fisso')
        ]);
        if (weeks.length === 0) {
            const emptyHtml = '<div class="empty-state"><div class="empty-icon">📅</div><div>Nessuna settimana pubblicata.</div></div>';
            if (giornoEl) giornoEl.innerHTML = emptyHtml;
            if (el) el.innerHTML = emptyHtml;
            return;
        }

        const staffMap = {};
        (staffRows || []).forEach(s => {
            if (s && s.name) staffMap[String(s.name).trim().toLowerCase()] = s;
        });

        let selected = weeks.find(w => w.data_lunedi === activeBossWeek) || weeks[0];
        activeBossWeek = selected.data_lunedi;

        const assignedSet = new Set();
        for (const [key, people] of Object.entries(selected.dati_griglia || {})) {
            if (key.startsWith('_metadata') || !Array.isArray(people)) continue;
            people.forEach(p => {
                if (p && p.name && p.name.trim()) assignedSet.add(p.name.trim());
            });
        }
        const assignedStaff = Array.from(assignedSet)
            .filter(name => requiresShiftConfirmation(staffMap[name.toLowerCase()]))
            .sort((a, b) => a.localeCompare(b, 'it'));

        const { data: cRows } = await supabaseClient
            .from('conferme_turni')
            .select('nome_dipendente, confermato_il')
            .eq('data_lunedi', activeBossWeek);

        const cMap = {};
        (cRows || []).forEach(r => { cMap[r.nome_dipendente] = r.confermato_il; });

        const confirmed = [];
        const missing = [];
        assignedStaff.forEach(n => {
            if (cMap[n]) confirmed.push({ name: n, at: cMap[n] });
            else missing.push(n);
        });
        missingStaffCache = missing;

        const total = assignedStaff.length;
        const done = confirmed.length;
        const pct = total > 0 ? Math.round((done / total) * 100) : 0;

        const opts = weeks.map(w => {
            const title = (w.dati_griglia && w.dati_griglia._metadata_title)
                ? w.dati_griglia._metadata_title.trim()
                : `Settimana del ${getMondayLabel(w.data_lunedi)}`;
            return `<option value="${esc(w.data_lunedi)}" ${w.data_lunedi === activeBossWeek ? 'selected' : ''}>${esc(title)}${w.isLive ? ' 🟢' : ''}</option>`;
        }).join('');

        const confirmedHtml = confirmed.length > 0
            ? confirmed.map(c => {
                const d = new Date(c.at);
                const when = `${d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}`;
                return `<div style="display:flex; justify-content:space-between; align-items:center; padding:9px 12px; background:#f0fdf4; border:1px solid #bbf7d0; border-radius:12px; font-size:13.5px;">
                    <strong style="color:#166534;">✅ ${esc(c.name)}</strong>
                    <span style="color:#15803d; font-size:12px;">${when}</span>
                </div>`;
            }).join('')
            : '<div style="font-size:13px; color:#64748b; text-align:center; padding:8px;">Nessuna conferma ancora ricevuta.</div>';

        const missingHtml = missing.length > 0
            ? missing.map(n => `<span style="background:#fef3c7; color:#92400e; border:1px solid #fde68a; border-radius:999px; padding:5px 11px; font-size:12.5px; font-weight:700;">⏳ ${esc(n)}</span>`).join('')
            : (total > 0 ? '<div style="color:#166534; font-weight:700; font-size:14px;">🎉 Tutti hanno confermato i turni!</div>' : '<div style="color:#64748b; font-size:13px;">Nessun dipendente assegnato.</div>');

        const weekDays = buildWeekDays(selected.data_lunedi);
        const selectedDay = overrideWeek
            ? (weekDays.find(d => d.isToday) || weekDays[0])
            : (weekDays.find(d => d.iso === activeBossDayIso) || weekDays.find(d => d.isToday) || weekDays[0]);
        activeBossDayIso = selectedDay.iso;

        const dayPillsHtml = weekDays.map(d => {
            const cls = ['boss-day-pill', d.isToday ? 'is-today' : '', d.iso === selectedDay.iso ? 'active' : ''].filter(Boolean).join(' ');
            return `<button type="button" class="${cls}" data-day-iso="${esc(d.iso)}">
                <span class="boss-day-pill-name">${esc(d.shortName)}</span>
                <span class="boss-day-pill-num">${esc(d.dayNum || '•')}</span>
            </button>`;
        }).join('');

        if (giornoEl) {
            giornoEl.innerHTML = `
                <select id="boss-giorno-week-select" class="login-input" style="background:white; margin-bottom:10px;">${opts}</select>

                <div id="boss-day-strip" class="boss-day-strip">${dayPillsHtml}</div>

                <div id="boss-day-roster">${buildDailyRosterHtml(selected.dati_griglia || {}, selectedDay)}</div>
            `;
        }

        if (el) {
            el.innerHTML = `
                <div style="font-size:12.5px; color:#64748b; margin:-6px 0 12px; font-weight:600;">Solo staff a chiamata in Sala</div>
                <select id="boss-week-select" class="login-input" style="background:white;">${opts}</select>

                <div class="card">
                    <div style="display:flex; justify-content:space-between; align-items:baseline; margin-bottom:8px;">
                        <strong style="font-size:15.5px;">${done} su ${total} confermati</strong>
                        <strong style="font-size:19px; color:${pct === 100 && total > 0 ? '#10b981' : '#2563eb'};">${pct}%</strong>
                    </div>
                    <div style="width:100%; height:12px; background:#e2e8f0; border-radius:999px; overflow:hidden; margin-bottom:14px;">
                        <div style="width:${pct}%; height:100%; background:${pct === 100 && total > 0 ? '#10b981' : '#3b82f6'}; border-radius:999px; transition:width 0.3s;"></div>
                    </div>
                    <div style="display:flex; flex-direction:column; gap:8px;">
                        ${missing.length > 0 ? `<button id="boss-remind-btn" type="button" class="login-btn" style="background:#f59e0b; box-shadow:none; padding:12px; font-size:14.5px;">🔔 Sollecita chi manca (${missing.length})</button>` : ''}
                        ${done > 0 ? `<button id="boss-reset-btn" type="button" style="width:100%; background:#f1f5f9; color:#475569; border:1px solid #cbd5e1; border-radius:12px; padding:11px; font-size:13.5px; font-weight:700; cursor:pointer;">🔄 Resetta conferme settimana</button>` : ''}
                    </div>
                </div>

                <div class="card">
                    <div style="font-size:12px; font-weight:800; color:#b45309; text-transform:uppercase; margin-bottom:10px;">⏳ Mancano ancora (${missing.length})</div>
                    <div style="display:flex; flex-wrap:wrap; gap:7px;">${missingHtml}</div>
                </div>

                <div class="card">
                    <div style="font-size:12px; font-weight:800; color:#15803d; text-transform:uppercase; margin-bottom:10px;">✅ Confermati (${done})</div>
                    <div style="display:flex; flex-direction:column; gap:7px;">${confirmedHtml}</div>
                </div>
            `;
        }

        document.querySelectorAll('#boss-day-strip .boss-day-pill').forEach(pill => {
            pill.addEventListener('click', () => {
                const iso = pill.dataset.dayIso;
                const picked = weekDays.find(d => d.iso === iso);
                if (!picked) return;
                activeBossDayIso = picked.iso;
                document.querySelectorAll('#boss-day-strip .boss-day-pill').forEach(b => {
                    b.classList.toggle('active', b.dataset.dayIso === picked.iso);
                });
                const rosterEl = document.getElementById('boss-day-roster');
                if (rosterEl) {
                    rosterEl.innerHTML = buildDailyRosterHtml(selected.dati_griglia || {}, picked);
                }
            });
        });

        document.getElementById('boss-giorno-week-select')?.addEventListener('change', (e) => {
            loadBossConferme(e.target.value);
        });

        document.getElementById('boss-week-select')?.addEventListener('change', (e) => {
            loadBossConferme(e.target.value);
        });

        document.getElementById('boss-remind-btn')?.addEventListener('click', async (e) => {
            const btn = e.currentTarget;
            btn.disabled = true;
            btn.textContent = 'Invio solleciti...';
            if (window.BoschettoNotifications) {
                await Promise.allSettled(
                    missingStaffCache.map(nome =>
                        window.BoschettoNotifications.notifyEmployees(supabaseClient, {
                            destinatario: nome,
                            titolo: '🔔 Conferma i tuoi turni',
                            messaggio: `Ricordati di confermare i turni della settimana del ${getMondayLabel(activeBossWeek)}.`,
                            tipo: 'sollecito_turni',
                            url: './app.html'
                        })
                    )
                );
            }
            showToast('🔔 Sollecito inviato', `Avviso mandato a ${missingStaffCache.length} dipendenti.`);
            btn.disabled = false;
            btn.textContent = `🔔 Sollecita chi manca (${missingStaffCache.length})`;
        });

        document.getElementById('boss-reset-btn')?.addEventListener('click', async () => {
            if (!confirm('Vuoi resettare tutte le conferme di questa settimana?')) return;
            const { error } = await supabaseClient.from('conferme_turni').delete().eq('data_lunedi', activeBossWeek);
            if (error) {
                showToast('Errore', error.message);
            } else {
                showToast('🔄 Reset completato', 'I dipendenti dovranno riconfermare.');
                loadBossConferme();
            }
        });
    } catch (err) {
        console.error(err);
        if (giornoEl) giornoEl.innerHTML = `<div style="color:#ef4444; text-align:center; padding:20px;">Errore caricamento turni del giorno.</div>`;
        if (el) el.innerHTML = `<div style="color:#ef4444; text-align:center; padding:20px;">Errore caricamento conferme.</div>`;
    }
}

// =========================================
// CAPO: APPROVAZIONE ASSENZE
// =========================================
async function loadBossAssenze() {
    const el = document.getElementById('boss-assenze-content');
    if (!el || !isBossMode) return;

    try {
        const { data } = await supabaseClient
            .from('assenze_globali')
            .select('*')
            .eq('stato', 'IN ATTESA')
            .order('data_inizio', { ascending: true });

        if (!data || data.length === 0) {
            el.innerHTML = '<div class="empty-state"><div class="empty-icon">✨</div><div>Nessuna richiesta in attesa.</div></div>';
            return;
        }

        el.innerHTML = data.map(a => {
            const periodo = a.data_inizio === a.data_fine ? formatDateIT(a.data_inizio) : `${formatDateIT(a.data_inizio)} - ${formatDateIT(a.data_fine)}`;
            return `
                <div class="card">
                    <div style="font-size:16px; font-weight:800; color:#0f172a; margin-bottom:4px;">${esc(a.nome_dipendente)}</div>
                    <div style="font-size:13px; color:#475569; margin-bottom:12px;">📅 ${periodo} • ${esc((a.turno_specifico || 'TUTTI').replace(/_/g, ' '))}${a.motivo ? `<br>💬 <em>"${esc(a.motivo)}"</em>` : ''}</div>
                    <div style="display:flex; gap:10px;">
                        <button type="button" class="boss-abs-action" data-id="${esc(a.id)}" data-name="${esc(a.nome_dipendente)}" data-turno="${esc(a.turno_specifico || 'TUTTI')}" data-date="${esc(periodo)}" data-status="APPROVATA" style="flex:1; background:#10b981; color:#fff; border:none; border-radius:12px; padding:12px; font-size:14px; font-weight:700; cursor:pointer;">✅ Approva</button>
                        <button type="button" class="boss-abs-action" data-id="${esc(a.id)}" data-name="${esc(a.nome_dipendente)}" data-turno="${esc(a.turno_specifico || 'TUTTI')}" data-date="${esc(periodo)}" data-status="RIFIUTATA" style="flex:1; background:#ef4444; color:#fff; border:none; border-radius:12px; padding:12px; font-size:14px; font-weight:700; cursor:pointer;">❌ Rifiuta</button>
                    </div>
                </div>
            `;
        }).join('');

        el.querySelectorAll('.boss-abs-action').forEach(btn => {
            btn.addEventListener('click', async () => {
                const { id, name, turno, date, status } = btn.dataset;
                btn.disabled = true;
                const { error } = await supabaseClient.from('assenze_globali').update({ stato: status }).eq('id', id);
                if (error) {
                    showToast('Errore', error.message);
                    btn.disabled = false;
                    return;
                }
                if (window.BoschettoNotifications) {
                    const isOk = status === 'APPROVATA';
                    window.BoschettoNotifications.notifyEmployees(supabaseClient, {
                        destinatario: name,
                        titolo: isOk ? '✅ Richiesta Approvata' : '❌ Richiesta Rifiutata',
                        messaggio: `La tua richiesta (${turno.replace(/_/g, ' ')}) per ${date} è stata ${status.toLowerCase()}.`,
                        tipo: isOk ? 'assenza_approvata' : 'assenza_rifiutata',
                        url: './app.html'
                    });
                }
                showToast(status === 'APPROVATA' ? '✅ Approvata' : '❌ Rifiutata', `Notifica inviata a ${name}.`);
                loadBossAssenze();
            });
        });
    } catch (err) {
        console.error(err);
        el.innerHTML = '<div style="color:#ef4444; text-align:center; padding:20px;">Errore caricamento richieste.</div>';
    }
}

// =========================================
// NOTIFICHE IN-APP, REALTIME & WEB PUSH
// =========================================
async function loadNotifications() {
    if (!currentProfile) return;
    try {
        const destFilter = isBossMode ? ['ADMIN'] : ['TUTTI', currentProfile.name];
        const { data, error } = await supabaseClient
            .from('notifiche')
            .select('*')
            .in('destinatario', destFilter)
            .order('created_at', { ascending: false })
            .limit(25);

        if (error) return;
        currentNotifications = data || [];

        const readIds = JSON.parse(localStorage.getItem('boschetto_read_notifs') || '[]');
        const unread = currentNotifications.filter(n => !n.letto && !readIds.includes(n.id)).length;

        const badge = document.getElementById('notif-badge');
        if (badge) {
            badge.textContent = unread > 9 ? '9+' : String(unread);
            badge.style.display = unread > 0 ? 'flex' : 'none';
        }

        const list = document.getElementById('notif-list');
        if (!list) return;

        if (currentNotifications.length === 0) {
            list.innerHTML = '<div class="empty-state">Nessuna notifica.</div>';
            return;
        }

        list.innerHTML = currentNotifications.map(n => {
            const isRead = n.letto || readIds.includes(n.id);
            const dateStr = new Date(n.created_at).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
            return `
                <div style="background:${isRead ? '#f8fafc' : '#eff6ff'}; border:1px solid ${isRead ? '#e2e8f0' : '#bfdbfe'}; border-radius:14px; padding:13px; margin-bottom:9px;">
                    <div style="display:flex; justify-content:space-between; gap:8px; margin-bottom:4px;">
                        <strong style="font-size:14px; color:#0f172a;">${esc(n.titolo)}</strong>
                        <span style="font-size:11px; color:#64748b; flex-shrink:0;">${dateStr}</span>
                    </div>
                    <div style="font-size:13px; color:#334155; line-height:1.4;">${esc(n.messaggio)}</div>
                </div>
            `;
        }).join('');
    } catch (_) {}
}

async function markAllNotificationsRead() {
    const readIds = JSON.parse(localStorage.getItem('boschetto_read_notifs') || '[]');
    currentNotifications.forEach(n => {
        if (!readIds.includes(n.id)) readIds.push(n.id);
    });
    localStorage.setItem('boschetto_read_notifs', JSON.stringify(readIds.slice(-100)));

    const personalIds = currentNotifications
        .filter(n => !n.letto && n.destinatario === (isBossMode ? 'ADMIN' : currentProfile.name))
        .map(n => n.id);
    if (personalIds.length > 0) {
        try { await supabaseClient.from('notifiche').update({ letto: true }).in('id', personalIds); } catch (_) {}
    }
    loadNotifications();
}

function setupRealtime() {
    if (realtimeChannel) {
        supabaseClient.removeChannel(realtimeChannel);
    }

    realtimeChannel = supabaseClient
        .channel('boschetto-app-rt')
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifiche' }, (payload) => {
            const n = payload.new;
            if (!n) return;
            const match = isBossMode ? n.destinatario === 'ADMIN' : (n.destinatario === 'TUTTI' || n.destinatario === currentProfile.name);
            if (!match) return;
            showToast(n.titolo, n.messaggio);
            if (window.BoschettoNotifications) {
                window.BoschettoNotifications.triggerLocalOSNotification(n.titolo, n.messaggio, './app.html');
            }
            loadNotifications();
            if (isBossMode) { loadBossConferme(); loadBossAssenze(); }
            else { loadEmployeeShifts(); loadEmployeeAbsences(); }
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'conferme_turni' }, () => {
            if (isBossMode) loadBossConferme();
            else loadEmployeeShifts();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'assenze_globali' }, () => {
            if (isBossMode) loadBossAssenze();
            else loadEmployeeAbsences();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'turni_salvati' }, () => {
            if (isBossMode) loadBossConferme();
            else loadEmployeeShifts();
        })
        .subscribe();
}

async function checkPushStatus() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        const btn = document.getElementById('push-btn');
        const status = document.getElementById('push-status');
        if (sub && Notification.permission === 'granted' && btn && status) {
            btn.textContent = 'Notifiche Attive ✓';
            btn.style.background = '#10b981';
            btn.disabled = true;
            status.textContent = 'Questo telefono riceverà gli avvisi.';
            status.style.display = 'block';
            status.style.color = '#10b981';
        }
    } catch (_) {}
}

async function maybeShowPushPrompt() {
    const modal = document.getElementById('push-prompt-modal');
    if (!modal || !currentProfile) return;
    if (sessionStorage.getItem('boschetto_push_dismissed') === '1') return;

    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !window.MSStream;
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    const iosGuide = document.getElementById('push-prompt-ios-guide');
    const enableBtn = document.getElementById('push-prompt-enable-btn');
    const laterBtn = document.getElementById('push-prompt-later-btn');
    document.getElementById('push-prompt-feedback').style.display = 'none';

    if (isIOS && !isStandalone) {
        iosGuide.style.display = 'block';
        enableBtn.style.display = 'none';
        laterBtn.textContent = 'Ho capito';
        modal.style.display = 'flex';
        return;
    }

    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    if ('Notification' in window && Notification.permission === 'denied') return;
    if ('Notification' in window && Notification.permission === 'granted') {
        try {
            const reg = await navigator.serviceWorker.ready;
            const sub = await reg.pushManager.getSubscription();
            if (sub) return;
        } catch (_) {}
    }

    iosGuide.style.display = 'none';
    enableBtn.style.display = 'block';
    laterBtn.textContent = 'Più tardi';
    modal.style.display = 'flex';
}

async function handleSubscribePush() {
    const btn = document.getElementById('push-btn');
    const status = document.getElementById('push-status');
    if (btn) { btn.disabled = true; btn.textContent = 'Attivazione...'; }
    if (status) { status.style.display = 'block'; status.style.color = '#64748b'; status.textContent = 'Richiesta permessi...'; }

    try {
        const target = isBossMode ? 'ADMIN' : currentProfile.name;
        await window.BoschettoNotifications.subscribePush(supabaseClient, target);
        if (btn) { btn.textContent = 'Notifiche Attive ✓'; btn.style.background = '#10b981'; }
        if (status) { status.style.color = '#10b981'; status.textContent = 'Notifiche attivate su questo telefono!'; }
        return true;
    } catch (err) {
        console.error(err);
        if (btn) { btn.disabled = false; btn.textContent = 'Riprova'; btn.style.background = '#ef4444'; }
        if (status) { status.style.color = '#ef4444'; status.textContent = err.message || 'Devi consentire le notifiche.'; }
        return false;
    }
}
