/* Device credentials are forwarded only to this GUI's own API. */
(() => {
    if (window.bachDeviceFetchInstalled) return;
    window.bachDeviceFetchInstalled = true;
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input, options = {}) => {
        const target = new URL(input instanceof Request ? input.url : input, location.href);
        if (target.origin !== location.origin || !target.pathname.startsWith('/api/')) {
            return originalFetch(input, options);
        }
        const headers = new Headers(options.headers ?? (input instanceof Request ? input.headers : undefined));
        if (!headers.has('Authorization')) {
            try {
                const token = localStorage.getItem('bach_device_token');
                if (token) headers.set('Authorization', `Bearer ${token}`);
            } catch (_) { /* Storage may be disabled; the API still fails closed. */ }
        }
        const response = await originalFetch(input, {...options, headers});
        const sessionAuth = response.headers?.get?.('X-GUI-Auth-Mode') === 'session';
        if ((response.status === 401 || response.status === 403 && !sessionAuth && !headers.has('X-BACH-Result-Operator')) &&
                document.body && !document.getElementById('bach-device-login-needed')) {
            const notice = document.createElement('p');
            notice.id = 'bach-device-login-needed';
            notice.setAttribute('role', 'alert');
            const link = document.createElement('a');
            link.href = sessionAuth ? '/login' : '/token-dashboard';
            link.textContent = sessionAuth ? 'Anmelden' : 'Gerät anmelden';
            notice.append(sessionAuth ? 'Melde dich an, um auf deinen Arbeitsbereich zuzugreifen. '
                : 'Melde dieses Gerät an, um deinen Arbeitsbereich zu öffnen. ', link);
            const region = document.getElementById('workspace-notices') || document.body;
            region.prepend(notice);
        }
        return response;
    };
})();
