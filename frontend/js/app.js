const APP_CONFIG = window.TASKLOCAL_CONFIG || {};
const configuredApi = String(APP_CONFIG.apiBaseUrl || "").trim().replace(/\/$/, "");
const API = configuredApi || window.location.origin;

const state = {
  token: localStorage.getItem("tasklocal_token") || "",
  user: readJSON("tasklocal_user"),
  authMode: "login",
  authMethod: "password",
  otpSentTo: "",
  signupDraft: null,
  signupOtpSentTo: "",
  route: getRoute(),
  feed: null,
  jobs: [],
  matches: [],
  offers: [],
  history: null,
  aiPreview: null,
  jobDraft: {},
  jobFilters: {
    category: "",
    urgency: "",
    saved: false
  },
  loading: false,
  search: "",
  socket: null,
  activeChatId: null,
  chatPeer: null,
  chatMessages: [],
  safetyCenterOpen: false
};

const routes = {
  home: { label: "Home", icon: "H" },
  jobs: { label: "Tasks", icon: "T" },
  exchange: { label: "Swap", icon: "S" },
  profile: { label: "Profile", icon: "P" }
};

function readJSON(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}

function saveSession(payload) {
  state.token = payload.token;
  state.user = payload.user;
  state.aiPreview = null;
  state.jobDraft = {};
  state.search = "";
  localStorage.setItem("tasklocal_token", payload.token);
  localStorage.setItem("tasklocal_user", JSON.stringify(payload.user));
  connectSocket();
}

function clearSession() {
  state.token = "";
  state.user = null;
  state.feed = null;
  state.history = null;
  state.aiPreview = null;
  state.jobDraft = {};
  state.jobFilters = { category: "", urgency: "", saved: false };
  state.search = "";
  state.activeChatId = null;
  state.chatPeer = null;
  state.chatMessages = [];
  localStorage.removeItem("tasklocal_token");
  localStorage.removeItem("tasklocal_user");
  if (state.socket) {
    state.socket.disconnect();
    state.socket = null;
  }
}

function connectSocket() {
  if (!API || !state.token || !state.user || !window.io) return;
  if (state.socket) state.socket.disconnect();
  state.socket = window.io(API, { auth: { token: state.token } });
  state.socket.on("connect_error", () => {
    toast("Realtime chat could not connect.", "error");
  });
  state.socket.on("newMessage", (msg) => {
    if (state.activeChatId === msg.chatId) {
      if (!state.chatMessages.some((item) => item.id === msg.id)) {
        state.chatMessages.push(msg);
      }
      renderChatMessages();
    }
  });
  state.socket.on("chatNotification", (msg) => {
    if (state.activeChatId !== msg.chatId) {
      toast("New message received", "info");
    }
  });
}

function renderChatMessages() {
  const container = document.getElementById("chat-messages");
  if (!container) return;
  container.innerHTML = state.chatMessages.length ? state.chatMessages.map((msg) => `
    <div class="chat-message ${msg.fromId === state.user.id ? "mine" : ""}">
      <span>${escapeHTML(msg.text)}</span>
      <time>${escapeHTML(shortTime(msg.createdAt))}</time>
    </div>
  `).join("") : `<div class="empty">No messages yet.</div>`;
  container.scrollTop = container.scrollHeight;
}

function getRoute() {
  return (location.hash.replace("#/", "") || "home").split("/")[0];
}

function setRoute(route) {
  location.hash = `#/${route}`;
}

