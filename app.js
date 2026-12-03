const state = {
  token: localStorage.getItem("kb_token") || null,
  user: null,
  categories: [],
  tags: [],
  activeCategoryId: null,
  activeTag: null,
  searchQuery: "",
  currentArticle: null,
  editingArticleId: null,
};

// --- API Helper ---
async function api(path, options = {}) {
  const headers = options.headers || {};
  if (state.token) {
    headers["Authorization"] = `Bearer ${state.token}`;
  }
  if (options.body && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(path, { ...options, headers });
  if (res.status === 401) {
    logout();
    throw new Error("נדרשת התחברות");
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.detail || "שגיאה בבקשה");
  }
  return res.json();
}

// --- Views ---
function showView(viewId) {
  ["articles-list-view", "article-detail-view", "article-editor-view"].forEach((id) => {
    document.getElementById(id).classList.toggle("hidden", id !== viewId);
  });
}

// --- Auth ---
async function initAuth() {
  if (!state.token) {
    document.getElementById("login-screen").classList.remove("hidden");
    document.getElementById("app-screen").classList.add("hidden");
    return;
  }
  try {
    state.user = await api("/api/auth/me");
    document.getElementById("user-display").textContent = state.user.full_name;
    document.getElementById("login-screen").classList.add("hidden");
    document.getElementById("app-screen").classList.remove("hidden");
    await loadSidebarAndArticles();
  } catch {
    logout();
  }
}

function logout() {
  state.token = null;
  state.user = null;
  localStorage.removeItem("kb_token");
  document.getElementById("login-screen").classList.remove("hidden");
  document.getElementById("app-screen").classList.add("hidden");
}

document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const errEl = document.getElementById("login-error");
  errEl.classList.add("hidden");
  const username = document.getElementById("login-username").value.trim();
  const password = document.getElementById("login-password").value;
  try {
    const data = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username, password }),
    });
    state.token = data.access_token;
    localStorage.setItem("kb_token", state.token);
    await initAuth();
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  }
});

document.getElementById("logout-btn").addEventListener("click", logout);

// --- Sidebar (Categories & Tags) ---
async function loadSidebarAndArticles() {
  const [cats, tags] = await Promise.all([api("/api/categories"), api("/api/tags")]);
  state.categories = cats;
  state.tags = tags;
  renderCategoriesTree();
  renderTagsCloud();
  renderCategorySelect();
  await loadArticles();
}

function renderCategoriesTree() {
  const container = document.getElementById("categories-tree");
  container.innerHTML = "";

  const buildBranch = (parentId) => {
    const items = state.categories.filter((c) => c.parent_id === parentId);
    if (!items.length) return null;
    const ul = document.createElement("ul");
    ul.className = parentId === null ? "tree-list" : "tree-children";
    items.forEach((cat) => {
      const li = document.createElement("li");
      const div = document.createElement("div");
      div.className = "tree-item" + (state.activeCategoryId === cat.id ? " active" : "");
      div.textContent = cat.name;
      div.onclick = () => {
        state.activeCategoryId = cat.id;
        state.activeTag = null;
        renderCategoriesTree();
        renderTagsCloud();
        loadArticles();
        showView("articles-list-view");
      };
      li.appendChild(div);
      const childUl = buildBranch(cat.id);
      if (childUl) li.appendChild(childUl);
      ul.appendChild(li);
    });
    return ul;
  };

  const rootUl = buildBranch(null);
  if (rootUl) container.appendChild(rootUl);
}

function renderTagsCloud() {
  const container = document.getElementById("tags-list");
  container.innerHTML = "";
  state.tags.forEach((t) => {
    const span = document.createElement("span");
    span.className = "tag-chip" + (state.activeTag === t.name ? " active" : "");
    span.textContent = `#${t.name}`;
    span.onclick = () => {
      state.activeTag = state.activeTag === t.name ? null : t.name;
      state.activeCategoryId = null;
      renderCategoriesTree();
      renderTagsCloud();
      loadArticles();
      showView("articles-list-view");
    };
    container.appendChild(span);
  });
}

function renderCategorySelect() {
  const select = document.getElementById("edit-category");
  select.innerHTML = '<option value="">ללא קטגוריה</option>';
  state.categories.forEach((c) => {
    const opt = document.createElement("option");
    opt.value = c.id;
    opt.textContent = c.name;
    select.appendChild(opt);
  });
}

