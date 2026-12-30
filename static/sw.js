// Copyright 2026 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

'use strict';

const CACHE_NAME = 'spindle-shell-v1';
const PRECACHE_ASSETS = [
  './',
  'manifest.webmanifest',
  'favicon.svg',
  'icon-192.png',
  'icon-512.png',
];

/**
 * Returns true only for static public hosts (such as GitHub Pages) where
 * network-first offline app-shell caching is safe and will not interfere
 * with backend APIs or SSO redirects.
 * @return {boolean}
 */
function shouldCacheAppShellOffline() {
  const host = ((self.location && self.location.hostname) || '').toLowerCase();
  return host.endsWith('.github.io');
}

/**
 * Precaches the app shell and PWA metadata assets during service worker
 * installation so a first-visit install can launch offline immediately.
 * @return {!Promise<void>}
 */
function precacheAppShell() {
  const scopeUrl = (self.registration && self.registration.scope) ||
      (self.location && self.location.href);
  if (!scopeUrl) return Promise.resolve();
  return caches.open(CACHE_NAME)
      .then((cache) => Promise.all(PRECACHE_ASSETS.map((asset) => {
        const assetUrl = new URL(asset, scopeUrl).href;
        return fetch(assetUrl)
            .then((resp) => {
              if (resp && resp.ok && resp.type === 'basic' &&
                  !resp.redirected) {
                return cache.put(assetUrl, resp);
              }
            })
            .catch(() => {});
      })))
      .then(() => {})
      .catch(() => {});
}

self.addEventListener('install', (event) => {
  if (shouldCacheAppShellOffline()) {
    event.waitUntil(precacheAppShell().then(() => self.skipWaiting()));
    return;
  }
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
      caches.keys()
          .then(
              (keys) => Promise.all(
                  keys.filter((k) => k !== CACHE_NAME)
                      .map((k) => caches.delete(k))))
          .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  if (!shouldCacheAppShellOffline()) return;
  const req = event.request;
  if (!req || req.method !== 'GET') return;
  if (req.headers &&
      (req.headers.has('range') || req.headers.has('authorization'))) {
    return;
  }
  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }
  if (url.origin !== self.location.origin) return;

  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath)) return;
  const relPath = url.pathname.slice(scopePath.length);
  const isShellAsset = req.mode === 'navigate' || relPath === '' ||
      relPath === 'index.html' || relPath === 'manifest.webmanifest' ||
      relPath === 'favicon.svg' || relPath === 'icon-192.png' ||
      relPath === 'icon-512.png';
  if (!isShellAsset) return;

  // Network-first: always serve the latest release when online, and fall back
  // to the cached app shell when launching the installed PWA offline.
  event.respondWith(
      fetch(req)
          .then((resp) => {
            if (resp && resp.ok && resp.type === 'basic' && !resp.redirected) {
              const cacheKey =
                  req.mode === 'navigate' ? self.registration.scope : req;
              const copy = resp.clone();
              caches.open(CACHE_NAME)
                  .then((cache) => cache.put(cacheKey, copy))
                  .catch(() => {});
            }
            return resp;
          })
          .catch(() => {
            const cacheKey =
                req.mode === 'navigate' ? self.registration.scope : req;
            return caches.match(cacheKey).then((cached) => {
              if (cached) return cached;
              return new Response('Offline', {
                status: 503,
                statusText: 'Offline',
              });
            });
          }));
});
