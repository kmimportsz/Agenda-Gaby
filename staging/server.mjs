import { pool, setup, rpc } from "./base.mjs";
import { examples } from "./seed.mjs";
import { createServer } from "node:http";
import { readFile, writeFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
const dist = resolve("dist"),
  port = Number(process.env.PORT || 3000);
const mime = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript",
  ".png": "image/png",
  ".webp": "image/webp",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
};
if (
  !(await pool.query("select to_regclass('agenda_gaby.studio') as studio"))
    .rows[0].studio
) {
  const token = await setup();
  await writeFile(
    "../" + (process.env.GABY_DATABASE || "postgres") + ".key",
    token,
    { mode: 0o600 },
  );
  await pool.query(
    "update agenda_gaby.studio set settings=jsonb_set(settings,'{services}',$1::jsonb)",
    [JSON.stringify(examples)],
  );
}
await pool.query("select agenda_gaby.daily_backup()");
setInterval(
  () => pool.query("select agenda_gaby.expire_online()").catch(console.error),
  60000,
);
setInterval(
  () => pool.query("select agenda_gaby.daily_backup()").catch(console.error),
  3600000,
);
createServer(async (req, res) => {
  const path = new URL(req.url, "http://localhost").pathname;
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Cache-Control", "no-store");
  try {
    if (req.method === "POST" && path.startsWith("/rest/v1/rpc/")) {
      res.setHeader("Content-Type", "application/json");
      let chunks = [],
        n = 0;
      for await (const chunk of req) {
        n += chunk.length;
        if (n > 20500000) throw Error("Limite");
        chunks.push(chunk);
      }
      const result = await rpc(
        path.slice(13),
        JSON.parse(Buffer.concat(chunks)),
      );
      return res.end(JSON.stringify(result));
    }
    const file = resolve(dist, path === "/" ? "index.html" : "." + path);
    if (!file.startsWith(dist + sep) || !mime[extname(file)])
      throw Error("Path");
    const data = await readFile(file);
    res.writeHead(200, { "Content-Type": mime[extname(file)] });
    res.end(data);
  } catch (e) {
    if (req.method !== "POST") {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(
      JSON.stringify({
        code: e.code,
        message: ["P0001", "42501"].includes(e.code)
          ? e.message
          : "Operação inválida.",
      }),
    );
  }
}).listen(port, process.env.HOST || "127.0.0.1", () =>
  console.log("Homologação PostgreSQL · porta " + port),
);
