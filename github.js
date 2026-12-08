/* Compass: GitHub Contents API client, shared in spirit with Spoon's copy:
   same auth model, same error kinds, same 304 handling. Spoon's has named
   data paths and a listDir the Compass one does not need. If a bug is
   found in the shared part, fix it in both.

   No app logic. Typed get / put against one private repo. The app pushes the
   token in with github.setToken(); nothing here reads localStorage or the
   store. Errors are plain Error objects with a `.gh` kind:

     offline | unauthorized | notFound | conflict | rateLimited | http

   rateLimited carries `.resetAt` (epoch ms). notModified is not an error:
   getFile returns { notModified: true } on a 304.
*/
"use strict";

/* how long one request may take before it counts as offline */
export const REQUEST_MS = 15000;

/* Exported: both apps are ES-module apps. */
export const github = {
  config: {
    owner: "DarkpizzAi",
    repo: "kave-hub",
    branch: "main",
    // Data paths live with the code that uses them (js/sync.js pathFor):
    // calendar/data/compass/events-<year>.json in kave-hub.
  },
};

(() => {
  const API = "https://api.github.com";
  let token = "";

  github.setToken = (t) => { token = (t || "").trim(); };

  /* ---- base64 <-> UTF-8 (the API wraps its base64 at 60 cols) ---- */
  function b64encode(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    }
    return btoa(bin);
  }
  function b64decode(b64) {
    const bin = atob((b64 || "").replace(/\s/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  github._b64 = { encode: b64encode, decode: b64decode }; // exposed for tests

  function ghError(kind, extra) {
    const e = new Error((extra && extra.message) || kind);
    e.gh = kind;
    if (extra) Object.assign(e, extra);
    return e;
  }

  function contentsUrl(path, withRef) {
    const c = github.config;
    const base = `${API}/repos/${c.owner}/${c.repo}/contents/${path}`;
    return withRef ? `${base}?ref=${encodeURIComponent(c.branch)}` : base;
  }

  async function request(method, url, body, etag, accept) {
    if (!token) throw ghError("unauthorized", { message: "no token set" });
    const headers = {
      Authorization: "Bearer " + token,
      Accept: accept || "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    };
    if (etag) headers["If-None-Match"] = etag;
    if (body) headers["Content-Type"] = "application/json";

    /* A time limit (08/12/2026). On a plane's or a café's Wi-Fi the phone is
       "online" but nothing comes back, and a fetch with no limit just hangs:
       the sync never ends and never says offline. Past REQUEST_MS it counts
       as offline. A write cut off this way may still have landed; the next
       flush reads the file again first, so it is merged, not doubled. */
    const ctl = typeof AbortController === "function" ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), REQUEST_MS) : 0;
    let res;
    try {
      res = await fetch(url, {
        method,
        headers,
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
        signal: ctl ? ctl.signal : undefined,
      });
    } catch (e) {
      throw ghError("offline", { cause: e });
    } finally {
      clearTimeout(timer);
    }

    if (res.status === 304 || res.ok) return res;

    if (res.status === 401) throw ghError("unauthorized", { status: 401 });
    if (res.status === 404) throw ghError("notFound", { status: 404 });
    if (res.status === 409) throw ghError("conflict", { status: 409 });
    if (res.status === 403 || res.status === 429) {
      const remaining = res.headers.get("X-RateLimit-Remaining");
      const retryAfter = Number(res.headers.get("Retry-After"));
      const reset = Number(res.headers.get("X-RateLimit-Reset")) * 1000;
      if (remaining === "0" || retryAfter > 0 || res.status === 429) {
        throw ghError("rateLimited", {
          status: res.status,
          resetAt: retryAfter > 0
            ? Date.now() + retryAfter * 1000
            : (reset || Date.now() + 60000),
        });
      }
      // 403 with rate limit left = a permission / SSO problem, not throttling
      throw ghError("unauthorized", { status: 403 });
    }

    let message = "";
    try { message = (await res.json()).message; } catch (e) { /* no body */ }
    throw ghError("http", { status: res.status, message: message || ("HTTP " + res.status) });
  }

  /* ---- public ---- */

  // { json, sha, etag } on 200, { notModified: true } on 304
  github.getFile = async (path, opts) => {
    const res = await request("GET", contentsUrl(path, true), null, opts && opts.etag);
    if (res.status === 304) return { notModified: true };
    const body = await res.json();
    return {
      json: JSON.parse(b64decode(body.content)),
      sha: body.sha,
      etag: res.headers.get("ETag") || null,
    };
  };

  // The file's bytes as a Blob (tickets: PDFs and images, not JSON). The raw
  // media type makes the Contents API return the content itself; same
  // errors as getFile.
  github.getRaw = async (path) => {
    const res = await request("GET", contentsUrl(path, true), null, null, "application/vnd.github.raw");
    return res.blob();
  };

  // value is committed as JSON.stringify(value, null, 1) + "\n" (matches the
  // seed tooling, so the app's commits diff cleanly). Returns { sha, commit }.
  github.putFile = async (path, value, sha, message) => {
    const payload = {
      message: message || ("update " + path),
      content: b64encode(JSON.stringify(value, null, 1) + "\n"),
      branch: github.config.branch,
    };
    if (sha) payload.sha = sha;
    const res = await request("PUT", contentsUrl(path, false), payload);
    const out = await res.json();
    return { sha: out.content && out.content.sha, commit: out.commit && out.commit.sha };
  };
})();
