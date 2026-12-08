// Canti Bot para Vercel. Use middleware.js ou, no Next.js 16+, proxy.js.
const SITE_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const LOOKUP_TIMEOUT_MS = 1500;
const EVENT_TIMEOUT_MS = 900;
const BOT_MATCHERS = [
    ['meta-link-preview', /\b(?:facebookexternalhit|facebot|facebookbot)\b/i],
    ['meta-external-agent', /\bmeta-externalagent\b/i],
    ['meta-external-fetcher', /\bmeta-externalfetcher\b/i],
    ['meta-webindexer', /\bmeta-webindexer\b/i],
    ['meta-external-ads', /\bmeta-externalads\b/i],
    ['google-inspection-tool', /\bGoogle-InspectionTool\b/i],
    ['google-other', /\bGoogleOther\b/i],
    ['googlebot', /\bGooglebot\b/i],
    ['bingbot', /\bbingbot\b/i],
    ['duckduckbot', /\bDuckDuckBot\b/i],
    ['baiduspider', /\bBaiduspider\b/i],
    ['yandexbot', /\bYandexBot\b/i],
    ['applebot', /\bApplebot\b/i],
    ['slurp', /\bSlurp\b/i],
    ['twitterbot', /\bTwitterbot\b/i],
    ['linkedinbot', /\bLinkedInBot\b/i],
    ['discordbot', /\bDiscordbot\b/i],
    ['slackbot', /\bSlackbot\b/i],
    ['telegrambot', /\bTelegramBot\b/i],
    ['skypeuripreview', /\bSkypeUriPreview\b/i],
];

function identifyBot(userAgent) {
    return BOT_MATCHERS.find(([, pattern]) => pattern.test(userAgent))?.[0] || null;
}

function validHttpsUrl(value) {
    if (typeof value !== 'string' || value.length > 2048) return null;
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password ? url : null;
    } catch (error) {
        return null;
    }
}

function eventPath(request) {
    try { return new URL(request.url).pathname.slice(0, 300) || '/'; }
    catch (error) { return '/'; }
}

function scheduleEvent(options, configUrl, eventToken, event) {
    if (typeof eventToken !== 'string' || eventToken.length < 32) return Promise.resolve();
    const url = new URL('/api/bot-events', configUrl.origin);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), EVENT_TIMEOUT_MS);
    const task = fetch(url.href, {
        method: 'POST',
        headers: { authorization: `Bearer ${eventToken}`, 'content-type': 'application/json' },
        body: JSON.stringify(event),
        signal: controller.signal,
    }).then(() => {}).catch(() => {}).finally(() => clearTimeout(timer));

    if (typeof options.waitUntil === 'function') {
        try {
            options.waitUntil(task);
            return Promise.resolve();
        } catch (error) {
            // Fall back to waiting for the best-effort write if the runtime rejected waitUntil.
        }
    }
    return task;
}

/**
 * Apply the central rule to a known search or Meta link-preview crawler.
 * Return a Response when the request should be handled here, otherwise null.
 */