function escapeHTML(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function initials(name) {
  return String(name || "TL")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join("");
}

function safeStyleUrl(value) {
  return String(value || "").replaceAll("'", "%27").replaceAll("\\", "");
}

function avatarHTML(user, className = "") {
  const photo = user?.profilePhoto || "";
  const color = escapeHTML(user?.avatarColor || "#0f766e");
  const name = escapeHTML(user?.name || "TaskLocal user");
  const style = photo
    ? `background-image:url('${safeStyleUrl(photo)}')`
    : `background:${color}`;
  return `<div class="avatar ${photo ? "has-photo" : ""} ${className}" style="${style}" aria-label="${name}">${photo ? "" : initials(user?.name)}</div>`;
}

function money(value) {
  return `Rs. ${Number(value || 0).toLocaleString("en-IN")}`;
}

function cleanEmail(value) {
  return String(value || "").trim().toLowerCase();
}

function shortTime(value) {
  if (!value) return "";
  return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function toast(message, type = "info") {
  const host = document.getElementById("toastHost");
  const node = document.createElement("div");
  node.className = `toast ${type}`;
  node.textContent = message;
  host.appendChild(node);
  setTimeout(() => node.remove(), 3000);
}

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (!(options.body instanceof FormData)) headers["Content-Type"] = "application/json";
  if (state.token) headers.Authorization = `Bearer ${state.token}`;

  let res;
  try {
    res = await fetch(`${API}${path}`, { ...options, headers });
  } catch {
    throw new Error(`Cannot reach backend at ${API}. Start it with: cd backend && npm start`);
  }
  let data = {};
  try {
    data = await res.json();
  } catch {}

  if (!res.ok) {
    throw new Error(data.message || "Something went wrong.");
  }

  return data;
}

function render() {
  if (!state.token || !state.user) {
    renderAuth();
    return;
  }
  renderApp();
}

function renderAuth() {
  const isLogin = state.authMode === "login";
  const isOtpLogin = isLogin && state.authMethod === "otp";
  const isSignupOtp = !isLogin && state.signupOtpSentTo;
  const signupDraft = state.signupDraft || {};
  document.getElementById("app").innerHTML = `
    <main class="auth-shell">
      <div class="brand-row">
        <div class="brand-row">
          <div class="brand-mark">TL</div>
          <div class="brand-copy">
            <strong>TaskLocal</strong>
            <span>Local work and skill swaps</span>
          </div>
        </div>
      </div>

      <section class="auth-panel">
        <div class="auth-tabs">
          <button class="auth-tab ${isLogin ? "active" : ""}" data-auth-mode="login">Sign in</button>
          <button class="auth-tab ${!isLogin ? "active" : ""}" data-auth-mode="register">Create</button>
        </div>
        <h1 class="auth-title">${isLogin ? "Welcome back." : "Join your local circle."}</h1>
        <p class="auth-subtitle">${isOtpLogin ? "Use a one-time code to enter without a password." : isLogin ? "Your personalized task feed is ready." : "Set up your work and exchange profile."}</p>

        ${isLogin ? `
          <div class="segmented auth-methods">
            <button class="segment ${state.authMethod === "password" ? "active" : ""}" type="button" data-auth-method="password">Password</button>
            <button class="segment ${state.authMethod === "otp" ? "active" : ""}" type="button" data-auth-method="otp">OTP</button>
          </div>
        ` : ""}

        <form data-form="${isOtpLogin ? "otp-login" : isLogin ? "login" : "register"}">
          ${isLogin ? "" : isSignupOtp ? `
            <label class="field">
              <span>Email</span>
              <input class="input" name="email" type="email" value="${escapeHTML(state.signupOtpSentTo)}" readonly required>
            </label>
            <label class="field">
              <span>One-time code</span>
              <input class="input" name="otp" inputmode="numeric" maxlength="6" autocomplete="one-time-code" required>
            </label>
            <p class="otp-hint">We sent a real signup OTP to ${escapeHTML(state.signupOtpSentTo)}. Check your Gmail inbox and enter the 6-digit code.</p>
          ` : `
            <label class="field">
              <span>Name</span>
              <input class="input" name="name" autocomplete="name" value="${escapeHTML(signupDraft.name || "")}" required>
            </label>
          `}
          ${isSignupOtp ? "" : `
            <label class="field">
              <span>Email</span>
              <input class="input" name="email" type="email" autocomplete="email" value="${isLogin ? escapeHTML(state.otpSentTo || "") : escapeHTML(signupDraft.email || "")}" required>
            </label>
          `}
          ${isOtpLogin ? `
            ${state.otpSentTo ? `
              <label class="field">
                <span>One-time code</span>
                <input class="input" name="otp" inputmode="numeric" maxlength="6" autocomplete="one-time-code" required>
              </label>
              <p class="otp-hint">We sent a real login OTP to ${escapeHTML(state.otpSentTo)}. It expires in 5 minutes.</p>
            ` : ""}
          ` : isSignupOtp ? "" : `
            <label class="field">
              <span>Password</span>
              <input class="input" name="password" type="password" autocomplete="${isLogin ? "current-password" : "new-password"}" value="${isLogin ? "" : escapeHTML(signupDraft.password || "")}" required>
            </label>
          `}
          ${isLogin || isSignupOtp ? "" : `
            <label class="field">
              <span>Area</span>
              <input class="input" name="location" autocomplete="address-level2" value="${escapeHTML(signupDraft.location || "")}" required>
            </label>
            <label class="field">
              <span>I can teach</span>
              <input class="input" name="skillsTeach" placeholder="Web design, repairs, English" value="${escapeHTML(signupDraft.skillsTeach || "")}">
            </label>
            <label class="field">
              <span>I want to learn</span>
              <input class="input" name="skillsLearn" placeholder="Photography, cooking, guitar" value="${escapeHTML(signupDraft.skillsLearn || "")}">
            </label>
          `}
          <button class="btn primary full" type="submit">${isOtpLogin ? state.otpSentTo ? "Verify OTP" : "Send OTP" : isLogin ? "Open TaskLocal" : isSignupOtp ? "Verify and create account" : "Send signup OTP"}</button>
        </form>
        ${isSignupOtp ? `<button class="btn ghost full auth-secondary" data-edit-signup type="button">Edit signup details</button>` : ""}
        <div class="legal-row">
          <a href="./privacy.html">Privacy</a>
          <a href="./safety.html">Safety</a>
          <a href="./delete-account.html">Account deletion</a>
        </div>
      </section>
    </main>
  `;
}

function renderApp() {
  const route = routes[state.route] ? state.route : "home";
  document.getElementById("app").innerHTML = `
    <div class="phone-shell">
      <main class="app-main">
        ${renderTopbar(route)}
        ${renderScreen(route)}
      </main>
      ${renderBottomNav(route)}
    </div>
  `;
}

function renderTopbar(route) {
  const title = route === "home" ? "Today" : routes[route].label;
  const unread = state.feed?.stats?.unreadAlerts || 0;
  return `
    <header class="topbar">
      <div class="brand-row">
        ${avatarHTML(state.user)}
        <div>
          <h1>${escapeHTML(title)}</h1>
          <div class="meta">${escapeHTML(state.user.location || "Nearby")}</div>
        </div>
      </div>
      <button class="alert-button" data-route="profile" aria-label="Notifications">N${unread ? `<span class="dot"></span>` : ""}</button>
    </header>
  `;
}

function renderBottomNav(route) {
  return `
    <nav class="bottom-nav" aria-label="Main navigation">
      ${Object.entries(routes).map(([key, item]) => `
        <button class="bottom-tab ${route === key ? "active" : ""}" data-route="${key}">
          <span class="tab-icon">${item.icon}</span>
          <span>${item.label}</span>
        </button>
      `).join("")}
    </nav>
  `;
}

function renderScreen(route) {
  if (state.loading && !state.feed) return `<div class="loading"><div class="spinner"></div></div>`;
  if (route === "jobs") return renderJobs();
  if (route === "exchange") return renderExchange();
  if (route === "profile") return renderProfile();
  return renderHome();
}

function renderHome() {
  const feed = state.feed;
  if (!feed) return `<div class="loading"><div class="spinner"></div></div>`;

  return `
    <section class="section">
      <div class="hero-card">
        <div class="kicker">AI routed feed</div>
        <h2>${escapeHTML(greeting())}, ${escapeHTML(state.user.name.split(" ")[0])}</h2>
        <p>${feed.stats.unreadAlerts ? `${feed.stats.unreadAlerts} skill-matched alert${feed.stats.unreadAlerts > 1 ? "s" : ""} waiting.` : "Your best local tasks and swaps are sorted for you."}</p>
        <div class="hero-actions">
          <button class="btn dark small" data-route="jobs">Post task</button>
          <button class="btn ghost small" data-route="exchange">Skill swap</button>
        </div>
      </div>

      <div class="stat-grid">
        ${stat("Open tasks", feed.stats.openJobs)}
        ${stat("Saved", feed.stats.savedJobs || 0)}
        ${stat("Skill swaps", feed.stats.swaps)}
        ${stat("Mutual", feed.stats.mutualMatches)}
      </div>

      ${renderNotifications(feed.notifications)}

      <section class="panel">
        <div class="panel-head">
          <div>
            <div class="eyebrow">Priority tasks</div>
            <h2>Best fit first</h2>
          </div>
          <button class="btn small subtle" data-route="jobs">View all</button>
        </div>
        <div class="stack">
          ${feed.jobs.length ? feed.jobs.map(renderJobCard).join("") : `<div class="empty">No open tasks yet.</div>`}
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div>
            <div class="eyebrow">No-money exchange</div>
            <h2>Skills you can trade</h2>
          </div>
          <button class="btn small subtle" data-route="exchange">Open</button>
        </div>
        <div class="stack">
          ${feed.skillSuggestions.length ? feed.skillSuggestions.map(renderSkillSuggestion).join("") : `<div class="empty">Add wanted skills to unlock stronger swaps.</div>`}
        </div>
      </section>
    </section>
  `;
}

function renderNotifications(notifications = []) {
  if (!notifications.length) return "";
  return `
    <section class="panel">
      <div class="panel-head">
        <div>
          <div class="eyebrow">Alerts</div>
          <h2>Matched to you</h2>
        </div>
      </div>
      <div class="stack">
        ${notifications.slice(0, 3).map((notice) => `
          <article class="notice-card">
            <div class="notice-top">
              <div>
                <div class="eyebrow">${escapeHTML(notice.meta?.category || notice.type)}</div>
                <h3>${escapeHTML(notice.title)}</h3>
                <p>${escapeHTML(notice.body)}</p>
              </div>
              ${notice.read ? "" : `<span class="pill high">New</span>`}
            </div>
          </article>
        `).join("")}
      </div>
    </section>
  `;
}

function renderJobs() {
  const draft = {
    title: "",
    category: "Electrical",
    budget: "700",
    description: "",
    location: state.user.location || "",
    urgency: "Today",
    ...state.jobDraft
  };

  return `
    <section class="section">
      <section class="compose-panel">
        <div class="panel-head">
          <div>
            <div class="eyebrow">Create task</div>
            <h2>Post local work</h2>
          </div>
        </div>
        <form data-form="job">
          <input type="hidden" name="image" value="${escapeHTML(draft.image || "")}">
          <input type="hidden" name="lat" value="${escapeHTML(draft.lat || "")}">
          <input type="hidden" name="lng" value="${escapeHTML(draft.lng || "")}">
          <label class="field">
            <span>Task title</span>
            <input class="input" name="title" placeholder="Fix ceiling fan" value="${escapeHTML(draft.title)}" required>
          </label>
          <div class="two-col">
            <label class="field">
              <span>Category</span>
              <select class="select" name="category">
                ${["Electrical", "Carpentry", "Plumbing", "Cleaning", "Delivery", "Design", "General"].map((item) => `<option ${draft.category === item ? "selected" : ""}>${item}</option>`).join("")}
              </select>
            </label>
            <label class="field">
              <span>Budget</span>
              <input class="input" name="budget" type="number" min="1" value="${escapeHTML(draft.budget)}" required>
            </label>
          </div>
          <label class="field">
            <span>Details</span>
            <textarea class="textarea" name="description" placeholder="What needs to be done?" required>${escapeHTML(draft.description)}</textarea>
          </label>
          <label class="field">
            <span>Job image</span>
            <input class="input" type="file" accept="image/*" data-job-image>
            ${draft.image ? `<img class="image-preview" src="${escapeHTML(draft.image)}" alt="Selected job">` : `<span class="field-note">A real photo is required before posting.</span>`}
          </label>
          <div class="two-col">
            <label class="field">
              <span>Exact location</span>
              <input class="input" name="location" value="${escapeHTML(draft.location)}" placeholder="House, lane, area" required>
            </label>
            <label class="field">
              <span>Timing</span>
              <select class="select" name="urgency">
                ${["Today", "This week", "Flexible"].map((item) => `<option ${draft.urgency === item ? "selected" : ""}>${item}</option>`).join("")}
              </select>
            </label>
          </div>
          <div class="location-tools">
            <button class="btn subtle small" type="button" data-use-location>Use current GPS</button>
            <span>${draft.lat && draft.lng ? `Pinned ${Number(draft.lat).toFixed(4)}, ${Number(draft.lng).toFixed(4)}` : "Exact address unlocks only after approval."}</span>
          </div>
          <div class="hero-actions">
            <button class="btn subtle" type="button" data-ai-preview>AI route preview</button>
          </div>
          ${renderRoutePreview(state.aiPreview)}
          <button class="btn primary full" type="submit">Post task</button>
        </form>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div>
            <div class="eyebrow">AI priority</div>
            <h2>Open tasks</h2>
          </div>
        </div>
        <label class="field">
          <span>Search</span>
          <input class="input" data-search-jobs value="${escapeHTML(state.search)}" placeholder="fan, design, delivery">
        </label>
        <div class="filter-grid">
          <label class="field compact-field">
            <span>Category</span>
            <select class="select" data-job-filter="category">
              ${["", "Electrical", "Carpentry", "Plumbing", "Cleaning", "Delivery", "Design", "General"].map((item) => `<option value="${escapeHTML(item)}" ${state.jobFilters.category === item ? "selected" : ""}>${item || "All"}</option>`).join("")}
            </select>
          </label>
          <label class="field compact-field">
            <span>Timing</span>
            <select class="select" data-job-filter="urgency">
              ${["", "Today", "This week", "Flexible"].map((item) => `<option value="${escapeHTML(item)}" ${state.jobFilters.urgency === item ? "selected" : ""}>${item || "Any"}</option>`).join("")}
            </select>
          </label>
          <label class="check-row">
            <input type="checkbox" data-job-filter="saved" ${state.jobFilters.saved ? "checked" : ""}>
            <span>Saved only</span>
          </label>
        </div>
        <div class="stack">
          ${state.jobs.length ? state.jobs.map(renderJobCard).join("") : `<div class="empty">No matching tasks.</div>`}
        </div>
      </section>
    </section>
  `;
}

function renderRoutePreview(preview) {
  if (!preview) return "";
  return `
    <div class="ai-preview">
      <div class="notice-top">
        <div>
          <div class="eyebrow">AI route preview</div>
          <h3>${escapeHTML(preview.ai.primaryCategory)} · ${preview.confidence}% confidence</h3>
          <p>${escapeHTML(preview.routeSummary)}</p>
        </div>
        <span class="pill ${preview.budgetStatus === "low" ? "high" : "good"}">${escapeHTML(preview.budgetStatus)} budget</span>
      </div>
      <div class="route-grid">
        <div>
          <strong>${money(preview.suggestedBudget.recommended)}</strong>
          <span>Suggested</span>
        </div>
        <div>
          <strong>${money(preview.suggestedBudget.min)}-${money(preview.suggestedBudget.max).replace("Rs. ", "")}</strong>
          <span>Range</span>
        </div>
      </div>
      <div class="pill-row">
        ${(preview.audience || []).map((item) => `<span class="pill">${escapeHTML(item)}</span>`).join("")}
      </div>
      <div class="stack preview-people">
        ${(preview.recipients || []).map((item) => `
          <div class="preview-person">
            ${avatarHTML(item.user)}
            <div>
              <strong>${escapeHTML(item.user.name)}</strong>
              <span>${escapeHTML((item.reasons || []).join(" · ") || item.priority)}</span>
            </div>
            <b>${item.score}</b>
          </div>
        `).join("") || `<div class="empty">No high-confidence recipients yet.</div>`}
      </div>
      <button class="btn small dark" type="button" data-apply-ai-preview>Use AI category and budget</button>
    </div>
  `;
}

function renderJobCard(job) {
  const match = job.aiMatch || {};
  const priority = match.priority || "low";
  const category = job.ai?.primaryCategory || job.category || "General";
  const isMine = job.createdBy === state.user.id;
  const myApp = (job.applicants || []).find((item) => item.userId === state.user.id);
  const canComplete = job.status === "assigned" && (isMine || myApp?.status === "approved");
  const canReview = job.status === "completed" && isMine && job.acceptedWorker?.id && !job.reviewedByViewer;
  const locationText = job.locationLocked ? "Location unlocks after approval" : job.location || "Location shared";
  const mapLink = !job.locationLocked && job.lat && job.lng
    ? `<a class="pill map-link" href="https://www.google.com/maps?q=${encodeURIComponent(`${job.lat},${job.lng}`)}" target="_blank" rel="noreferrer">Open map</a>`
    : "";
  const applicantList = (job.applicants || []).map((applicant) => `
    <div class="applicant-row">
      <div class="brand-row compact">
        ${avatarHTML(applicant.user, "small-avatar")}
        <div>
          <strong>${escapeHTML(applicant.user?.name || "Applicant")}</strong>
          <span>${escapeHTML(applicant.note || "I can help with this task.")}</span>
        </div>
      </div>
      <div class="applicant-actions">
        <span class="pill ${applicant.status === "approved" ? "good" : applicant.status === "rejected" ? "high" : ""}">${escapeHTML(applicant.status)}</span>
        ${applicant.status === "pending" ? `
          <button class="btn small primary" type="button" data-approve-applicant="${escapeHTML(job.id)}" data-user-id="${escapeHTML(applicant.userId)}">Approve</button>
          <button class="btn small subtle" type="button" data-reject-applicant="${escapeHTML(job.id)}" data-user-id="${escapeHTML(applicant.userId)}">Reject</button>
        ` : ""}
        ${applicant.status === "approved" && applicant.chatId ? `
          <button class="btn small dark" type="button" data-open-chat="${escapeHTML(applicant.chatId)}">Chat</button>
        ` : ""}
      </div>
    </div>
  `).join("");

  return `
    <article class="job-card">
      <div class="job-top">
        <div>
          <div class="eyebrow"><span class="category-dot ${escapeHTML(category)}"></span> ${escapeHTML(category)}</div>
          <h3>${escapeHTML(job.title)}</h3>
          <p>${escapeHTML(job.description)}</p>
          ${job.image ? `<img class="job-photo" src="${escapeHTML(job.image)}" alt="Task image">` : ""}
        </div>
        <div class="amount">${money(job.budget)}</div>
      </div>
      <div class="pill-row">
        ${job.status !== "open" ? `<span class="pill good">${escapeHTML(job.status)}</span>` : ""}
        ${priority !== "low" ? `<span class="pill ${priority}">${priority === "high" ? "Top match" : "Good match"}</span>` : ""}
        <span class="pill ${job.locationLocked ? "locked" : "moneyless"}">${escapeHTML(locationText)}</span>
        ${mapLink}
        <span class="pill">${escapeHTML(job.urgency || "Flexible")}</span>
        ${(match.reasons || []).map((reason) => `<span class="pill">${escapeHTML(reason)}</span>`).join("")}
      </div>
      <div class="hero-actions">
        <button class="btn small subtle" type="button" data-save-job="${escapeHTML(job.id)}">${job.saved ? "Saved" : "Save"}</button>
        ${!isMine ? `<button class="btn small ghost" type="button" data-report-job="${escapeHTML(job.id)}">Report</button>` : ""}
        ${isMine ? `
          <div class="applicant-panel">
            <strong>Applicants</strong>
            ${applicantList || "<div class='meta'>No applicants yet</div>"}
          </div>
        ` : myApp ? `
          ${myApp.status === "approved" && myApp.chatId
            ? `<button class="btn small dark" data-open-chat="${escapeHTML(myApp.chatId)}">Chat with poster</button>`
            : `<button class="btn small subtle" disabled>Request ${escapeHTML(myApp.status)}</button>`}
        ` : job.status === "open" ? `
          <button class="btn small primary" data-apply-job="${escapeHTML(job.id)}">Request to accept</button>
        ` : `<button class="btn small subtle" disabled>Already assigned</button>`}
        ${canComplete ? `<button class="btn small primary" type="button" data-complete-job="${escapeHTML(job.id)}">Mark complete</button>` : ""}
        ${canReview ? `<button class="btn small dark" type="button" data-review-job="${escapeHTML(job.id)}">Review worker</button>` : ""}
      </div>
    </article>
  `;
}

function renderExchange() {
  return `
    <section class="section">
      <section class="hero-card">
        <div class="kicker">Skill exchange</div>
        <h2>Trade knowledge, not money.</h2>
        <p>You teach what you know. They teach what you want. Mutual matches rise first.</p>
      </section>

      <section class="profile-block">
        <div class="panel-head">
          <div>
            <div class="eyebrow">Your swap profile</div>
            <h2>Teach and learn</h2>
          </div>
        </div>
        <form data-form="skills">
          <label class="field">
            <span>I can teach</span>
            <input class="input" name="skillsTeach" value="${escapeHTML((state.user.skillsTeach || []).join(", "))}">
          </label>
          <label class="field">
            <span>I want to learn</span>
            <input class="input" name="skillsLearn" value="${escapeHTML((state.user.skillsLearn || []).join(", "))}">
          </label>
          <button class="btn primary full" type="submit">Update skills</button>
        </form>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div>
            <div class="eyebrow">Recommended swaps</div>
            <h2>Matched members</h2>
          </div>
        </div>
        <div class="stack">
          ${state.matches.length ? state.matches.map(renderMatchCard).join("") : `<div class="empty">Add more teach and learn skills to find matches.</div>`}
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div>
            <div class="eyebrow">Requests</div>
            <h2>Swap offers</h2>
          </div>
        </div>
        <div class="stack">
          ${state.offers.length ? state.offers.map(renderOffer).join("") : `<div class="empty">No swap offers yet.</div>`}
        </div>
      </section>
    </section>
  `;
}

function renderMatchCard(match) {
  const user = match.user;
  const teach = match.youCanTeach?.[0] || state.user.skillsTeach?.[0] || "";
  const learn = match.theyCanTeach?.[0] || user.skillsTeach?.[0] || "";
  return `
    <article class="match-card">
      <div class="match-top">
        <div class="brand-row">
          ${avatarHTML(user)}
          <div>
            <h3>${escapeHTML(user.name)}</h3>
            <p>${escapeHTML(user.headline || user.location || "TaskLocal member")}</p>
          </div>
        </div>
        <div class="match-score">${match.score}</div>
      </div>
      <div class="swap-line">
        <div class="swap-step"><strong>You teach</strong><span>${match.youCanTeach.length ? match.youCanTeach.map(escapeHTML).join(", ") : "Something from your profile"}</span></div>
        <div class="swap-step"><strong>You learn</strong><span>${match.theyCanTeach.length ? match.theyCanTeach.map(escapeHTML).join(", ") : "Something they teach"}</span></div>
      </div>
      <div class="pill-row">
        ${match.mutual ? `<span class="pill moneyless">Two-way swap</span>` : ""}
        ${(match.reasons || []).map((reason) => `<span class="pill">${escapeHTML(reason)}</span>`).join("")}
      </div>
      <div class="hero-actions">
        <button class="btn small primary" data-offer-user="${escapeHTML(user.id)}" data-teach="${escapeHTML(teach)}" data-learn="${escapeHTML(learn)}">Offer swap</button>
      </div>
    </article>
  `;
}

function renderOffer(offer) {
  const other = offer.fromUserId === state.user.id ? offer.toUser : offer.fromUser;
  return `
    <article class="notice-card">
      <div class="offer-row" style="flex-direction:column; gap:8px; align-items:flex-start;">
        <div style="display:flex; justify-content:space-between; width:100%">
          <div>
            <div class="eyebrow">${escapeHTML(offer.status)}</div>
            <h3>${escapeHTML(other?.name || "Skill partner")}</h3>
            <p>${escapeHTML(offer.teachSkill)} for ${escapeHTML(offer.learnSkill)}</p>
          </div>
          <span class="pill moneyless">No money</span>
        </div>
        <div style="display:flex; gap:8px;">
          ${offer.status === 'pending' && offer.toUserId === state.user.id ? `
            <button class="btn small primary" data-offer-action="accepted" data-offer-id="${escapeHTML(offer.id)}">Accept</button>
            <button class="btn small subtle" data-offer-action="declined" data-offer-id="${escapeHTML(offer.id)}">Decline</button>
          ` : ""}
          ${offer.status === 'accepted' ? `
            <button class="btn small dark" data-open-chat="${escapeHTML(`swap:${offer.id}`)}">Chat</button>
            <button class="btn small primary" data-offer-action="completed" data-offer-id="${escapeHTML(offer.id)}">Complete</button>
          ` : ""}
        </div>
      </div>
    </article>
  `;
}

function renderProfile() {
  const notifications = state.feed?.notifications || [];
  return `
    <section class="section">
      <section class="profile-block">
        <div class="brand-row">
          ${avatarHTML(state.user)}
          <div>
            <h2>${escapeHTML(state.user.name)}</h2>
            <p class="meta">${escapeHTML(state.user.headline || "TaskLocal member")}</p>
          </div>
        </div>
        <div class="pill-row">
          <span class="pill">${escapeHTML(state.user.location || "Nearby")}</span>
          <span class="pill">${escapeHTML(state.user.availability || "Flexible")}</span>
          <span class="pill">${Number(state.user.rating || 0).toFixed(1)} rating</span>
        </div>
        <div class="photo-editor">
          <label class="btn subtle small">
            Change photo
            <input class="visually-hidden" type="file" accept="image/png,image/jpeg,image/webp" data-profile-photo>
          </label>
          ${state.user.profilePhoto ? `<button class="btn ghost small" data-remove-photo>Remove photo</button>` : ""}
        </div>
      </section>

      <section class="profile-block">
        <div class="panel-head">
          <div>
            <div class="eyebrow">Profile</div>
            <h2>Public details</h2>
          </div>
        </div>
        <form data-form="profile">
          <label class="field">
            <span>Name</span>
            <input class="input" name="name" value="${escapeHTML(state.user.name || "")}">
          </label>
          <label class="field">
            <span>Headline</span>
            <input class="input" name="headline" value="${escapeHTML(state.user.headline || "")}">
          </label>
          <div class="two-col">
            <label class="field">
              <span>Area</span>
              <input class="input" name="location" value="${escapeHTML(state.user.location || "")}">
            </label>
            <label class="field">
              <span>Available</span>
              <input class="input" name="availability" value="${escapeHTML(state.user.availability || "Flexible")}">
            </label>
          </div>
          <label class="field">
            <span>Bio</span>
            <textarea class="textarea" name="bio">${escapeHTML(state.user.bio || "")}</textarea>
          </label>
          <button class="btn primary full" type="submit">Save profile</button>
        </form>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div>
            <div class="eyebrow">Notifications</div>
            <h2>Skill-matched alerts</h2>
          </div>
          <div class="panel-actions">
            <button class="btn small subtle" data-enable-alerts>Enable</button>
            <button class="btn small ghost" data-read-alerts>Read all</button>
          </div>
        </div>
        <div class="stack">
          ${notifications.length ? notifications.map((notice) => `
            <article class="notice-card">
              <div class="notice-top">
                <div>
                  <div class="eyebrow">${escapeHTML(notice.meta?.category || notice.type)}</div>
                  <h3>${escapeHTML(notice.title)}</h3>
                  <p>${escapeHTML(notice.body)}</p>
                </div>
                ${notice.read ? "" : `<span class="pill high">New</span>`}
              </div>
            </article>
          `).join("") : `<div class="empty">No alerts yet.</div>`}
        </div>
      </section>

      ${renderHistoryPanel()}

      <button class="btn dark full" data-logout>Sign out</button>
      <button class="btn danger full" data-delete-account>Delete account</button>
    </section>
  `;
}

function stat(label, value) {
  return `<div class="stat"><strong>${escapeHTML(value)}</strong><span class="meta">${escapeHTML(label)}</span></div>`;
}

function renderSkillSuggestion(item) {
  return `
    <article class="notice-card">
      <div class="notice-top">
        <div>
          <div class="eyebrow">${escapeHTML(item.teacher.location || "Nearby")}</div>
          <h3>${escapeHTML(item.skill)}</h3>
          <p>${escapeHTML(item.reason)}</p>
        </div>
        <span class="pill moneyless">Swap</span>
      </div>
    </article>
  `;
}

function renderHistoryPanel() {
  const history = state.history || {};
  const posted = history.posted || [];
  const worked = history.worked || [];
  const saved = history.saved || [];
  const completed = history.completed || [];
  const reviews = history.reviews || [];
  return `
    <section class="panel">
      <div class="panel-head">
        <div>
          <div class="eyebrow">Work history</div>
          <h2>Previous jobs and saved tasks</h2>
        </div>
      </div>
      <div class="history-grid">
        ${stat("Posted", posted.length)}
        ${stat("Worked", worked.length)}
        ${stat("Saved", saved.length)}
        ${stat("Completed", completed.length)}
      </div>
      <div class="history-list">
        ${[...completed, ...posted, ...worked, ...saved]
          .filter((job, index, list) => job && list.findIndex((item) => item.id === job.id) === index)
          .slice(0, 5)
          .map(renderHistoryJob)
          .join("") || `<div class="empty">Your job history will appear here.</div>`}
      </div>
      <div class="history-list">
        ${reviews.slice(0, 3).map((review) => `
          <article class="history-item">
            <strong>${Number(review.rating || 0).toFixed(1)}/5 rating</strong>
            <span>${escapeHTML(review.comment || "No written comment")}</span>
          </article>
        `).join("")}
      </div>
    </section>
  `;
}

function renderHistoryJob(job) {
  return `
    <article class="history-item">
      <strong>${escapeHTML(job.title)}</strong>
      <span>${escapeHTML(job.status)} · ${money(job.budget)} · ${escapeHTML(job.urgency || "Flexible")}</span>
    </article>
  `;
}

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

async function login(payload) {
  const data = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(payload)
  });
  saveSession(data);
  toast("Signed in.", "success");
  await loadAll();
  render();
}

