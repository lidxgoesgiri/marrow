// Test-only static server: serves the export in out/ with clean URLs, like Vercel, and
// forwards /api/ to the local backend, like the production rewrite.
import { createReadStream, readFileSync } from "node:fs";
import { stat } from "node:fs/promises";
import { createServer, request } from "node:http";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = fileURLToPath(new URL("../out/", import.meta.url));
const API = new URL(process.env.API_ORIGIN ?? "http://localhost:8100");
const PORT = Number(process.env.PORT ?? 3100);
// The same site-wide headers production sends, so the suite runs under the real CSP.
const SITE_HEADERS = Object.fromEntries(
  JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"))
    .headers.find((rule) => rule.source === "/(.*)")
    .headers.map(({ key, value }) => [key.toLowerCase(), value]),
);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
  ".gz": "application/gzip",
};

async function file(pathname) {
  const safe = normalize(decodeURIComponent(pathname)).replace(/^([/\\])+/, "");
  for (const candidate of [safe, `${safe}.html`, join(safe, "index.html")]) {
    const full = join(OUT, candidate);
    if (!full.startsWith(OUT.replace(/[/\\]$/, "") + sep) && full !== OUT) continue;
    const info = await stat(full).catch(() => null);
    if (info?.isFile()) return full;
  }
  return null;
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname.startsWith("/api/")) {
    const upstream = request(
      { host: API.hostname, port: API.port, path: req.url, method: req.method, headers: { ...req.headers, host: API.host } },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      },
    );
    upstream.on("error", () => {
      res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
    return;
  }
  // Next asks for /studio/__next.studio.__PAGE__.txt but writes __next.studio/__PAGE__.txt;
  // Vercel maps one to the other, so this server does too.
  const found =
    (await file(url.pathname === "/" ? "/index.html" : url.pathname)) ??
    (url.pathname.endsWith(".__PAGE__.txt") ? await file(url.pathname.replace(/\.(__PAGE__\.txt)$/, "/$1")) : null);
  const path = found ?? join(OUT, "404.html");
  res.writeHead(found ? 200 : 404, {
    ...SITE_HEADERS,
    "content-type": TYPES[extname(path)] ?? "application/octet-stream",
  });
  createReadStream(path).pipe(res);
}).listen(PORT, () => console.log(`serving out/ on http://localhost:${PORT}`));
