import http from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import crypto from "node:crypto";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const webDir = path.join(rootDir, "web");
const dataDir = path.join(rootDir, "data");
const dataFile = path.join(dataDir, "db.json");

const seed = {
  users: [
    { id: "u1", name: "Ana Lima", login: "ana", password: "123456", bio: "Estudante de Informática para Internet", handle: "@analima" },
    { id: "u2", name: "Carlos Souza", login: "carlos", password: "123456", bio: "Desenvolvimento web e projetos open source", handle: "@carlossouza" },
    { id: "u3", name: "Marina Dias", login: "marina", password: "123456", bio: "Programação orientada a serviços", handle: "@marinadias" }
  ],
  posts: [
    { id: "p1", userId: "u2", text: "Hoje começamos a API REST da nossa atividade. O primeiro endpoint já está respondendo!", createdAt: "2026-03-01T10:20:00.000Z" },
    { id: "p2", userId: "u1", text: "Dica de estudo: antes de criar componentes, defina bem os estados da interface.", createdAt: "2026-03-01T09:10:00.000Z" },
    { id: "p3", userId: "u3", text: "A identidade visual do campus combina muito bem com interfaces mobile-first.", createdAt: "2026-02-28T18:45:00.000Z" }
  ],
  comments: [
    { id: "c1", postId: "p1", userId: "u1", text: "Parabéns! Como ficou a estrutura dos endpoints?", createdAt: "2026-03-01T10:25:00.000Z" },
    { id: "c2", postId: "p1", userId: "u2", text: "Separei os recursos em posts, usuários e comentários.", createdAt: "2026-03-01T10:30:00.000Z" }
  ],
  ratings: [
    { id: "r1", postId: "p1", userId: "u1", value: 3 },
    { id: "r2", postId: "p1", userId: "u3", value: 2 },
    { id: "r3", postId: "p2", userId: "u2", value: 3 }
  ],
  sessions: {}
};

async function loadDb() {
  await mkdir(dataDir, { recursive: true });
  if (!existsSync(dataFile)) {
    await writeFile(dataFile, JSON.stringify(seed, null, 2));
  }
  return JSON.parse(await readFile(dataFile, "utf8"));
}

async function saveDb(db) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(dataFile, JSON.stringify(db, null, 2));
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let body = "";
  for await (const chunk of req) body += chunk;
  if (!body) return {};
  try {
    return JSON.parse(body);
  } catch {
    throw Object.assign(new Error("JSON inválido"), { status: 400 });
  }
}

function publicUser(user) {
  if (!user) return null;
  const { password, ...safe } = user;
  return safe;
}

function publicPost(post, db) {
  const postRatings = db.ratings.filter((rating) => rating.postId === post.id);
  const average = postRatings.length
    ? postRatings.reduce((sum, rating) => sum + rating.value, 0) / postRatings.length
    : 0;
  return {
    ...post,
    user: publicUser(db.users.find((user) => user.id === post.userId)),
    commentCount: db.comments.filter((comment) => comment.postId === post.id).length,
    ratingAverage: Number(average.toFixed(1)),
    ratingCount: postRatings.length
  };
}

function authUser(req, db) {
  const token = req.headers.authorization?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const userId = db.sessions[token];
  return db.users.find((user) => user.id === userId) || null;
}

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".jpg": "image/jpeg",
  ".png": "image/png"
};

