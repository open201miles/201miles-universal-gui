/* Device credentials are forwarded only to this GUI's own API. */
(() => {
    if (window.bachDeviceFetchInstalled) return;
    window.bachDeviceFetchInstalled = true;
    const originalFetch = window.fetch.bind(window);
    // A rendered page belongs to one device. An open draft must never follow
    // credentials changed by another tab, even before its storage event arrives.
    const readCredential = () => {
        try { return localStorage.getItem('bach_device_token') || null; }
        catch (_) { return null; }
    };
    // A device challenge can precede both the header and the host response.
    function englishNotice() {
        const page = document.documentElement;
        if (page?.dataset?.workspaceHost === 'shared') return false;
        // The notice exists in German and English. Every language but German gets the English one.
        const other = code => /^(?!de(?:[-_]|$))[a-z]{2,3}(?:[-_]|$)/i.test(code?.trim() ?? '');
        if (window.bachI18n) return other(page?.lang);
        try {
            const saved = localStorage.getItem('bach-lang');
            if (saved) return other(saved);
        } catch { /* Use the browser language when storage is blocked. */ }
        // The markup always says lang="de". Same rule as browserLocale() in i18n.mjs.
        const known = ['de', 'en', 'es', 'fr', 'zh', 'ja', 'ru', 'ar', 'pt', 'hi'];
        const wanted = globalThis.navigator?.languages;
        if (!wanted?.length) return other(page?.lang);
        return wanted.map(code => code.toLowerCase().split(/[-_]/)[0]).find(code => known.includes(code)) !== 'de';
    }
    const openedWith = readCredential();
    let closed = false;
    function closeWorkspace(expired = false) {
        if (closed) return;
        closed = true;
        const showNotice = () => {
            const main = document.createElement('main');
            main.className = 'container';
            main.id = 'main-content';
            const notice = document.createElement('p');
            notice.id = 'bach-device-login-needed';
            notice.setAttribute('role', 'alert');
            const link = document.createElement('a');
            link.href = expired ? '/token-dashboard' : '/';
            const en = englishNotice();
            link.textContent = en ? (expired ? 'Sign in on this device' : 'Go to home') : (expired ? 'Gerät anmelden' : 'Zur Startseite');
            notice.append(en ? (expired ? 'Your device sign-in has expired. ' : 'Your device sign-in has changed. ')
                : (expired ? 'Die Geräteanmeldung ist abgelaufen. ' : 'Die Geräteanmeldung hat sich geändert. '), link);
            main.append(notice);
            document.title = en ? (expired ? 'Sign-in expired' : 'Sign-in changed')
                : (expired ? 'Anmeldung abgelaufen' : 'Anmeldung geändert');
            document.body.replaceChildren(main);
            link.focus();
        };
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', showNotice, {once: true});
        } else {
            showNotice();
        }
    }
    function stillCurrent() {
        if (!closed && readCredential() !== openedWith) closeWorkspace();
        return !closed;
    }
    window.addEventListener?.('storage', (event) => {
        if (event.key === 'bach_device_token' || event.key === null) stillCurrent();
    });
    window.addEventListener?.('pageshow', stillCurrent);
    document.addEventListener?.('visibilitychange', stillCurrent);

    window.fetch = async (input, options = {}) => {
        const target = new URL(input instanceof Request ? input.url : input, location.href);
        if (target.origin !== location.origin || !target.pathname.startsWith('/api/')) {
            return originalFetch(input, options);
        }
        if (!stillCurrent()) throw new Error('device_session_changed');
        const headers = new Headers(options.headers ?? (input instanceof Request ? input.headers : undefined));
        if (openedWith && !headers.has('Authorization')) headers.set('Authorization', `Bearer ${openedWith}`);
        const response = await originalFetch(input, {...options, headers});
        if (!stillCurrent()) throw new Error('device_session_changed');
        const authMode = response.headers?.get?.('X-GUI-Auth-Mode');
        if (response.status === 401 && authMode === 'device' && openedWith &&
                headers.get('Authorization') === `Bearer ${openedWith}`) {
            closeWorkspace(true);
            return response;
        }
        const sessionAuth = authMode === 'session';
        if ((response.status === 401 || response.status === 403 && !sessionAuth && !headers.has('X-BACH-Result-Operator')) &&
                document.body && !document.getElementById('bach-device-login-needed')) {
            const notice = document.createElement('p');
            notice.id = 'bach-device-login-needed';
            notice.setAttribute('role', 'alert');
            const link = document.createElement('a');
            link.href = sessionAuth ? '/login' : '/token-dashboard';
            const en = englishNotice();
            link.textContent = en ? (sessionAuth ? 'Sign in' : 'Sign in on this device') : (sessionAuth ? 'Anmelden' : 'Gerät anmelden');
            notice.append(en
                ? (sessionAuth ? 'Sign in to access your workspace. ' : 'Sign in on this device to open your workspace. ')
                : (sessionAuth ? 'Melde dich an, um auf deinen Arbeitsbereich zuzugreifen. '
                    : 'Melde dieses Gerät an, um deinen Arbeitsbereich zu öffnen. '), link);
            const region = document.getElementById('workspace-notices') || document.body;
            region.prepend(notice);
        }
        return response;
    };
})();