async function requestSignupOtp(payload) {
  const email = cleanEmail(payload.email);
  const data = await api("/api/auth/signup/request-otp", {
    method: "POST",
    body: JSON.stringify({ ...payload, email })
  });
  state.signupDraft = { ...payload, email };
  state.signupOtpSentTo = email;
  toast(data.message || "Signup OTP sent.", "success");
  render();
}

async function verifySignupOtp(payload) {
  const data = await api("/api/auth/signup/verify-otp", {
    method: "POST",
    body: JSON.stringify(payload)
  });
  saveSession(data);
  state.signupDraft = null;
  state.signupOtpSentTo = "";
  toast("Account created and verified.", "success");
  await loadAll();
  render();
}

async function requestOtp(email) {
  const targetEmail = cleanEmail(email);
  const data = await api("/api/auth/request-otp", {
    method: "POST",
    body: JSON.stringify({ email: targetEmail })
  });
  state.otpSentTo = targetEmail;
  toast(data.message || "OTP sent.", "success");
  render();
}

async function verifyOtp(payload) {
  const data = await api("/api/auth/verify-otp", {
    method: "POST",
    body: JSON.stringify(payload)
  });
  saveSession(data);
  state.otpSentTo = "";
  toast("OTP verified.", "success");
  await loadAll();
  render();
}

function imageFileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith("image/")) {
      reject(new Error("Choose a valid image file."));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("Could not load image."));
      image.onload = () => {
        const maxSize = 512;
        const ratio = Math.min(1, maxSize / image.width, maxSize / image.height);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * ratio));
        canvas.height = Math.max(1, Math.round(image.height * ratio));
        const ctx = canvas.getContext("2d");
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

async function saveProfilePhoto(profilePhoto) {
  const result = await api("/api/me", {
    method: "PATCH",
    body: JSON.stringify({ profilePhoto })
  });
  state.user = result.user;
  localStorage.setItem("tasklocal_user", JSON.stringify(result.user));
  await loadFeed();
  render();
}

async function loadAll() {
  state.loading = true;
  render();
  try {
    await Promise.all([loadFeed(), loadJobs(), loadExchange(), loadHistory()]);
  } finally {
    state.loading = false;
  }
}

async function loadFeed() {
  const data = await api("/api/feed");
  state.feed = data;
  maybeShowLocalAlerts(data.notifications || []);
}

async function loadJobs() {
  const params = new URLSearchParams();
  if (state.search) params.set("search", state.search);
  if (state.jobFilters.category) params.set("category", state.jobFilters.category);
  if (state.jobFilters.urgency) params.set("urgency", state.jobFilters.urgency);
  if (state.jobFilters.saved) params.set("saved", "1");
  const query = params.toString() ? `?${params.toString()}` : "";
  const data = await api(`/api/jobs${query}`);
  state.jobs = data.jobs || [];
}

