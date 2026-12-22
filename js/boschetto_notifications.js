// Modulo Notifiche & Web Push per Albergo Boschetto (Supabase Cloud + Relay Push su Oracle)
(function (global) {
    const PUBLIC_VAPID_KEY = 'BLAvFrPhZKkFEPt_3FAdMcPFB8aCYoF1TiJ354yaVzVuxHOcq_g6IHECTONm4j4fOBiLX4pwKy1ObLjKAjcYQE4';
    const PUSH_RELAY_URL = 'https://api.158.180.239.147.sslip.io/functions/v1/send-push';

    function urlBase64ToUint8Array(base64String) {
        const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
        const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
        const rawData = window.atob(base64);
        const outputArray = new Uint8Array(rawData.length);
        for (let i = 0; i < rawData.length; ++i) {
            outputArray[i] = rawData.charCodeAt(i);
        }
        return outputArray;
    }

    async function sendWebPush(subscriptions, { title, body, url = './app.html', tag }) {
        if (!subscriptions || subscriptions.length === 0) return { sent: 0 };

        const seen = new Set();
        const validSubs = [];
        for (const item of subscriptions) {
            const sub = item && (item.subscription || item);
            if (sub && sub.endpoint && !seen.has(sub.endpoint)) {
                seen.add(sub.endpoint);
                validSubs.push(sub);
            }
        }
        if (validSubs.length === 0) return { sent: 0 };

        try {
            const res = await fetch(PUSH_RELAY_URL, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    subscriptions: validSubs,
                    title,
                    body,
                    url,
                    tag: tag || 'boschetto-' + Date.now()
                })
            });
            if (!res.ok) return { sent: 0 };
            return await res.json();
        } catch (err) {
            console.warn('Errore invio Web Push:', err);
            return { sent: 0 };
        }
    }

    async function triggerLocalOSNotification(title, body, url = './app.html') {
        if (typeof window === 'undefined' || !('Notification' in window)) return;
        if (Notification.permission !== 'granted') return;

        try {
            if ('serviceWorker' in navigator) {
                const reg = await navigator.serviceWorker.getRegistration();
                if (reg && reg.showNotification) {
                    await reg.showNotification(title, {
                        body,
                        icon: './assets/icons/icon-192.png',
                        badge: './assets/icons/icon-192.png',
                        vibrate: [150, 75, 150],
                        data: { url }
                    });
                    return;
                }
            }
            new Notification(title, { body });
        } catch (e) {
            console.warn('Notifica locale non disponibile:', e);
        }
    }

    async function subscribePush(supabaseClient, nomeDestinatario) {
        if (!supabaseClient || !nomeDestinatario) throw new Error('Dati mancanti');
        if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
            throw new Error('Browser non supportato. Su iPhone aggiungi prima l\'app alla schermata Home.');
        }

        if ('Notification' in window && Notification.permission === 'default') {
            const perm = await Notification.requestPermission();
            if (perm !== 'granted') throw new Error('Permesso notifiche negato.');
        } else if ('Notification' in window && Notification.permission === 'denied') {
            throw new Error('Notifiche bloccate nelle impostazioni del telefono.');
        }

        await navigator.serviceWorker.register('./sw.js');
        const registration = await navigator.serviceWorker.ready;

        let subscription = await registration.pushManager.getSubscription();
        if (!subscription) {
            subscription = await registration.pushManager.subscribe({
                userVisibleOnly: true,
                applicationServerKey: urlBase64ToUint8Array(PUBLIC_VAPID_KEY)
            });
        }

        const { error } = await supabaseClient
            .from('push_subscriptions')
            .insert([{
                nome_dipendente: String(nomeDestinatario),
                subscription
            }]);

        if (error) throw error;
        return subscription;
    }

    async function notifyEmployees(supabaseClient, {
        destinatario = 'TUTTI',
        titolo,
        messaggio,
        tipo = 'info',
        url = './app.html'
    }) {
        if (!supabaseClient) return;
        try {
            await supabaseClient.from('notifiche').insert([{
                destinatario,
                titolo,
                messaggio,
                tipo,
                letto: false
            }]);

            let query = supabaseClient.from('push_subscriptions').select('subscription, nome_dipendente');
            if (destinatario === 'TUTTI') {
                query = query.neq('nome_dipendente', 'ADMIN');
            } else {
                query = query.eq('nome_dipendente', destinatario);
            }

            const { data: subs } = await query;
            if (subs && subs.length > 0) {
                await sendWebPush(subs, { title: titolo, body: messaggio, url });
            }
        } catch (err) {
            console.warn('Errore notifyEmployees:', err);
        }
    }

    async function notifyAdmin(supabaseClient, {
        titolo,
        messaggio,
        tipo = 'info',
        url = './app.html'
    }) {
        if (!supabaseClient) return;
        try {
            await supabaseClient.from('notifiche').insert([{
                destinatario: 'ADMIN',
                titolo,
                messaggio,
                tipo,
                letto: false
            }]);

            const { data: subs, error: rpcErr } = await supabaseClient.rpc('get_admin_push_subscriptions');
            if (!rpcErr && Array.isArray(subs) && subs.length > 0) {
                await sendWebPush(subs, { title: titolo, body: messaggio, url });
            }
        } catch (err) {
            console.warn('Errore notifyAdmin:', err);
        }
    }

    global.BoschettoNotifications = {
        PUBLIC_VAPID_KEY,
        PUSH_RELAY_URL,
        urlBase64ToUint8Array,
        sendWebPush,
        triggerLocalOSNotification,
        subscribePush,
        notifyEmployees,
        notifyAdmin
    };
})(typeof window !== 'undefined' ? window : this);
