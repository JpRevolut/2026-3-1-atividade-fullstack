import test from "node:test";
import assert from "node:assert/strict";
import { readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { createApp } from "./server.js";

const dataFile = path.resolve("data/db.json");

async function withServer(run) {
  const original = await readFile(dataFile, "utf8").catch(() => null);
  const db = {
    users: [{ id: "u1", name: "Ana Lima", login: "ana", password: "123456", bio: "", handle: "@ana" }],
    posts: [{ id: "p1", userId: "u1", text: "Post de teste", createdAt: "2026-03-01T10:00:00.000Z" }],
    comments: [],
    ratings: [],
    sessions: {}
  };
  const app = await createApp(async () => db);
  await new Promise((resolve) => app.listen(0, "127.0.0.1", resolve));
  const address = app.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    await run(baseUrl);
  } finally {
    await new Promise((resolve, reject) => app.close((error) => error ? reject(error) : resolve()));
    if (original) await writeFile(dataFile, original);
    else await unlink(dataFile).catch(() => {});
  }
}

test("login retorna token e usuário público", async () => {
  await withServer(async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login: "ana", password: "123456" })
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.ok(body.token);
    assert.equal(body.user.name, "Ana Lima");
    assert.equal("password" in body.user, false);
  });
});

test("feed e criação de postagem requerem autenticação adequada", async () => {
  await withServer(async (baseUrl) => {
    const feed = await fetch(`${baseUrl}/api/posts`);
    assert.equal(feed.status, 200);
    assert.equal((await feed.json()).length, 1);

    const denied = await fetch(`${baseUrl}/api/posts`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Teste" })
    });
    assert.equal(denied.status, 401);

    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login: "ana", password: "123456" })
    });
    const session = await login.json();

    const created = await fetch(`${baseUrl}/api/posts`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.token}`
      },
      body: JSON.stringify({ text: "Novo post" })
    });
    assert.equal(created.status, 201);
    assert.equal((await created.json()).text, "Novo post");
  });
});

test("avaliação aceita somente valores entre 1 e 3", async () => {
  await withServer(async (baseUrl) => {
    const login = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ login: "ana", password: "123456" })
    });
    const session = await login.json();
    const headers = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${session.token}`
    };

    const invalid = await fetch(`${baseUrl}/api/posts/p1/rating`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ value: 4 })
    });
    assert.equal(invalid.status, 400);

    const valid = await fetch(`${baseUrl}/api/posts/p1/rating`, {
      method: "PUT",
      headers,
      body: JSON.stringify({ value: 3 })
    });
    assert.equal(valid.status, 200);
    assert.equal((await valid.json()).ratingAverage, 3);
  });
});
