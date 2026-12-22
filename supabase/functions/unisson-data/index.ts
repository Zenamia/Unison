import postgres from "npm:postgres@3.4.7";

const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, {
  max: 1,
  prepare: false,
  connect_timeout: 8,
  idle_timeout: 15,
});
const trackPath = /^[0-9a-f-]{36}\/[0-9a-f-]{36}-[01]\.mp3$/;
const majorHeaders = { "cache-control": "no-store", "x-content-type-options": "nosniff" };
let tokenRecord: { bytes: Uint8Array; expires: number } | undefined;

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...majorHeaders, "content-type": "application/json; charset=utf-8" },
  });
}

async function authorized(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return false;
  if (!tokenRecord || tokenRecord.expires <= Date.now()) {
    const [row] = await sql`select token_hash from unisson_game.settings where id = 1`;
    if (!row || !/^[0-9a-f]{64}$/.test(row.token_hash)) return false;
    tokenRecord = {
      bytes: Uint8Array.from(row.token_hash.match(/../g), (hex) => Number.parseInt(hex, 16)),
      expires: Date.now() + 10_000,
    };
  }
  const supplied = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  let difference = 0;
  for (let i = 0; i < supplied.length; i++) difference |= supplied[i] ^ tokenRecord.bytes[i];
  return difference === 0;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") return json({ error: "method" }, 405);
  try {
    if (!await authorized(request.headers.get("x-unisson-data-token") ?? "")) return json({ error: "denied" }, 403);
    if (!request.headers.get("content-type")?.startsWith("application/json")) return json({ error: "type" }, 415);
    const body = await request.json();
    if (!body || Array.isArray(body) || !Number.isInteger(body.op)) return json({ error: "request" }, 400);
    if (body.op === 0) {
      const [row] = await sql`select revision, payload from unisson_game.live_room where id = 1`;
      return json({ room: row ? { revision: Number(row.revision), payload: row.payload } : null });
    }
    if (body.op === 1) {
      const payload = body.payload;
      if (!Number.isSafeInteger(body.revision) || body.revision < -1 || !payload || typeof payload !== "object" ||
          Array.isArray(payload) || JSON.stringify(payload).length > 300_000) {
        return json({ error: "payload" }, 400);
      }
      const result = body.revision === -1
        ? await sql`insert into unisson_game.live_room (id, revision, payload)
            values (1, 0, ${sql.json(payload)}) on conflict (id) do nothing returning revision`
        : await sql`update unisson_game.live_room set revision = revision + 1,
            payload = ${sql.json(payload)}, updated_at = now()
            where id = 1 and revision = ${body.revision} returning revision`;
      return json({ revision: result.length ? Number(result[0].revision) : null });
    }
    if (body.op === 2 || body.op === 3) {
      if (typeof body.path !== "string" || !trackPath.test(body.path)) return json({ error: "path" }, 400);
      if (body.op === 2) {
        if (typeof body.base64 !== "string" || body.base64.length > 5_333_336) return json({ error: "size" }, 400);
        let data: Uint8Array;
        try {
          data = Uint8Array.from(atob(body.base64), (value) => value.charCodeAt(0));
        } catch {
          return json({ error: "audio" }, 400);
        }
        if (!data.length || data.length > 4_000_000) return json({ error: "size" }, 400);
        await sql`insert into unisson_game.audio (path, data) values (${body.path}, ${data})
          on conflict (path) do update set data = excluded.data`;
        return json({ saved: true });
      }
      const { start, length } = body;
      if (!Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(length) ||
          length < 1 || length > 4_000_000 || start + length > 4_000_000) {
        return json({ error: "range" }, 400);
      }
      const [row] = await sql`select substring(data from ${start + 1} for ${length}) as media
        from unisson_game.audio where path = ${body.path}`;
      if (!row) return json({ error: "missing" }, 404);
      return new Response(new Uint8Array(row.media), { headers: { ...majorHeaders, "content-type": "audio/mpeg" } });
    }
    return json({ error: "request" }, 400);
  } catch (error) {
    console.error("Unisson data:", error instanceof Error ? error.name : "unexpected");
    return json({ error: "storage" }, 500);
  }
});
