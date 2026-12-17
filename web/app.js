const app = document.querySelector("#app");
const headerAvatar = document.querySelector("#headerAvatar");
let currentUser = JSON.parse(localStorage.getItem("diatinf-user") || "null");
let token = localStorage.getItem("diatinf-token") || "";
let currentView = "feed";
let viewedProfileId = "";
const openComments = new Set();

async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(path, { ...options, headers });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Erro na requisição");
  return body;
}

function escapeHtml(value) {
  const element = document.createElement("div");
  element.textContent = value;
  return element.innerHTML;
}

function initials(name) {
  return name.split(/\s+/).map((part) => part[0]).slice(0, 2).join("").toUpperCase();
}

function timeLabel(date) {
  const value = new Date(date);
  const diff = Date.now() - value.getTime();
  const minutes = Math.max(1, Math.floor(diff / 60000));
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  return value.toLocaleDateString("pt-BR");
}

function toast(message) {
  const element = document.querySelector("#toast");
  element.textContent = message;
  element.classList.add("show");
  clearTimeout(toast.timeout);
  toast.timeout = setTimeout(() => element.classList.remove("show"), 2500);
}

function updateSession(user, newToken = "") {
  currentUser = user;
  if (newToken) {
    token = newToken;
    localStorage.setItem("diatinf-token", token);
  }
  if (user) localStorage.setItem("diatinf-user", JSON.stringify(user));
  else {
    localStorage.removeItem("diatinf-user");
    localStorage.removeItem("diatinf-token");
  }
  headerAvatar.textContent = user ? initials(user.name) : "?";
}

async function postCard(post) {
  let comments = "";
  if (openComments.has(post.id)) {
    const items = await api(`/api/posts/${post.id}/comments`);
    comments = `
      <div class="comments">
        ${items.map((comment) => `
          <div class="comment">
            <div class="comment-avatar">${initials(comment.user.name)}</div>
            <div><strong>${escapeHtml(comment.user.name)}</strong><small> · ${timeLabel(comment.createdAt)}</small><p>${escapeHtml(comment.text)}</p></div>
          </div>
        `).join("")}
        ${currentUser ? `
          <form class="comment-form" data-comment-form="${post.id}">
            <input name="text" maxlength="280" placeholder="Escreva um comentário..." required />
            <button class="send-button">Enviar</button>
          </form>
        ` : ""}
      </div>
    `;
  }

  return `
    <article class="post-card">
      <div class="post-head">
        <div class="post-avatar">${initials(post.user.name)}</div>
        <div>
          <button class="post-author" data-profile="${post.user.id}">${escapeHtml(post.user.name)}</button>
          <div class="post-meta">${escapeHtml(post.user.handle)} · ${timeLabel(post.createdAt)}</div>
        </div>
      </div>
      <p class="post-text">${escapeHtml(post.text)}</p>
      <div class="post-actions">
        <button class="action-button" data-comments="${post.id}">◯ ${post.commentCount}</button>
        ${[1, 2, 3].map((value) => `
          <button class="star ${value <= Math.round(post.ratingAverage) ? "active" : ""}" data-rating="${post.id}" data-value="${value}" aria-label="${value} estrela(s)">★</button>
        `).join("")}
        <span class="post-meta">${post.ratingAverage || "0"} (${post.ratingCount})</span>
      </div>
      ${comments}
    </article>
  `;
}

async function renderFeed(userId = "", search = "") {
  const params = new URLSearchParams();
  if (userId) params.set("userId", userId);
  if (search) params.set("q", search);
  const posts = await api(`/api/posts${params.size ? `?${params}` : ""}`);
  if (!posts.length) return `<div class="empty-state"><h2>Nenhuma publicação</h2><p>Tente outra busca ou publique algo novo.</p></div>`;
  return `<div class="feed">${(await Promise.all(posts.map(postCard))).join("")}</div>`;
}

async function showFeed() {
  currentView = "feed";
  app.innerHTML = `<h1 class="page-title">Publicações</h1>${await renderFeed()}`;
  bindPostActions();
}

async function showMine() {
  if (!currentUser) return showAuth();
  currentView = "mine";
  app.innerHTML = `<h1 class="page-title">Minhas publicações</h1>${await renderFeed(currentUser.id)}`;
  bindPostActions();
}

async function showSearch() {
  currentView = "search";
  app.innerHTML = `
    <h1 class="page-title">Pesquisar</h1>
    <form class="search-box" id="searchForm">
      <input id="searchInput" placeholder="Buscar publicações..." />
      <button class="send-button">Buscar</button>
    </form>
    <div id="searchResults"></div>
  `;
  document.querySelector("#searchForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const search = document.querySelector("#searchInput").value;
    document.querySelector("#searchResults").innerHTML = await renderFeed("", search);
    bindPostActions();
  });
}

function showCompose() {
  if (!currentUser) return showAuth();
  currentView = "compose";
  app.innerHTML = `
    <h1 class="page-title">Nova publicação</h1>
    <form class="panel compose-panel" id="composeForm">
      <textarea id="postText" maxlength="280" placeholder="O que você está pensando?" required></textarea>
      <div class="compose-footer"><span id="charCount">0 / 280</span><button class="primary-button">Publicar</button></div>
    </form>
  `;
  const text = document.querySelector("#postText");
  text.addEventListener("input", () => document.querySelector("#charCount").textContent = `${text.value.length} / 280`);
  document.querySelector("#composeForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await api("/api/posts", { method: "POST", body: JSON.stringify({ text: text.value }) });
      toast("Publicação criada!");
      await showFeed();
    } catch (error) {
      toast(error.message);
    }
  });
}