export async function createApp(dbLoader = loadDb) {
  return http.createServer(async (req, res) => {
    try {
      const db = await dbLoader();
      const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
      const pathname = url.pathname;

      if (pathname.startsWith("/api/")) {
        if (req.method === "POST" && pathname === "/api/auth/login") {
          const body = await readJson(req);
          const user = db.users.find((item) =>
            item.login === body.login && item.password === body.password
          );
          if (!user) return sendJson(res, 401, { error: "Login ou senha inválidos" });
          const token = crypto.randomBytes(24).toString("hex");
          db.sessions[token] = user.id;
          await saveDb(db);
          return sendJson(res, 200, { token, user: publicUser(user) });
        }

        if (req.method === "POST" && pathname === "/api/users") {
          const body = await readJson(req);
          if (!body.name || !body.login || !body.password) {
            return sendJson(res, 400, { error: "Nome, login e senha são obrigatórios" });
          }
          if (db.users.some((user) => user.login === body.login)) {
            return sendJson(res, 409, { error: "Este login já está em uso" });
          }
          const user = {
            id: `u${crypto.randomBytes(4).toString("hex")}`,
            name: body.name.trim(),
            login: body.login.trim(),
            password: body.password,
            bio: body.bio?.trim() || "",
            handle: `@${body.login.trim()}`
          };
          db.users.push(user);
          await saveDb(db);
          return sendJson(res, 201, publicUser(user));
        }

        if (req.method === "GET" && pathname === "/api/users/me") {
          const user = authUser(req, db);
          if (!user) return sendJson(res, 401, { error: "Não autenticado" });
          return sendJson(res, 200, publicUser(user));
        }

        if (req.method === "GET" && /^\/api\/users\/[^/]+$/.test(pathname)) {
          const id = decodeURIComponent(pathname.split("/").pop());
          const user = db.users.find((item) => item.id === id);
          if (!user) return sendJson(res, 404, { error: "Usuário não encontrado" });
          const posts = db.posts.filter((post) => post.userId === id)
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .map((post) => publicPost(post, db));
          return sendJson(res, 200, { ...publicUser(user), posts });
        }

        if (req.method === "GET" && pathname === "/api/posts") {
          const search = url.searchParams.get("q")?.trim().toLowerCase();
          const userId = url.searchParams.get("userId");
          let posts = db.posts.filter((post) =>
            (!userId || post.userId === userId) &&
            (!search || post.text.toLowerCase().includes(search))
          );
          posts = posts.sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .map((post) => publicPost(post, db));
          return sendJson(res, 200, posts);
        }

        if (req.method === "POST" && pathname === "/api/posts") {
          const user = authUser(req, db);
          if (!user) return sendJson(res, 401, { error: "Não autenticado" });
          const body = await readJson(req);
          if (!body.text?.trim()) return sendJson(res, 400, { error: "O texto é obrigatório" });
          const post = {
            id: `p${crypto.randomBytes(4).toString("hex")}`,
            userId: user.id,
            text: body.text.trim(),
            createdAt: new Date().toISOString()
          };
          db.posts.push(post);
          await saveDb(db);
          return sendJson(res, 201, publicPost(post, db));
        }

        if (req.method === "GET" && /^\/api\/posts\/[^/]+\/comments$/.test(pathname)) {
          const postId = decodeURIComponent(pathname.split("/")[3]);
          const comments = db.comments.filter((comment) => comment.postId === postId)
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
            .map((comment) => ({ ...comment, user: publicUser(db.users.find((u) => u.id === comment.userId)) }));
          return sendJson(res, 200, comments);
        }

        if (req.method === "POST" && /^\/api\/posts\/[^/]+\/comments$/.test(pathname)) {
          const user = authUser(req, db);
          if (!user) return sendJson(res, 401, { error: "Não autenticado" });
          const postId = decodeURIComponent(pathname.split("/")[3]);
          if (!db.posts.some((post) => post.id === postId)) return sendJson(res, 404, { error: "Post não encontrado" });
          const body = await readJson(req);
          if (!body.text?.trim()) return sendJson(res, 400, { error: "O comentário não pode estar vazio" });
          const comment = {
            id: `c${crypto.randomBytes(4).toString("hex")}`,
            postId,
            userId: user.id,
            text: body.text.trim(),
            createdAt: new Date().toISOString()
          };
          db.comments.push(comment);
          await saveDb(db);
          return sendJson(res, 201, { ...comment, user: publicUser(user) });
        }

        if (req.method === "PUT" && /^\/api\/posts\/[^/]+\/rating$/.test(pathname)) {
          const user = authUser(req, db);
          if (!user) return sendJson(res, 401, { error: "Não autenticado" });
          const postId = decodeURIComponent(pathname.split("/")[3]);
          if (!db.posts.some((post) => post.id === postId)) return sendJson(res, 404, { error: "Post não encontrado" });
          const body = await readJson(req);
          if (![1, 2, 3].includes(body.value)) return sendJson(res, 400, { error: "A avaliação deve ser 1, 2 ou 3" });
          const existing = db.ratings.find((rating) => rating.postId === postId && rating.userId === user.id);
          if (existing) existing.value = body.value;
          else db.ratings.push({ id: `r${crypto.randomBytes(4).toString("hex")}`, postId, userId: user.id, value: body.value });
          await saveDb(db);
          const post = db.posts.find((item) => item.id === postId);
          return sendJson(res, 200, publicPost(post, db));
        }

        return sendJson(res, 404, { error: "Endpoint não encontrado" });
      }

      let relativePath = pathname === "/" ? "/index.html" : pathname;
      relativePath = decodeURIComponent(relativePath);
      const filePath = path.resolve(webDir, `.${relativePath}`);
      if (!filePath.startsWith(webDir)) return sendJson(res, 403, { error: "Acesso negado" });
      if (!existsSync(filePath)) {
        return sendJson(res, 404, { error: "Arquivo não encontrado" });
      }
      const content = await readFile(filePath);
      res.writeHead(200, { "Content-Type": mimeTypes[path.extname(filePath)] || "application/octet-stream" });
      res.end(content);
    } catch (error) {
      sendJson(res, error.status || 500, { error: error.status ? error.message : "Erro interno do servidor" });
    }
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  const app = await createApp();
  app.listen(port, "0.0.0.0", () => {
    console.log(`Diatinf X disponível em http://localhost:${port}`);
  });
}
