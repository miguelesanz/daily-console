// Vercel function: reads one calendar subscription link for a signed-in user
// and returns its events for a date range. Browsers can't read iCloud links
// directly (CORS), so the planner asks this function instead.
//
// POST /api/ics  { url, from: "YYYY-MM-DD", to: "YYYY-MM-DD", name? }
// Header: Authorization: Bearer <Supabase access token>
//
// The link itself is private (anyone with it can read the calendar): it is
// never logged and never stored here.
import dns from "node:dns/promises";
import net from "node:net";
import { parseIcs } from "../lib/ics-core.js";

const SUPABASE_URL = process.env.SUPABASE_URL || "https://ppramgedhqtydehpybyf.supabase.co";
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || "sb_publishable_tQCq8EVODGALLqyoL1chNA_ydFGUCDi";
const MAX_BYTES = 5 * 1024 * 1024;
const TIMEOUT_MS = 10000;
const CACHE_MS = 15 * 60 * 1000;
const cache = new Map(); // url -> { at, text } (lives only while this function stays warm)

function send(res, status, body) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "authorization, content-type");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Cache-Control", "no-store");
  res.status(status).json(body);
}

async function signedIn(req) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : "";
  if (!token) return false;
  try {
    const r = await fetch(SUPABASE_URL + "/auth/v1/user", { headers: { apikey: SUPABASE_KEY, Authorization: "Bearer " + token } });
    return r.ok;
  } catch (e) { return false; }
}

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const v = ip.toLowerCase();
  return v === "::1" || v === "::" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe80") || v.startsWith("::ffff:");
}

async function safeUrl(raw) {
  let s = String(raw || "").trim();
  if (/^webcals?:\/\//i.test(s)) s = s.replace(/^webcals?:\/\//i, "https://");
  let u;
  try { u = new URL(s); } catch (e) { return null; }
  if (u.protocol !== "https:" || u.username || u.password || (u.port && u.port !== "443")) return null;
  const host = u.hostname;
  if (net.isIP(host) || /^(localhost|.*\.local|.*\.internal)$/i.test(host)) return null;
  try {
    const addrs = await dns.lookup(host, { all: true });
    if (!addrs.length || addrs.some((a) => privateIp(a.address))) return null;
  } catch (e) { return null; }
  return u.toString();
}

async function download(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.text;
  let current = url;
  for (let hop = 0; hop < 4; hop++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    let r;
    try {
      r = await fetch(current, { redirect: "manual", signal: ctrl.signal, headers: { Accept: "text/calendar, */*" } });
    } finally { clearTimeout(t); }
    if (r.status >= 300 && r.status < 400 && r.headers.get("location")) {
      const next = await safeUrl(new URL(r.headers.get("location"), current).toString());
      if (!next) throw new Error("bad_redirect");
      current = next;
      continue;
    }
    if (!r.ok) throw new Error("http_" + r.status);
    const len = Number(r.headers.get("content-length") || 0);
    if (len > MAX_BYTES) throw new Error("too_big");
    const buf = await r.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) throw new Error("too_big");
    const text = new TextDecoder().decode(buf);
    cache.set(url, { at: Date.now(), text });
    return text;
  }
  throw new Error("too_many_redirects");
}

function day(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s || "")) ? new Date(s + "T00:00:00Z") : null;
}

export default async function handler(req, res) {
  if (req.method === "OPTIONS") return send(res, 204, {});
  if (req.method !== "POST") return send(res, 405, { error: "method" });
  if (!(await signedIn(req))) return send(res, 401, { error: "sign_in" });

  const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  const url = await safeUrl(body.url);
  if (!url) return send(res, 400, { error: "bad_link" });
  // Pad the range by a day each side so time zones never cut an event off; the page filters by local day.
  let from = day(body.from), to = day(body.to);
  if (!from || !to || to <= from || to - from > 62 * 864e5) return send(res, 400, { error: "bad_range" });
  from = new Date(+from - 864e5); to = new Date(+to + 864e5);

  try {
    const text = await download(url);
    const events = parseIcs(text, { from, to, feedName: String(body.name || "").slice(0, 40) });
    return send(res, 200, { events: events.slice(0, 500) });
  } catch (e) {
    const code = e && e.name === "AbortError" ? "timeout" : String((e && e.message) || "failed").slice(0, 40);
    return send(res, 502, { error: code });
  }
}
