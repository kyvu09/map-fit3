import { DurableObject } from "cloudflare:workers";
import {
  buildProbeMapGrid,
  encodeF3M1,
  encodeIndexedPng4,
  uint8ToBase64
} from "./testAssets";

export interface Env {
  NAV_ROOMS: DurableObjectNamespace<NavRoomDO>;
  RELAY_TOKEN?: string;
  ALLOW_OPEN_TEST_ENDPOINTS?: string;
}

interface StoredNavState {
  eta: string;
  spd: number;
  lim: number;
  nlim: number;
  ndist: string;
  turn: string;
  tdist: string;
  instr: string;
  pan: number;
  imgId: string;
  imgFmt: string;
  updatedAt: number;
}

interface StoredMapFrame {
  id: string;
  fmt: string; // "rle" | "png"
  b64: string;
  rawBytes: number;
  updatedAt: number;
}

const STALE_MS = 5 * 60 * 1000; // 5 minutes idle timeout

function sanitizeRoom(raw: string | null): string {
  const s = (raw || "default").trim();
  const clean = s.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  return clean.length > 0 ? clean : "default";
}

function jsonResponse(obj: unknown, status = 200): Response {
  return new Response(JSON.stringify(obj), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*"
    }
  });
}

function textResponse(body: string, status = 200, extraHeaders?: Record<string, string>): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "Access-Control-Allow-Origin": "*",
      ...(extraHeaders || {})
    }
  });
}

function isAuthorized(request: Request, env: Env, url: URL): boolean {
  const expected = (env.RELAY_TOKEN || "").trim();
  if (!expected) {
    // Allow open testing until user sets RELAY_TOKEN via `wrangler secret put RELAY_TOKEN`
    return true;
  }
  const auth = request.headers.get("Authorization") || "";
  if (auth === `Bearer ${expected}`) {
    return true;
  }
  const qKey = (url.searchParams.get("key") || "").trim();
  return qKey === expected;
}

export class NavRoomDO extends DurableObject<Env> {
  private navState: StoredNavState | null = null;
  private mapFrame: StoredMapFrame | null = null;

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;
    const now = Date.now();

    if (request.method === "POST" && path === "/push/state") {
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return jsonResponse({ ok: false, error: "INVALID_JSON" }, 400);
      }

      const nextImgId = typeof body.imgId === "string"
        ? body.imgId.slice(0, 24)
        : (this.mapFrame ? this.mapFrame.id : "");
      const nextImgFmt = typeof body.imgFmt === "string"
        ? body.imgFmt.slice(0, 8)
        : (this.mapFrame ? this.mapFrame.fmt : "");

      this.navState = {
        eta: typeof body.eta === "string" ? body.eta.slice(0, 40) : "-- phút · -- km",
        spd: typeof body.spd === "number" ? Math.max(0, Math.round(body.spd)) : 0,
        lim: typeof body.lim === "number" ? Math.max(0, Math.round(body.lim)) : 0,
        nlim: typeof body.nlim === "number" ? Math.max(0, Math.round(body.nlim)) : 0,
        ndist: typeof body.ndist === "string" ? body.ndist.slice(0, 16) : "",
        turn: typeof body.turn === "string" ? body.turn.slice(0, 20) : "straight",
        tdist: typeof body.tdist === "string" ? body.tdist.slice(0, 16) : "-- m",
        instr: typeof body.instr === "string" ? body.instr.slice(0, 64) : "",
        pan: typeof body.pan === "number" ? Math.min(1, Math.max(0, Number(body.pan.toFixed(2)))) : 0,
        imgId: nextImgId,
        imgFmt: nextImgFmt,
        updatedAt: now
      };

