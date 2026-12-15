import { useEffect, useState } from 'react';
import {
  APK_DOWNLOAD_URL,
  APP_STORE_URL,
  APP_VERSION,
  RELEASES_URL,
} from '../data/websiteContent';

export interface LiveReleaseEntry {
  tag: string;
  name: string;
  publishedAt: string | null;
  releaseUrl: string;
  apkUrl: string | null;
  apkSizeBytes: number | null;
  notes: string;
}

export interface LiveReleasesData {
  appStoreVersion: string;
  appStoreUrl: string;
  appStoreRating: number | null;
  appStoreRatingCount: number;
  latestApkVersion: string;
  latestApkUrl: string;
  latestApkSizeMb: number | null;
  latestPublishedAt: string | null;
  latestReleaseUrl: string;
  latestNotes: string;
  recentReleases: LiveReleaseEntry[];
  loaded: boolean;
}

const DEFAULT_DATA: LiveReleasesData = {
  appStoreVersion: APP_VERSION,
  appStoreUrl: APP_STORE_URL,
  appStoreRating: null,
  appStoreRatingCount: 0,
  latestApkVersion: APP_VERSION,
  latestApkUrl: APK_DOWNLOAD_URL,
  latestApkSizeMb: null,
  latestPublishedAt: null,
  latestReleaseUrl: RELEASES_URL,
  latestNotes: '',
  recentReleases: [],
  loaded: false,
};

let cachedReleases: LiveReleasesData | null = null;

export function useLiveReleases(): LiveReleasesData {
  const [data, setData] = useState<LiveReleasesData>(cachedReleases || DEFAULT_DATA);

  useEffect(() => {
    if (cachedReleases) return;
    let cancelled = false;
    fetch('/api/releases')
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled || !json?.ok) return;
        const resolved: LiveReleasesData = {
          appStoreVersion: json.appStore?.version || APP_VERSION,
          appStoreUrl: json.appStore?.url || APP_STORE_URL,
          appStoreRating:
            typeof json.appStore?.rating === 'number' ? json.appStore.rating : null,
          appStoreRatingCount: Number(json.appStore?.ratingCount || 0),
          latestApkVersion: json.latest?.tag || APP_VERSION,
          latestApkUrl: json.latest?.apkUrl || APK_DOWNLOAD_URL,
          latestApkSizeMb:
            typeof json.latest?.apkSizeMb === 'number' ? json.latest.apkSizeMb : null,
          latestPublishedAt: json.latest?.publishedAt || null,
          latestReleaseUrl: json.latest?.releaseUrl || RELEASES_URL,
          latestNotes: json.latest?.notes || '',
          recentReleases: Array.isArray(json.recentReleases) ? json.recentReleases : [],
          loaded: true,
        };
        cachedReleases = resolved;
        setData(resolved);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  return data;
}