async function showProfile(userId = currentUser?.id) {
  if (!userId) return showAuth();
  currentView = "profile";
  viewedProfileId = userId;
  try {
    const profile = await api(`/api/users/${userId}`);
    app.innerHTML = `
      <section class="panel">
        <header class="profile-header">
          <div class="profile-avatar">${initials(profile.name)}</div>
          <div>
            <h2>${escapeHtml(profile.name)}</h2>
            <p>${escapeHtml(profile.handle)}</p>
            <p>${escapeHtml(profile.bio || "Perfil público")}</p>
          </div>
        </header>
        <div class="profile-posts"><div class="post-list">
          ${(await Promise.all(profile.posts.map(postCard))).join("") || `<div class="empty-state">Nenhuma publicação.</div>`}
        </div></div>
      </section>
      ${profile.id === currentUser?.id ? `<div class="auth-actions"><button class="text-button" id="logoutButton">Sair da conta</button></div>` : ""}
    `;
    bindPostActions();
    document.querySelector("#logoutButton")?.addEventListener("click", () => {
      updateSession(null);
      toast("Você saiu da conta.");
      showFeed();
    });
  } catch (error) {
    toast(error.message);
  }
}

function showAuth(register = false) {
  currentView = "auth";
  app.innerHTML = `
    <section class="panel auth-panel">
      <h1>${register ? "Criar conta" : "Entrar"}</h1>
      <p>${register ? "Cadastre seu perfil público." : "Use seu login e senha."}</p>
      <form id="authForm">
        ${register ? `
          <div class="form-field"><label for="name">Nome</label><input id="name" name="name" required /></div>
          <div class="form-field"><label for="bio">Bio</label><input id="bio" name="bio" /></div>
        ` : ""}
        <div class="form-field"><label for="login">Login</label><input id="login" name="login" required /></div>
        <div class="form-field"><label for="password">Senha</label><input id="password" name="password" type="password" required /></div>
        <div class="auth-actions">
          <button class="primary-button">${register ? "Criar conta" : "Entrar"}</button>
          <button type="button" class="text-button" id="toggleAuth">${register ? "Já tenho uma conta" : "Criar uma conta"}</button>
        </div>
      </form>
      ${register ? "" : `<p>Contas de exemplo: ana / 123456, carlos / 123456 ou marina / 123456</p>`}
    </section>
  `;
  document.querySelector("#toggleAuth").addEventListener("click", () => showAuth(!register));
  document.querySelector("#authForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (register) {
        await api("/api/users", { method: "POST", body: JSON.stringify(data) });
        toast("Conta criada!");
      }
      const response = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ login: data.login, password: data.password })
      });
      updateSession(response.user, response.token);
      toast(`Olá, ${response.user.name}!`);
      showFeed();
    } catch (error) {
      toast(error.message);
    }
  });
}

function bindPostActions() {
  document.querySelectorAll("[data-comments]").forEach((button) => {
    button.addEventListener("click", async () => {
      const id = button.dataset.comments;
      openComments.has(id) ? openComments.delete(id) : openComments.add(id);
      if (currentView === "feed") showFeed();
      else if (currentView === "mine") showMine();
      else if (currentView === "profile") showProfile(viewedProfileId);
    });
  });
  document.querySelectorAll("[data-comment-form]").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const postId = form.dataset.commentForm;
      const text = new FormData(form).get("text");
      try {
        await api(`/api/posts/${postId}/comments`, { method: "POST", body: JSON.stringify({ text }) });
        if (currentView === "feed") showFeed();
        else if (currentView === "profile") showProfile(viewedProfileId);
        else showMine();
      } catch (error) {
        toast(error.message);
      }
    });
  });
  document.querySelectorAll("[data-rating]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (!currentUser) return showAuth();
      try {
        await api(`/api/posts/${button.dataset.rating}/rating`, {
          method: "PUT",
          body: JSON.stringify({ value: Number(button.dataset.value) })
        });
        if (currentView === "feed") showFeed();
        else if (currentView === "mine") showMine();
        else showProfile(viewedProfileId);
      } catch (error) {
        toast(error.message);
      }
    });
  });
  document.querySelectorAll("[data-profile]").forEach((button) => {
    button.addEventListener("click", () => showProfile(button.dataset.profile));
  });
}

document.querySelectorAll("[data-view]").forEach((button) => {
  button.addEventListener("click", () => {
    document.querySelectorAll("[data-view]").forEach((item) => item.classList.remove("active"));
    button.classList.add("active");
    const views = { feed: showFeed, search: showSearch, compose: showCompose, mine: showMine, profile: () => showProfile() };
    views[button.dataset.view]();
  });
});

document.querySelector("#brandButton").addEventListener("click", showFeed);
headerAvatar.addEventListener("click", () => showProfile());

updateSession(currentUser);
showFeed().catch((error) => {
  app.innerHTML = `<div class="empty-state"><h2>Não foi possível carregar</h2><p>${escapeHtml(error.message)}</p></div>`;
});