document.getElementById("add-category-btn").addEventListener("click", async () => {
  const name = prompt("שם הקטגוריה החדשה:");
  if (!name || !name.trim()) return;
  await api("/api/categories", {
    method: "POST",
    body: JSON.stringify({ name: name.trim(), parent_id: state.activeCategoryId }),
  });
  await loadSidebarAndArticles();
});

// --- Articles List ---
async function loadArticles() {
  const params = new URLSearchParams();
  if (state.searchQuery) params.set("q", state.searchQuery);
  if (state.activeCategoryId !== null) params.set("category_id", state.activeCategoryId);
  if (state.activeTag) params.set("tag", state.activeTag);

  const hasFilter = state.searchQuery || state.activeCategoryId !== null || state.activeTag;
  document.getElementById("clear-filters-btn").classList.toggle("hidden", !hasFilter);

  const titleEl = document.getElementById("list-title");
  if (state.activeCategoryId !== null) {
    const cat = state.categories.find((c) => c.id === state.activeCategoryId);
    titleEl.textContent = cat ? `קטגוריה: ${cat.name}` : "מאמרים";
  } else if (state.activeTag) {
    titleEl.textContent = `תגית: #${state.activeTag}`;
  } else if (state.searchQuery) {
    titleEl.textContent = `תוצאות חיפוש: "${state.searchQuery}"`;
  } else {
    titleEl.textContent = "כל המאמרים";
  }

  const articles = await api(`/api/articles?${params.toString()}`);
  const grid = document.getElementById("articles-grid");
  grid.innerHTML = "";
  if (!articles.length) {
    grid.innerHTML = "<p>לא נמצאו מאמרים.</p>";
    return;
  }

  articles.forEach((a) => {
    const card = document.createElement("div");
    card.className = "article-summary-card";
    card.onclick = () => openArticle(a.id);

    const tagsHtml = (a.tags || []).map((t) => `<span class="tag-chip">#${t}</span>`).join("");
    card.innerHTML = `
      <h3>${escapeHtml(a.title)}</h3>
      <div class="article-meta">
        ${a.category_name ? `<span>📁 ${escapeHtml(a.category_name)}</span> · ` : ""}
        <span>עודכן: ${formatDate(a.updated_at)}</span>
      </div>
      <div class="tags-row">${tagsHtml}</div>
    `;
    grid.appendChild(card);
  });
}

document.getElementById("clear-filters-btn").addEventListener("click", () => {
  state.activeCategoryId = null;
  state.activeTag = null;
  state.searchQuery = "";
  document.getElementById("search-input").value = "";
  renderCategoriesTree();
  renderTagsCloud();
  loadArticles();
});

document.getElementById("home-btn").addEventListener("click", () => {
  state.activeCategoryId = null;
  state.activeTag = null;
  state.searchQuery = "";
  document.getElementById("search-input").value = "";
  renderCategoriesTree();
  renderTagsCloud();
  loadArticles();
  showView("articles-list-view");
});

let searchTimer = null;
document.getElementById("search-input").addEventListener("input", (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.searchQuery = e.target.value.trim();
    loadArticles();
    showView("articles-list-view");
  }, 250);
});