async function loadExchange() {
  const [matches, offers] = await Promise.all([
    api("/api/exchanges/matches"),
    api("/api/exchanges/offers")
  ]);
  state.matches = matches.matches || [];
  state.offers = offers.offers || [];
}

async function loadHistory() {
  const data = await api("/api/jobs/history");
  state.history = data;
}

async function refreshUser() {
  const data = await api("/api/me");
  state.user = data.user;
  localStorage.setItem("tasklocal_user", JSON.stringify(data.user));
}

async function maybeShowLocalAlerts(notifications) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const shownKey = "tasklocal_shown_alerts";
  const shown = new Set(readJSON(shownKey) || []);
  for (const notice of notifications.filter((item) => !item.read).slice(0, 2)) {
    if (shown.has(notice.id)) continue;
    new Notification(notice.title, { body: notice.body, tag: notice.id });
    shown.add(notice.id);
  }
  localStorage.setItem(shownKey, JSON.stringify([...shown].slice(-40)));
}

async function openChatWindow(chatId) {
  document.getElementById("chat-overlay")?.remove();
  state.activeChatId = chatId;
  state.chatPeer = null;
  state.chatMessages = [];

  const overlay = document.createElement("div");
  overlay.id = "chat-overlay";
  overlay.className = "chat-overlay";
  overlay.innerHTML = `
    <section class="chat-window" aria-label="Realtime chat">
      <header class="chat-header">
        <div>
          <div class="eyebrow">Realtime chat</div>
          <h3 data-chat-title>Opening chat...</h3>
        </div>
        <div class="chat-header-actions">
          <button class="btn small ghost" data-report-chat type="button">Report</button>
          <button class="btn small subtle" data-block-peer type="button">Block</button>
          <button class="btn small dark" id="close-chat" type="button">Close</button>
        </div>
      </header>
      <div id="chat-messages" class="chat-messages">
        <div class="loading"><div class="spinner"></div></div>
      </div>
      <form id="chat-form" class="chat-form">
        <input class="input" type="text" id="chat-input" placeholder="Type a message..." maxlength="1000" autocomplete="off" required>
        <button class="btn primary" type="submit">Send</button>
      </form>
    </section>
  `;
  document.body.appendChild(overlay);

  document.getElementById("close-chat").onclick = () => {
    overlay.remove();
    state.activeChatId = null;
    state.chatPeer = null;
  };

  document.getElementById("chat-form").onsubmit = (event) => {
    event.preventDefault();
    const input = document.getElementById("chat-input");
    const text = input.value.trim();
    if (!text) return;
    if (!state.socket?.connected) {
      connectSocket();
      toast("Reconnecting chat. Try again in a moment.", "info");
      return;
    }

    input.value = "";
    state.socket.emit("sendMessage", { chatId: state.activeChatId, text }, (ack) => {
      if (!ack?.ok) toast(ack?.message || "Message could not be sent.", "error");
    });
  };

  try {
    const data = await api(`/api/chat/${encodeURIComponent(chatId)}`);
    state.chatMessages = data.messages || [];
    state.chatPeer = data.peer || null;
    document.querySelector("[data-chat-title]").textContent = state.chatPeer?.name || data.chat?.title || "Chat";
    renderChatMessages();
    if (state.socket) {
      state.socket.emit("joinChat", chatId, (ack) => {
        if (!ack?.ok) toast(ack?.message || "Could not join chat.", "error");
      });
    }
  } catch (err) {
    document.querySelector("[data-chat-title]").textContent = "Chat unavailable";
    state.chatMessages = [];
    renderChatMessages();
    toast(err.message || "Could not load chat.", "error");
  }
}

