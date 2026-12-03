import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

const WORD = /^[a-z][a-z0-9]*$/;
const FILE = /^[a-z][a-z0-9_]*\.(png|jpe?g|webp|heic|heif|json)$/;
const MOST_BYTES = 25 * 1024 * 1024;
const LOCAL = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", heic: "image/heic", heif: "image/heif" };

function reply(res, status, body) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

function bodyOf(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MOST_BYTES) {
        reject(new Error("too large"));
        req.destroy();
      } else chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

const exists = (target) => stat(target).then(() => true, () => false);

async function waiting(folder) {
  const names = await readdir(folder).catch(() => []);
  const looks = await Promise.all(
    names.filter((name) => WORD.test(name)).map(async (id) => {
      const brief = await readFile(path.join(folder, id, "brief.json"), "utf8").then(JSON.parse, () => null);
      return brief && { id, name: brief.name, price: brief.price, front: `/inbox/${id}/${brief.photos.front}`, saved: brief.saved };
    }),
  );
  return looks.filter(Boolean).sort((a, b) => String(a.saved).localeCompare(String(b.saved)));
}

export function lookInbox({ page, folder }) {
  async function handle(req, res, next) {
    const { pathname } = new URL(req.url, "http://local");
    if (pathname === "/new-look" && req.method === "GET") {
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      return res.end(await readFile(page));
    }
    if (pathname !== "/inbox" && !pathname.startsWith("/inbox/")) return next();
    if (!LOCAL.has(req.socket.remoteAddress)) return reply(res, 403, { error: "local only" });
    const [look, file, extra] = pathname.split("/").slice(2);
    if (req.method === "GET" && !look) return reply(res, 200, { ok: true, looks: await waiting(folder) });
    if (!WORD.test(look ?? "") || extra) return reply(res, 400, { error: "bad request" });
    const dir = path.join(folder, look);
    const kind = TYPES[path.extname(file ?? "").slice(1)];
    if (req.method === "GET" && kind && FILE.test(file)) {
      const photo = await readFile(path.join(dir, file)).catch(() => null);
      if (!photo) return reply(res, 404, { error: "not found" });
      res.setHeader("Content-Type", kind);
      return res.end(photo);
    }
    if (req.headers["x-look-inbox"] !== "1") return reply(res, 400, { error: "bad request" });
    if (req.method === "DELETE" && !file && (await exists(dir))) {
      await rm(dir, { recursive: true });
      return reply(res, 200, { look });
    }
    if (req.method === "POST" && !file) {
      if (await exists(dir)) return reply(res, 409, { error: "exists" });
      await mkdir(dir, { recursive: true });
      return reply(res, 201, { look });
    }
    if (req.method === "PUT" && FILE.test(file ?? "") && (await exists(dir))) {
      await writeFile(path.join(dir, file), await bodyOf(req));
      return reply(res, 201, { file });
    }
    return reply(res, 404, { error: "not found" });
  }
  const guarded = (req, res, next) => handle(req, res, next).catch((error) => reply(res, error.message === "too large" ? 413 : 500, { error: error.message }));
  return {
    name: "look-inbox",
    configureServer: (server) => void server.middlewares.use(guarded),
    configurePreviewServer: (server) => void server.middlewares.use(guarded),
  };
}