// --- Article Detail ---
async function openArticle(articleId) {
  const article = await api(`/api/articles/${articleId}`);
  state.currentArticle = article;

  document.getElementById("detail-title").textContent = article.title;
  document.getElementById("detail-meta").textContent =
    `${article.category_name ? "קטגוריה: " + article.category_name + " | " : ""}` +
    `נוצר ע"י ${article.created_by_name} | עודכן ע"י ${article.updated_by_name} (${formatDate(article.updated_at)})`;

  document.getElementById("detail-tags").innerHTML = (article.tags || [])
    .map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`)
    .join("");

  document.getElementById("detail-content").innerHTML = marked.parse(article.content || "");

  const attBox = document.getElementById("detail-attachments");
  const attList = document.getElementById("detail-attachments-list");
  attList.innerHTML = "";
  if (article.attachments && article.attachments.length) {
    attBox.classList.remove("hidden");
    article.attachments.forEach((att) => {
      const li = document.createElement("li");
      const url = `/api/attachments/${att.id}/download?token=${encodeURIComponent(state.token)}`;
      li.innerHTML = `
        <span>📎 ${escapeHtml(att.original_filename)} (${Math.round(att.size_bytes / 1024)} KB)</span>
        <a href="${url}" class="btn btn-secondary" download>הורדה</a>
      `;
      attList.appendChild(li);
    });
  } else {
    attBox.classList.add("hidden");
  }

  showView("article-detail-view");
}

document.getElementById("back-to-list-btn").addEventListener("click", () => {
  showView("articles-list-view");
});

document.getElementById("delete-article-btn").addEventListener("click", async () => {
  if (!state.currentArticle) return;
  if (!confirm("האם למחוק את המאמר לצמיתות?")) return;
  await api(`/api/articles/${state.currentArticle.id}`, { method: "DELETE" });
  state.currentArticle = null;
  await loadSidebarAndArticles();
  showView("articles-list-view");
});

// --- Article Editor ---
document.getElementById("new-article-btn").addEventListener("click", () => {
  state.editingArticleId = null;
  document.getElementById("editor-heading").textContent = "מאמר חדש";
  document.getElementById("edit-title").value = "";
  document.getElementById("edit-category").value = state.activeCategoryId || "";
  document.getElementById("edit-tags").value = "";
  document.getElementById("edit-content").value = "";
  document.getElementById("editor-attachments-section").classList.add("hidden");
  showView("article-editor-view");
});

document.getElementById("edit-article-btn").addEventListener("click", () => {
  const a = state.currentArticle;
  if (!a) return;
  state.editingArticleId = a.id;
  document.getElementById("editor-heading").textContent = "עריכת מאמר";
  document.getElementById("edit-title").value = a.title;
  document.getElementById("edit-category").value = a.category_id || "";
  document.getElementById("edit-tags").value = (a.tags || []).join(", ");
  document.getElementById("edit-content").value = a.content;
  renderEditorAttachments(a.attachments || []);
  document.getElementById("editor-attachments-section").classList.remove("hidden");
  showView("article-editor-view");
});

document.getElementById("cancel-edit-btn").addEventListener("click", () => {
  if (state.editingArticleId && state.currentArticle) {
    showView("article-detail-view");
  } else {
    showView("articles-list-view");
  }
});

document.getElementById("article-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const payload = {
    title: document.getElementById("edit-title").value.trim(),
    category_id: document.getElementById("edit-category").value
      ? Number(document.getElementById("edit-category").value)
      : null,
    tags: document
      .getElementById("edit-tags")
      .value.split(",")
      .map((t) => t.trim())
      .filter(Boolean),
    content: document.getElementById("edit-content").value,
  };

  let saved;
  if (state.editingArticleId) {
    saved = await api(`/api/articles/${state.editingArticleId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  } else {
    saved = await api("/api/articles", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }
  await loadSidebarAndArticles();
  await openArticle(saved.id);
});

function renderEditorAttachments(attachments) {
  const list = document.getElementById("editor-attachments-list");
  list.innerHTML = "";
  attachments.forEach((att) => {
    const li = document.createElement("li");
    li.innerHTML = `<span>📎 ${escapeHtml(att.original_filename)}</span>`;
    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn btn-danger";
    delBtn.textContent = "מחק";
    delBtn.onclick = async () => {
      await api(`/api/attachments/${att.id}`, { method: "DELETE" });
      const updated = await api(`/api/articles/${state.editingArticleId}`);
      state.currentArticle = updated;
      renderEditorAttachments(updated.attachments || []);
    };
    li.appendChild(delBtn);
    list.appendChild(li);
  });
}

document.getElementById("upload-attachment-btn").addEventListener("click", async () => {
  if (!state.editingArticleId) return;
  const input = document.getElementById("attachment-file-input");
  if (!input.files.length) return;
  const formData = new FormData();
  formData.append("file", input.files[0]);
  await api(`/api/articles/${state.editingArticleId}/attachments`, {
    method: "POST",
    body: formData,
  });
  input.value = "";
  const updated = await api(`/api/articles/${state.editingArticleId}`);
  state.currentArticle = updated;
  renderEditorAttachments(updated.attachments || []);
});

// --- Utils ---
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatDate(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("he-IL", { dateStyle: "short", timeStyle: "short" });
}

// Init
initAuth();