async function handleSearchBot(request, options = {}) {
    const siteId = options.siteId;
    const configUrl = validHttpsUrl(options.configUrl);
    const userAgent = request.headers.get('user-agent') || '';
    const bot = options.countryOnly ? null : identifyBot(userAgent);
    const country = request.headers.get('x-vercel-ip-country')?.toUpperCase();
    const fallback = options.defaultBlockedCountries || [];
    const countryBlock = () => new Response('404: NOT_FOUND', {
        status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    });
    if (typeof siteId !== 'string' || !SITE_ID_RE.test(siteId) || !configUrl) {
        return country && fallback.includes(country) ? countryBlock() : null;
    }
    const navigation = !options.countryOnly && request.method === 'GET' && (request.headers.get('sec-fetch-dest') === 'document'
        || (!request.headers.has('sec-fetch-dest') && (request.headers.get('accept') || '').includes('text/html')));
    if (!bot && !country && !navigation) return null;
    const finish = async (countries) => {
        const blocked = country && countries.includes(country);
        if (navigation && !bot) {
            await scheduleEvent(options, configUrl, options.eventToken, {
                siteId, type: 'navigation', result: blocked ? 'country_blocked' : 'allowed',
            });
        }
        return blocked ? countryBlock() : null;
    };

    const eventBase = {
        siteId,
        bot,
        method: request.method,
        path: eventPath(request),
    };

    let timer;
    try {
        configUrl.searchParams.set('id', siteId);
        const controller = new AbortController();
        timer = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS);
        const response = await fetch(configUrl.href, { method: 'GET', signal: controller.signal });
        if (!response.ok) {
            if (!bot) return await finish(fallback);
            await scheduleEvent(options, configUrl, options.eventToken, {
                ...eventBase, action: 'allow', result: 'configuration_unavailable', ruleEnabled: false, status: null,
            });
            return null;
        }

        const config = await response.json();
        const countries = Array.isArray(config?.blockedCountries) ? config.blockedCountries : fallback;
        if (!bot) return await finish(countries);
        if (!config || typeof config !== 'object' || Array.isArray(config) || typeof config.enabled !== 'boolean') {
            await scheduleEvent(options, configUrl, options.eventToken, {
                ...eventBase, action: 'allow', result: 'invalid_configuration', ruleEnabled: false, status: null,
            });
            return null;
        }
        if (config.enabled !== true || config.action === 'allow') {
            await scheduleEvent(options, configUrl, options.eventToken, {
                ...eventBase, action: 'allow', result: 'allowed', ruleEnabled: config.enabled === true, status: null,
            });
            return await finish(countries);
        }
        if (config.action === 'block') {
            await scheduleEvent(options, configUrl, options.eventToken, {
                ...eventBase, action: 'block', result: 'blocked', ruleEnabled: true, status: 404,
            });
            return new Response('Not found', {
                status: 404,
                headers: { 'content-type': 'text/plain; charset=utf-8', 'x-robots-tag': 'noindex' },
            });
        }
        if (config.action !== 'redirect') {
            await scheduleEvent(options, configUrl, options.eventToken, {
                ...eventBase, action: 'allow', result: 'invalid_configuration', ruleEnabled: true, status: null,
            });
            return null;
        }

        const destination = validHttpsUrl(config.targetUrl);
        if (!destination) {
            await scheduleEvent(options, configUrl, options.eventToken, {
                ...eventBase, action: 'allow', result: 'invalid_configuration', ruleEnabled: true, status: null,
            });
            return null;
        }
        const current = new URL(request.url);
        if (destination.origin === current.origin && destination.pathname === current.pathname) {
            await scheduleEvent(options, configUrl, options.eventToken, {
                ...eventBase, action: 'redirect', result: 'redirect_loop', ruleEnabled: true, status: null,
            });
            return null;
        }
        await scheduleEvent(options, configUrl, options.eventToken, {
            ...eventBase, action: 'redirect', result: 'redirected', ruleEnabled: true, status: 302,
        });
        return new Response(null, { status: 302, headers: { location: destination.href, 'cache-control': 'no-store' } });
    } catch (error) {
        if (!bot) return await finish(fallback);
        // A temporary control panel outage must not take the consumer site offline.
        await scheduleEvent(options, configUrl, options.eventToken, {
            ...eventBase, action: 'allow', result: 'configuration_unavailable', ruleEnabled: false, status: null,
        });
        return null;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

export default async function cantibot(request) {
    return (await handleSearchBot(request, {
        siteId: process.env.BOT_CONTROL_SITE_ID,
        configUrl: process.env.BOT_CONTROL_URL,
        eventToken: process.env.BOT_CONTROL_EVENT_TOKEN,
        countryOnly: new URL(request.url).pathname.startsWith('/api/'),
    })) ?? undefined;
}
