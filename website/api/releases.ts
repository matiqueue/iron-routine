const GITHUB_RELEASES_API =
  'https://api.github.com/repos/matiqueue/iron-routine/releases?per_page=5';
const APP_STORE_ID = '6837838394';
const FALLBACK_APK_URL =
  'https://github.com/matiqueue/iron-routine/releases/latest/download/IronRoutine.apk';
const FALLBACK_APP_STORE_URL = `https://apps.apple.com/app/id${APP_STORE_ID}`;

interface ReleaseSummary {
  tag: string;
  name: string;
  publishedAt: string | null;
  releaseUrl: string;
  apkUrl: string | null;
  apkSizeBytes: number | null;
  aabUrl: string | null;
  notes: string;
}

export default {
  async fetch(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204 });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response(JSON.stringify({ ok: false, error: 'Method Not Allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const ghHeaders: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'iron-routine-web',
    };
    if (process.env.GITHUB_TOKEN) {
      ghHeaders.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }

    const [ghRes, plRes, usRes] = await Promise.all([
      fetch(GITHUB_RELEASES_API, { headers: ghHeaders })
        .then((r) => (r.ok ? r.json() : []))
        .catch(() => []),
      fetch(`https://itunes.apple.com/lookup?id=${APP_STORE_ID}&country=pl`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`https://itunes.apple.com/lookup?id=${APP_STORE_ID}&country=us`)
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]);

    const releasesRaw = Array.isArray(ghRes) ? ghRes : [];
    const recentReleases: ReleaseSummary[] = releasesRaw
      .filter((r: any) => r && !r.draft)
      .slice(0, 5)
      .map((r: any) => {
        const assets = Array.isArray(r.assets) ? r.assets : [];
        const apkAsset =
          assets.find((a: any) => a?.name === 'IronRoutine.apk') ||
          assets.find((a: any) => typeof a?.name === 'string' && a.name.endsWith('.apk'));
        const aabAsset = assets.find(
          (a: any) => typeof a?.name === 'string' && a.name.endsWith('.aab')
        );
        return {
          tag: String(r.tag_name || ''),
          name: String(r.name || r.tag_name || ''),
          publishedAt: r.published_at ? String(r.published_at) : null,
          releaseUrl: String(
            r.html_url || 'https://github.com/matiqueue/iron-routine/releases'
          ),
          apkUrl: apkAsset?.browser_download_url
            ? String(apkAsset.browser_download_url)
            : null,
          apkSizeBytes:
            typeof apkAsset?.size === 'number' ? apkAsset.size : null,
          aabUrl: aabAsset?.browser_download_url
            ? String(aabAsset.browser_download_url)
            : null,
          notes: String(r.body || '').trim().slice(0, 2000),
        };
      });

    const latestGh = recentReleases[0] || null;
    const plApp = plRes?.results?.[0] || null;
    const usApp = usRes?.results?.[0] || null;
    const activeApp = plApp || usApp;

    const payload = {
      ok: true,
      latest: {
        tag: latestGh?.tag || null,
        publishedAt: latestGh?.publishedAt || null,
        apkUrl: latestGh?.apkUrl || FALLBACK_APK_URL,
        apkSizeMb: latestGh?.apkSizeBytes
          ? Math.round((latestGh.apkSizeBytes / (1024 * 1024)) * 10) / 10
          : null,
        aabUrl: latestGh?.aabUrl || null,
        releaseUrl:
          latestGh?.releaseUrl ||
          'https://github.com/matiqueue/iron-routine/releases',
        notes: latestGh?.notes || '',
      },
      appStore: {
        version: activeApp?.version ? `v${activeApp.version}` : null,
        url: FALLBACK_APP_STORE_URL,
        rating:
          typeof activeApp?.averageUserRating === 'number'
            ? Math.round(activeApp.averageUserRating * 10) / 10
            : null,
        ratingCount:
          typeof activeApp?.userRatingCount === 'number'
            ? activeApp.userRatingCount
            : 0,
        liveInPoland: Boolean(plApp),
      },
      recentReleases,
      fetchedAt: new Date().toISOString(),
    };

    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
      },
    });
  },
};