document.addEventListener("click", async (event) => {
  const authMode = event.target.closest("[data-auth-mode]");
  if (authMode) {
    state.authMode = authMode.dataset.authMode;
    state.otpSentTo = "";
    state.signupOtpSentTo = "";
    render();
    return;
  }

  const authMethod = event.target.closest("[data-auth-method]");
  if (authMethod) {
    state.authMethod = authMethod.dataset.authMethod;
    state.otpSentTo = "";
    render();
    return;
  }

  if (event.target.closest("[data-edit-signup]")) {
    state.signupOtpSentTo = "";
    render();
    return;
  }

  const route = event.target.closest("[data-route]");
  if (route) {
    setRoute(route.dataset.route);
    return;
  }

  const apply = event.target.closest("[data-apply-job]");
  if (apply) {
    try {
      await api(`/api/jobs/${apply.dataset.applyJob}/apply`, {
        method: "POST",
        body: JSON.stringify({ note: "I can help with this task." })
      });
      toast("Application sent.", "success");
      await loadJobs();
      render();
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  const saveJob = event.target.closest("[data-save-job]");
  if (saveJob) {
    try {
      const result = await api(`/api/jobs/${saveJob.dataset.saveJob}/save`, {
        method: "POST",
        body: JSON.stringify({})
      });
      toast(result.saved ? "Job saved." : "Removed from saved jobs.", "success");
      await Promise.all([loadFeed(), loadJobs(), loadHistory()]);
      render();
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  const reportJob = event.target.closest("[data-report-job]");
  if (reportJob) {
    const reason = window.prompt("What should our safety team review?");
    if (!reason) return;
    try {
      await api("/api/reports", {
        method: "POST",
        body: JSON.stringify({ targetType: "job", targetId: reportJob.dataset.reportJob, reason })
      });
      toast("Report submitted. Thank you.", "success");
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  const completeJob = event.target.closest("[data-complete-job]");
  if (completeJob) {
    if (!window.confirm("Mark this job as completed?")) return;
    try {
      await api(`/api/jobs/${completeJob.dataset.completeJob}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: "completed" })
      });
      toast("Job marked complete.", "success");
      await Promise.all([loadFeed(), loadJobs(), loadHistory()]);
      render();
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  const reviewJob = event.target.closest("[data-review-job]");
  if (reviewJob) {
    const rating = Number(window.prompt("Rate the worker from 1 to 5"));
    if (!Number.isFinite(rating)) return;
    const comment = window.prompt("Add a short review") || "";
    try {
      await api(`/api/jobs/${reviewJob.dataset.reviewJob}/review`, {
        method: "POST",
        body: JSON.stringify({ rating, comment })
      });
      toast("Review posted.", "success");
      await Promise.all([refreshUser(), loadFeed(), loadJobs(), loadHistory()]);
      render();
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  const useLocation = event.target.closest("[data-use-location]");
  if (useLocation) {
    const form = useLocation.closest("form[data-form='job']");
    if (!navigator.geolocation) {
      toast("GPS is not available in this browser.", "error");
      return;
    }

    try {
      state.jobDraft = { ...state.jobDraft, ...formData(form) };
      const position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 60000
        });
      });
      const lat = position.coords.latitude.toFixed(6);
      const lng = position.coords.longitude.toFixed(6);
      state.jobDraft.lat = lat;
      state.jobDraft.lng = lng;
      if (!String(state.jobDraft.location || "").trim()) {
        state.jobDraft.location = `Pinned location ${lat}, ${lng}`;
      }
      toast("GPS location pinned.", "success");
      render();
    } catch (err) {
      toast("Could not read current location.", "error");
    }
    return;
  }

  if (event.target.closest("[data-ai-preview]")) {
    const form = event.target.closest("form[data-form='job']");
    state.jobDraft = formData(form);
    try {
      const data = await api("/api/ai/task-preview", {
        method: "POST",
        body: JSON.stringify(state.jobDraft)
      });
      state.aiPreview = data.preview;
      toast("AI route preview ready.", "success");
      render();
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  if (event.target.closest("[data-apply-ai-preview]")) {
    if (state.aiPreview) {
      state.jobDraft.category = state.aiPreview.ai.primaryCategory;
      state.jobDraft.budget = String(state.aiPreview.suggestedBudget.recommended);
      toast("AI category and budget applied.", "success");
      render();
    }
    return;
  }

  const offer = event.target.closest("[data-offer-user]");
  if (offer) {
    try {
      await api("/api/exchanges/offers", {
        method: "POST",
        body: JSON.stringify({
          toUserId: offer.dataset.offerUser,
          teachSkill: offer.dataset.teach || "A skill from my profile",
          learnSkill: offer.dataset.learn || "A skill from your profile",
          note: "Let's exchange skills without money."
        })
      });
      toast("Swap request sent.", "success");
      await loadExchange();
      render();
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  const enableAlerts = event.target.closest("[data-enable-alerts]");
  if (enableAlerts && "Notification" in window) {
    const permission = await Notification.requestPermission();
    toast(permission === "granted" ? "Alerts enabled." : "Alerts not enabled.", permission === "granted" ? "success" : "error");
    return;
  }

  if (event.target.closest("[data-read-alerts]")) {
    try {
      await api("/api/notifications/read-all", {
        method: "POST",
        body: JSON.stringify({})
      });
      toast("Alerts marked as read.", "success");
      await loadFeed();
      render();
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  if (event.target.closest("[data-report-chat]")) {
    if (!state.chatPeer?.id) return;
    const reason = window.prompt("What message or behavior should we review?");
    if (!reason) return;
    try {
      await api("/api/reports", {
        method: "POST",
        body: JSON.stringify({ targetType: "user", targetId: state.chatPeer.id, reason, details: `Chat ${state.activeChatId}` })
      });
      toast("Report submitted. Thank you.", "success");
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  if (event.target.closest("[data-block-peer]")) {
    if (!state.chatPeer?.id || !window.confirm(`Block ${state.chatPeer.name || "this user"}?`)) return;
    try {
      await api(`/api/users/${state.chatPeer.id}/block`, {
        method: "POST",
        body: JSON.stringify({})
      });
      document.getElementById("chat-overlay")?.remove();
      state.activeChatId = null;
      state.chatPeer = null;
      toast("User blocked.", "success");
      await Promise.all([loadFeed(), loadJobs(), loadExchange()]);
      render();
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  if (event.target.closest("[data-remove-photo]")) {
    try {
      await saveProfilePhoto("");
      toast("Profile photo removed.", "success");
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  if (event.target.closest("[data-logout]")) {
    clearSession();
    state.authMode = "login";
    render();
    return;
  }

  if (event.target.closest("[data-delete-account]")) {
    const confirmation = window.prompt("Type DELETE to permanently delete your account and personal data.");
    if (confirmation !== "DELETE") return;
    try {
      await api("/api/me", {
        method: "DELETE"
      });
      clearSession();
      toast("Account deleted.", "success");
      render();
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  const approve = event.target.closest("[data-approve-applicant]");
  if (approve) {
    try {
      await api(`/api/jobs/${approve.dataset.approveApplicant}/applicants/${approve.dataset.userId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "approved" })
      });
      toast("Applicant approved.", "success");
      await loadJobs();
      render();
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  const reject = event.target.closest("[data-reject-applicant]");
  if (reject) {
    try {
      await api(`/api/jobs/${reject.dataset.rejectApplicant}/applicants/${reject.dataset.userId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "rejected" })
      });
      toast("Applicant rejected.", "info");
      await loadJobs();
      render();
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  const openChat = event.target.closest("[data-open-chat]");
  if (openChat) {
    await openChatWindow(openChat.dataset.openChat);
    return;
  }

  const offerAction = event.target.closest("[data-offer-action]");
  if (offerAction) {
    try {
      await api(`/api/exchanges/offers/${offerAction.dataset.offerId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: offerAction.dataset.offerAction })
      });
      toast(`Swap ${offerAction.dataset.offerAction}.`, "success");
      await loadExchange();
      render();
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }
});

document.addEventListener("submit", async (event) => {
  const form = event.target.closest("form[data-form]");
  if (!form) return;
  event.preventDefault();
  const data = formData(form);

  try {
    if (form.dataset.form === "login") {
      await login(data);
    }

    if (form.dataset.form === "otp-login") {
      const email = String(data.email || "").trim();
      if (!state.otpSentTo || state.otpSentTo !== email || !data.otp) {
        await requestOtp(email);
      } else {
        await verifyOtp({ email, otp: data.otp });
      }
    }

    if (form.dataset.form === "register") {
      const email = cleanEmail(data.email || state.signupOtpSentTo);
      if (!state.signupOtpSentTo || state.signupOtpSentTo !== email || !data.otp) {
        await requestSignupOtp(data);
      } else {
        await verifySignupOtp({ email, otp: data.otp });
      }
    }

    if (form.dataset.form === "job") {
      state.jobDraft = data;
      if (!data.image) throw new Error("Add a job image before posting.");
      if (!String(data.location || "").trim()) throw new Error("Add the exact job location before posting.");
      const result = await api("/api/jobs", {
        method: "POST",
        body: JSON.stringify(data)
      });
      toast(result.message || "Task posted.", "success");
      form.reset();
      state.jobDraft = {};
      state.aiPreview = null;
      await Promise.all([loadFeed(), loadJobs()]);
      render();
    }

    if (form.dataset.form === "skills") {
      const result = await api("/api/me", {
        method: "PATCH",
        body: JSON.stringify(data)
      });
      state.user = result.user;
      localStorage.setItem("tasklocal_user", JSON.stringify(result.user));
      toast("Skills updated.", "success");
      await Promise.all([loadFeed(), loadExchange(), loadJobs()]);
      render();
    }

    if (form.dataset.form === "profile") {
      const result = await api("/api/me", {
        method: "PATCH",
        body: JSON.stringify(data)
      });
      state.user = result.user;
      localStorage.setItem("tasklocal_user", JSON.stringify(result.user));
      toast("Profile saved.", "success");
      await loadFeed();
      render();
    }
  } catch (err) {
    toast(err.message, "error");
  }
});

document.addEventListener("input", async (event) => {
  const jobForm = event.target.closest("form[data-form='job']");
  if (jobForm) {
    state.jobDraft = { ...state.jobDraft, ...formData(jobForm) };
    state.aiPreview = null;
  }

  if (!event.target.matches("[data-search-jobs]")) return;
  state.search = event.target.value;
  clearTimeout(state.searchTimer);
  state.searchTimer = setTimeout(async () => {
    await loadJobs();
    render();
  }, 250);
});

document.addEventListener("change", async (event) => {
  if (event.target.matches("[data-job-filter]")) {
    const key = event.target.dataset.jobFilter;
    state.jobFilters[key] = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    try {
      await loadJobs();
      render();
    } catch (err) {
      toast(err.message, "error");
    }
    return;
  }

  if (event.target.matches("[data-job-image]")) {
    const file = event.target.files?.[0];
    if (file) {
      try {
        const form = event.target.closest("form[data-form='job']");
        if (form) state.jobDraft = { ...state.jobDraft, ...formData(form) };
        state.jobDraft.image = await imageFileToDataUrl(file);
        render();
      } catch (err) {
        toast(err.message, "error");
      }
    }
    return;
  }

  if (!event.target.matches("[data-profile-photo]")) return;
  const file = event.target.files?.[0];
  if (!file) return;

  try {
    const profilePhoto = await imageFileToDataUrl(file);
    await saveProfilePhoto(profilePhoto);
    toast("Profile photo updated.", "success");
  } catch (err) {
    toast(err.message, "error");
  }
});

window.addEventListener("hashchange", async () => {
  state.route = getRoute();
  if (state.token) {
    if (state.route === "jobs") await loadJobs();
    if (state.route === "exchange") await loadExchange();
    if (state.route === "profile") await loadHistory();
  }
  render();
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.getRegistrations()
    .then((registrations) => registrations.forEach((registration) => registration.unregister()))
    .catch(() => {});
}

if ("caches" in window) {
  caches.keys()
    .then((keys) => keys.filter((key) => key.startsWith("tasklocal")).forEach((key) => caches.delete(key)))
    .catch(() => {});
}

(async function boot() {
  render();
  if (state.token) {
    try {
      await refreshUser();
      connectSocket();
      await loadAll();
    } catch {
      clearSession();
      toast("Please sign in again.", "error");
    }
    render();
  }
})();