      return jsonResponse({ ok: true, ts: now });
    }

    if (request.method === "POST" && path === "/push/map") {
      const id = (url.searchParams.get("id") || String(now)).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24);
      const fmt = url.searchParams.get("fmt") === "png" ? "png" : "rle";
      const contentType = request.headers.get("Content-Type") || "";

      let b64 = "";
      let rawBytes = 0;

      if (contentType.includes("text/plain")) {
        b64 = (await request.text()).trim();
        rawBytes = Math.floor((b64.length * 3) / 4);
      } else {
        const buf = new Uint8Array(await request.arrayBuffer());
        if (buf.length === 0 || buf.length > 20000) {
          return jsonResponse({ ok: false, error: "MAP_SIZE_OUT_OF_RANGE", bytes: buf.length }, 400);
        }
        rawBytes = buf.length;
        b64 = uint8ToBase64(buf);
      }

      if (b64.length === 0 || b64.length > 28000) {
        return jsonResponse({ ok: false, error: "MAP_B64_TOO_LARGE", b64Len: b64.length }, 400);
      }

      this.mapFrame = { id, fmt, b64, rawBytes, updatedAt: now };
      if (this.navState) {
        this.navState.imgId = id;
        this.navState.imgFmt = fmt;
        this.navState.updatedAt = now;
      }

      return jsonResponse({ ok: true, id, fmt, rawBytes, b64Len: b64.length });
    }

    if (request.method === "GET" && path === "/nav") {
      if (!this.navState || now - this.navState.updatedAt > STALE_MS) {
        return jsonResponse({
          eta: "Chờ điện thoại...",
          spd: 0,
          lim: 0,
          nlim: 0,
          ndist: "",
          turn: "straight",
          tdist: "-- m",
          instr: "Mở app Android để dẫn đường",
          pan: 0,
          imgId: "",
          imgFmt: "",
          ageMs: -1
        });
      }

      const lastImg = (url.searchParams.get("lastImg") || "").trim();
      const canInlinePng =
        this.mapFrame !== null &&
        now - this.mapFrame.updatedAt <= STALE_MS &&
        this.mapFrame.fmt === "png" &&
        this.mapFrame.id.length > 0 &&
        this.mapFrame.id !== lastImg &&
        this.mapFrame.b64.length > 0 &&
        this.mapFrame.b64.length <= 1450;

      const payload: Record<string, unknown> = {
        eta: this.navState.eta,
        spd: this.navState.spd,
        lim: this.navState.lim,
        nlim: this.navState.nlim,
        ndist: this.navState.ndist,
        turn: this.navState.turn,
        tdist: this.navState.tdist,
        instr: this.navState.instr,
        pan: this.navState.pan,
        imgId: this.navState.imgId,
        imgFmt: this.navState.imgFmt,
        ageMs: now - this.navState.updatedAt
      };
      if (canInlinePng && this.mapFrame) {
        payload.imgB64 = this.mapFrame.b64;
      }

      return jsonResponse(payload);
    }

    if (request.method === "GET" && path === "/map") {
      if (!this.mapFrame || now - this.mapFrame.updatedAt > STALE_MS) {
        return textResponse("", 404);
      }
      return textResponse(this.mapFrame.b64, 200, {
        "X-Map-Id": this.mapFrame.id,
        "X-Map-Fmt": this.mapFrame.fmt,
        "X-Raw-Bytes": String(this.mapFrame.rawBytes)
      });
    }

    return jsonResponse({ ok: false, error: "NOT_FOUND" }, 404);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Authorization, Content-Type"
        }
      });
    }

    if (path === "/health" || path === "/") {
      return jsonResponse({
        ok: true,
        service: "fit3-map-relay",
        version: "1.0.0",
        ts: Date.now()
      });
    }

    // Phase 0 hardware probe endpoints for Watch Fit 3
    if (path === "/test/rle") {
      const scale = url.searchParams.get("scale") === "1" ? 1 : 2;
      const grid = buildProbeMapGrid(204, 240);
      const rle = encodeF3M1(grid, 204, 240, scale);
      const b64 = uint8ToBase64(rle);
      return textResponse(b64, 200, {
        "X-Map-Fmt": "rle",
        "X-Raw-Bytes": String(rle.length),
        "X-B64-Chars": String(b64.length)
      });
    }

    if (path === "/test/png") {
      const w = url.searchParams.get("small") === "1" ? 160 : 204;
      const h = url.searchParams.get("small") === "1" ? 192 : 240;
      const grid = buildProbeMapGrid(w, h);
      const png = await encodeIndexedPng4(grid, w, h);
      const b64 = uint8ToBase64(png);
      return textResponse(b64, 200, {
        "X-Map-Fmt": "png",
        "X-Raw-Bytes": String(png.length),
        "X-B64-Chars": String(b64.length)
      });
    }

    if (path === "/test/size") {
      const kb = Math.min(16, Math.max(1, Number(url.searchParams.get("kb") || "4")));
      const targetLen = Math.round(kb * 1024);
      const payload = "A".repeat(targetLen);
      return textResponse(payload, 200, {
        "X-Target-Bytes": String(targetLen)
      });
    }

    // Authenticated room endpoints routed to Durable Object
    if (
      path === "/push/state" ||
      path === "/push/map" ||
      path === "/nav" ||
      path === "/map"
    ) {
      if (!isAuthorized(request, env, url)) {
        return jsonResponse({ ok: false, error: "UNAUTHORIZED" }, 401);
      }
      const room = sanitizeRoom(url.searchParams.get("room"));
      const stub = env.NAV_ROOMS.get(env.NAV_ROOMS.idFromName(room));
      return stub.fetch(request);
    }

    return jsonResponse({ ok: false, error: "NOT_FOUND" }, 404);
  }
};
