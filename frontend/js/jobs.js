/* ============================================================
   jobs.js — TaskLocal Job Management v4
   ============================================================ */

let selectedLat = null, selectedLng = null;
let map = null, userLat = null, userLng = null, marker = null;
let allJobs = [];
let savedJobIds = new Set();
let notificationsState = [];

const currentUser = JSON.parse(localStorage.getItem("user") || "{}");

function authHeaders(json = false) {
  const token = localStorage.getItem("token");
  return {
    ...(json ? { "Content-Type": "application/json" } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

function formatCurrency(value) {
  return `₹${Number(value || 0).toLocaleString("en-IN")}`;
}

function formatDateLabel(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString([], { day: "numeric", month: "short" });
}

function formatTimeAgo(value) {
  const date = value instanceof Date ? value : new Date(value);
  const s = Math.floor((new Date() - date) / 1000);
  if (isNaN(s) || s < 0) return "";
  if (s < 60) return "Just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function getDistance(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function escapeHtml(str) {
  if (str === undefined || str === null) return "";
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function updatePayPreview() {
  const price = Number(document.getElementById("price")?.value || 0);
  const preview = document.getElementById("payPreviewValue");
  if (!preview) return;

  if (!price) {
    preview.textContent = "Enter a budget to see payout details";
    return;
  }

  const fee = Math.round(price * 0.08);
  const total = price + fee;
  preview.textContent = `${formatCurrency(price)} + ${formatCurrency(fee)} fee = ${formatCurrency(total)}`;
}

/* ── MAP INIT ── */
function initMap() {
  const mapEl = document.getElementById("map");
  if (!mapEl) return;

  map = L.map("map").setView([28.6139, 77.2090], 12);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "© OpenStreetMap"
  }).addTo(map);

  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(pos => {
      userLat = pos.coords.latitude;
      userLng = pos.coords.longitude;
      selectedLat = userLat;
      selectedLng = userLng;
      map.setView([userLat, userLng], 14);
      placeMarker(userLat, userLng);
      const hint = document.getElementById("mapHint");
      if (hint) hint.innerHTML = '<i class="fa-solid fa-circle-check" style="color:var(--success)"></i> Location detected automatically';
      filterJobs();
    }, () => {});
  }

  map.on("click", e => {
    selectedLat = e.latlng.lat;
    selectedLng = e.latlng.lng;
    placeMarker(selectedLat, selectedLng);
    const loc = document.getElementById("location");
    if (loc && !loc.value) loc.value = `${selectedLat.toFixed(4)}, ${selectedLng.toFixed(4)}`;
    const hint = document.getElementById("mapHint");
    if (hint) hint.innerHTML = '<i class="fa-solid fa-location-dot" style="color:var(--accent)"></i> Location pinned';
  });
}

function placeMarker(lat, lng) {
  if (!map) return;
  if (marker) map.removeLayer(marker);
  const icon = L.divIcon({
    className: "",
    html: `<div style="width:24px;height:24px;background:#FF4F1F;border-radius:50%;border:3px solid #fff;box-shadow:0 2px 12px rgba(255,79,31,0.55);"></div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
  marker = L.marker([lat, lng], { icon }).addTo(map);
}

/* ── IMAGE PREVIEW ── */
function initImagePreview() {
  const input = document.getElementById("image");
  const preview = document.getElementById("imagePreview");
  if (!input || !preview) return;

  input.addEventListener("change", () => {
    const file = input.files[0];
    if (!file) {
      preview.style.display = "none";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toastWarn("Max image size is 5 MB.");
      input.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = e => {
      preview.src = e.target.result;
      preview.style.display = "block";
    };
    reader.readAsDataURL(file);
  });
}

function compressImage(file, maxPx = 960, quality = 0.78) {
  return new Promise(resolve => {
    const reader = new FileReader();
    reader.onload = e => {
      const img = new Image();
      img.onload = () => {
        let { width: w, height: h } = img;
        if (w > maxPx) {
          h = Math.round(h * maxPx / w);
          w = maxPx;
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        canvas.toBlob(blob => resolve(blob), "image/jpeg", quality);
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ── POST JOB ── */
async function postJob() {
  if (!selectedLat || !selectedLng) {
    toastWarn("Please click the map to set job location.");
    document.getElementById("map")?.scrollIntoView({ behavior: "smooth" });
    return;
  }

  const title = document.getElementById("title").value.trim();
  const category = document.getElementById("category").value;
  const description = document.getElementById("description").value.trim();
  const price = document.getElementById("price").value;
  const urgency = document.getElementById("urgency").value;
  const preferredTime = document.getElementById("preferredTime").value;
  const deadline = document.getElementById("deadline").value;
  const location = document.getElementById("location").value.trim();
  const file = document.getElementById("image").files[0];

  if (!title) { toastError("Job title is required."); return; }
  if (!description) { toastError("Please add a description."); return; }
  if (!price || isNaN(price) || Number(price) <= 0) { toastError("Enter a valid budget amount."); return; }

  const btn = document.querySelector(".card button[onclick=\"postJob()\"]");
  const restore = btn ? setButtonLoading(btn, "Posting...") : () => {};
  startProgress();

  const formData = new FormData();
  formData.append("title", title);
  formData.append("category", category);
  formData.append("description", description);
  formData.append("price", price);
  formData.append("urgency", urgency);
  formData.append("preferredTime", preferredTime);
  if (deadline) formData.append("deadline", deadline);
  formData.append("location", location || `${selectedLat.toFixed(4)}, ${selectedLng.toFixed(4)}`);
  formData.append("lat", selectedLat);
  formData.append("lng", selectedLng);

  if (file) {
    const compressed = await compressImage(file);
    formData.append("image", compressed, "job.jpg");
  }

  try {
    const res = await fetch(`${API}/api/jobs`, {
      method: "POST",
      headers: authHeaders(),
      body: formData,
    });
    const data = await res.json();

    if (!res.ok) {
      setProgress(0);
      toastError(data.message || "Failed to post job.");
      return;
    }

    completeProgress();
    toastSuccess("Job posted and added to your workboard.");
    clearForm();
    await Promise.all([loadJobs(), loadWorkboard(), loadNotifications()]);
    const body = document.getElementById("postJobBody");
    const icon = document.getElementById("postToggleIcon");
    if (body) {
      body.style.maxHeight = "0";
      if (typeof postOpen !== "undefined") postOpen = false;
    }
    if (icon) icon.style.transform = "rotate(0)";
  } catch {
    setProgress(0);
    toastError("Could not connect to server.");
  } finally {
    restore();
  }
}

function clearForm() {
  ["title", "description", "price", "location", "deadline"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });
  const urgency = document.getElementById("urgency");
  const preferredTime = document.getElementById("preferredTime");
  if (urgency) urgency.value = "normal";
  if (preferredTime) preferredTime.value = "any";

  const img = document.getElementById("image");
  const preview = document.getElementById("imagePreview");
  if (img) img.value = "";
  if (preview) {
    preview.src = "";
    preview.style.display = "none";
  }
  if (marker && map) {
    map.removeLayer(marker);
    marker = null;
  }
  selectedLat = null;
  selectedLng = null;
  const hint = document.getElementById("mapHint");
  if (hint) hint.innerHTML = '<i class="fa-solid fa-location-crosshairs"></i> Click the map to pin exact location';
  updatePayPreview();
}

/* ── SAVED JOBS + NOTIFICATIONS ── */
async function loadSavedJobs() {
  try {
    const res = await fetch(`${API}/api/saved-jobs`, { headers: authHeaders() });
    if (!res.ok) return [];
    const jobs = await res.json();
    savedJobIds = new Set(jobs.map(job => job._id));
    return jobs;
  } catch {
    return [];
  }
}

async function toggleSaveJob(event, jobId) {
  event?.stopPropagation();
  try {
    const res = await fetch(`${API}/api/jobs/${jobId}/save`, {
      method: "POST",
      headers: authHeaders(),
    });
    const data = await res.json();
    if (!res.ok) {
      toastError(data.message || "Could not update saved jobs.");
      return;
    }

    if (data.saved) savedJobIds.add(jobId);
    else savedJobIds.delete(jobId);

    toastSuccess(data.message);
    filterJobs();
    await loadWorkboard();
  } catch {
    toastError("Could not update saved jobs.");
  }
}

async function loadNotifications() {
  try {
    const res = await fetch(`${API}/api/notifications`, { headers: authHeaders() });
    if (!res.ok) return;
    const data = await res.json();
    notificationsState = data.notifications || [];
    renderNotifications();
    setNotificationCount(data.unread || 0);
  } catch {}
}

function setNotificationCount(count) {
  const el = document.getElementById("notifCount");
  if (!el) return;
  el.textContent = count;
  el.style.display = count ? "flex" : "none";
}

function renderNotifications() {
  const list = document.getElementById("notifList");
  if (!list) return;

  if (!notificationsState.length) {
    list.innerHTML = `<div class="empty-state" style="padding:2rem 1rem;"><i class="fa-solid fa-bell-slash"></i><p>No notifications yet.</p></div>`;
    return;
  }

  list.innerHTML = notificationsState.map(item => `
    <div class="notif-item ${item.read ? "" : "unread"}" onclick="openNotification(event, '${item._id}', '${escapeHtml(item.link || "")}')">
      <div class="notif-title">${escapeHtml(item.title)}</div>
      <div class="notif-body">${escapeHtml(item.body || "")}</div>
      <div class="notif-time">${formatTimeAgo(item.createdAt)}</div>
    </div>
  `).join("");
}

function toggleNotifPanel() {
  const panel = document.getElementById("notifPanel");
  if (!panel) return;
  panel.style.display = panel.style.display === "block" ? "none" : "block";
}

async function openNotification(event, id, link) {
  if (event) event.stopPropagation();
  try {
    await fetch(`${API}/api/notifications/${id}/read`, {
      method: "PATCH",
      headers: authHeaders(),
    });
  } catch {}

  notificationsState = notificationsState.map(item =>
    item._id === id ? { ...item, read: true } : item
  );
  renderNotifications();
  setNotificationCount(notificationsState.filter(item => !item.read).length);

  const safeLink = link.replaceAll("&amp;", "&");
  if (safeLink) window.location = safeLink;
}

async function markAllNotificationsRead() {
  try {
    const res = await fetch(`${API}/api/notifications/read-all`, {
      method: "POST",
      headers: authHeaders(),
    });
    if (!res.ok) return;
    notificationsState = notificationsState.map(item => ({ ...item, read: true }));
    renderNotifications();
    setNotificationCount(0);
  } catch {}
}

/* ── WORKBOARD ── */
function renderPreviewList(items, emptyText, metaBuilder) {
  if (!items?.length) {
    return `<div class="empty-state" style="padding:1.3rem 0.8rem;"><p>${emptyText}</p></div>`;
  }

  return `<div class="workboard-list">${
    items.map(item => `
      <div class="work-item" onclick="openJob('${item._id}')">
        <div class="poster-avatar-sm">${escapeHtml((item.title || "?").charAt(0))}</div>
        <div class="work-item-meta">
          <div class="work-item-title">${escapeHtml(item.title)}</div>
          <div class="work-item-sub">${metaBuilder(item)}</div>
        </div>
      </div>
    `).join("")
  }</div>`;
}

function renderSavedJobsList(items) {
  const container = document.getElementById("savedJobsList");
  if (!container) return;

  if (!items?.length) {
    container.innerHTML = `<div class="empty-state" style="padding:2rem 1rem;"><i class="fa-regular fa-heart"></i><p>Save jobs to revisit them later.</p></div>`;
    return;
  }

  container.innerHTML = `<div class="workboard-list">${
    items.map(job => `
      <div class="work-item" onclick="openJob('${job._id}')">
        <div class="poster-avatar-sm">${escapeHtml((job.title || "?").charAt(0))}</div>
        <div class="work-item-meta">
          <div class="work-item-title">${escapeHtml(job.title)}</div>
          <div class="work-item-sub">${formatCurrency(job.price)} · ${escapeHtml(job.location || "Flexible area")}</div>
        </div>
        <span class="saved-job-pill"><i class="fa-solid fa-heart"></i> Saved</span>
      </div>
    `).join("")
  }</div>`;
}

async function loadWorkboard() {
  try {
    const res = await fetch(`${API}/api/my-work`, { headers: authHeaders() });
    if (!res.ok) return;
    const data = await res.json();

    document.getElementById("countPosted").textContent = data.counts?.posted ?? 0;
    document.getElementById("countApplied").textContent = data.counts?.applied ?? 0;
    document.getElementById("countActive").textContent = data.counts?.active ?? 0;
    document.getElementById("countCompleted").textContent = data.counts?.completed ?? 0;
    document.getElementById("countPaid").textContent = data.counts?.paid ?? 0;
    document.getElementById("countSaved").textContent = data.counts?.saved ?? 0;
    setNotificationCount(data.counts?.unreadNotifications ?? 0);

    const workboard = document.getElementById("workboardLists");
    if (workboard) {
      workboard.innerHTML = `
        <div class="workboard-block">
          <div class="workboard-title"><strong>Active Jobs</strong><span class="workboard-count">${data.counts?.active ?? 0} live</span></div>
          ${renderPreviewList(data.active, "No active jobs right now.", item => `${escapeHtml(item.poster?.name || "Poster")} · ${escapeHtml(item.status.replace("_", " "))}`)}
        </div>
        <div class="workboard-block">
          <div class="workboard-title"><strong>Applications</strong><span class="workboard-count">${data.counts?.applied ?? 0} sent</span></div>
          ${renderPreviewList(data.applied, "You have not applied to any jobs yet.", item => `${escapeHtml(item.poster?.name || "Poster")} · ${escapeHtml(item.status.replace("_", " "))}`)}
        </div>
        <div class="workboard-block">
          <div class="workboard-title"><strong>Paid Jobs</strong><span class="workboard-count">${data.counts?.paid ?? 0} paid</span></div>
          ${renderPreviewList(data.paid, "No paid jobs yet.", item => `${formatCurrency(item.payout?.total || item.price)} · ${formatDateLabel(item.paidAt || item.updatedAt)}`)}
        </div>
      `;
    }

    renderSavedJobsList(data.saved || []);
  } catch {}
}

/* ── LOAD JOBS ── */
async function loadJobs() {
  const container = document.getElementById("jobs");
  if (!container) return;

  container.innerHTML = Array(6).fill(0).map((_, i) => `
    <div class="job-card" style="pointer-events:none; opacity:0.6; animation-delay:${i * 0.05}s;">
      <div style="height:160px;background:var(--surface);animation:skeletonPulse 1.4s ease ${i * 0.1}s infinite;"></div>
      <div class="job-card-body">
        <div style="height:12px;width:55%;background:var(--surface);border-radius:4px;margin-bottom:10px;animation:skeletonPulse 1.4s ease infinite;"></div>
        <div style="height:16px;width:82%;background:var(--surface);border-radius:4px;margin-bottom:8px;animation:skeletonPulse 1.4s ease 0.15s infinite;"></div>
        <div style="height:13px;background:var(--surface);border-radius:4px;animation:skeletonPulse 1.4s ease 0.2s infinite;"></div>
      </div>
    </div>
  `).join("");

  if (!document.getElementById("skeleton-style")) {
    const s = document.createElement("style");
    s.id = "skeleton-style";
    s.textContent = "@keyframes skeletonPulse { 0%,100%{opacity:0.35} 50%{opacity:0.75} }";
    document.head.appendChild(s);
  }

  try {
    const res = await fetch(`${API}/api/jobs`);
    const data = await res.json();
    allJobs = Array.isArray(data) ? data : (data.jobs || []);
    filterJobs();
  } catch {
    container.innerHTML = `
      <div class="empty-state">
        <i class="fa-solid fa-wifi" style="opacity:0.25;"></i>
        <p>Could not load jobs. Make sure the server is running.</p>
        <button onclick="loadJobs()" class="ghost" style="font-size:0.85rem;">Try Again</button>
      </div>
    `;
  }
}

function filterJobs() {
  const search = document.getElementById("search")?.value.toLowerCase().trim() || "";
  const radius = parseFloat(document.getElementById("radiusSlider")?.value || 20);
  const sort = document.getElementById("sortSelect")?.value || "newest";
  const minPrice = Number(document.getElementById("minPriceFilter")?.value || 0);
  const maxPrice = Number(document.getElementById("maxPriceFilter")?.value || 0);
  const urgency = document.getElementById("urgencyFilter")?.value || "";
  const preferredTime = document.getElementById("timeFilter")?.value || "";
  const cat = typeof activeCat !== "undefined" ? activeCat : "all";

  let results = [...allJobs];

  if (cat !== "all") {
    results = results.filter(job => (job.category || "General").toLowerCase() === cat.toLowerCase());
  }
  if (urgency) {
    results = results.filter(job => (job.urgency || "normal") === urgency);
  }
  if (preferredTime) {
    results = results.filter(job => (job.preferredTime || "any") === preferredTime);
  }
  if (minPrice) results = results.filter(job => Number(job.price) >= minPrice);
  if (maxPrice) results = results.filter(job => Number(job.price) <= maxPrice);

  if (search) {
    results = results.filter(job =>
      job.title?.toLowerCase().includes(search) ||
      job.category?.toLowerCase().includes(search) ||
      job.location?.toLowerCase().includes(search) ||
      job.description?.toLowerCase().includes(search)
    );
  }

  if (userLat && userLng) {
    results = results.filter(job => {
      if (!job.lat || !job.lng) return true;
      return getDistance(userLat, userLng, job.lat, job.lng) <= radius;
    });
  }

  results.sort((a, b) => {
    if (sort === "price_asc") return a.price - b.price;
    if (sort === "price_desc") return b.price - a.price;
    if (sort === "nearest" && userLat && userLng) {
      const dA = (a.lat && a.lng) ? getDistance(userLat, userLng, a.lat, a.lng) : 999;
      const dB = (b.lat && b.lng) ? getDistance(userLat, userLng, b.lat, b.lng) : 999;
      return dA - dB;
    }
    return new Date(b.createdAt) - new Date(a.createdAt);
  });

  if (typeof updateJobsCount === "function") updateJobsCount(results.length);
  renderJobs(results);
}

function renderJobs(jobs) {
  const container = document.getElementById("jobs");
  if (!container) return;

  if (!jobs.length) {
    container.innerHTML = `
      <div class="empty-state">
        <i class="fa-solid fa-magnifying-glass"></i>
        <p>No jobs found with current filters.</p>
        <p style="font-size:0.8rem; margin-top:-6px;">Try a wider radius, different category, or budget range.</p>
      </div>
    `;
    return;
  }

  container.innerHTML = jobs.map((job, i) => {
    const distance = userLat && userLng && job.lat && job.lng
      ? `${getDistance(userLat, userLng, job.lat, job.lng).toFixed(1)} km away`
      : (job.location || "Flexible area");

    const imgHtml = job.image
      ? `<img class="job-card-img" loading="lazy" src="${API}/uploads/${job.image}" alt="${escapeHtml(job.title)}">`
      : `<div class="job-card-img-placeholder"><i class="fa-solid fa-briefcase"></i></div>`;

    const safeStatus = job.status || "open";
    const displayStatus = safeStatus.replaceAll("_", " ");
    const poster = job.poster;
    const deadline = formatDateLabel(job.deadline);

    return `
      <div class="job-card" onclick="openJob('${job._id}')" style="animation-delay:${i * 0.05}s;">
        <div class="job-card-hero">
          ${imgHtml}
          <button class="job-save-btn ${savedJobIds.has(job._id) ? "saved" : ""}" onclick="toggleSaveJob(event, '${job._id}')" title="Save job">
            <i class="fa-${savedJobIds.has(job._id) ? "solid" : "regular"} fa-heart"></i>
          </button>
          <div class="job-card-overlay">
            <span class="badge">${escapeHtml(job.category || "General")}</span>
            <span class="status-chip ${safeStatus}">${escapeHtml(displayStatus)}</span>
          </div>
          <div class="job-card-price">${formatCurrency(job.price)}</div>
        </div>
        <div class="job-card-body">
          <div class="job-card-meta">
            <span class="job-card-age"><i class="fa-regular fa-clock"></i>${formatTimeAgo(job.createdAt)}</span>
            <span class="job-card-distance"><i class="fa-solid fa-location-arrow"></i>${escapeHtml(distance)}</span>
          </div>
          <div class="poster-row">
            <div class="poster-avatar-sm">${escapeHtml((poster?.name || "?").charAt(0).toUpperCase())}</div>
            <span class="poster-name">${escapeHtml(poster?.name || "Anonymous")}</span>
            ${poster?.verified ? '<i class="fa-solid fa-circle-check poster-verified"></i>' : ''}
            ${poster?.availabilityStatus ? `<span class="tag" style="margin-left:auto;">${escapeHtml(poster.availabilityStatus)}</span>` : ""}
          </div>
          <h3>${escapeHtml(job.title)}</h3>
          <div class="job-card-tags">
            ${(job.urgency && job.urgency !== "normal") ? `<span class="job-mini-tag"><i class="fa-solid fa-bolt"></i>${escapeHtml(job.urgency.toUpperCase())}</span>` : ""}
            ${(job.preferredTime && job.preferredTime !== "any") ? `<span class="job-mini-tag"><i class="fa-regular fa-sun"></i>${escapeHtml(job.preferredTime)}</span>` : ""}
            ${deadline ? `<span class="job-mini-tag"><i class="fa-regular fa-calendar"></i>${deadline}</span>` : ""}
          </div>
          <p class="job-card-desc">${escapeHtml(job.description || "")}</p>
          <div class="job-card-footer">
            <span class="location-pill"><i class="fa-solid fa-location-dot"></i>${escapeHtml(job.location || "Location shared after hiring")}</span>
            <span class="job-card-cta">View Details <i class="fa-solid fa-arrow-right"></i></span>
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function openJob(id) {
  setCurrentJobContext({ id });
  window.location = buildJobUrl(id);
}

function initDashboardBindings() {
  document.getElementById("price")?.addEventListener("input", updatePayPreview);
  document.addEventListener("click", event => {
    const panel = document.getElementById("notifPanel");
    const trigger = event.target.closest(".notification");
    if (!panel || panel.style.display !== "block") return;
    if (panel.contains(event.target) || trigger) return;
    panel.style.display = "none";
  });
}

document.addEventListener("DOMContentLoaded", async () => {
  const ok = await protectPage();
  if (!ok) return;

  initMap();
  initImagePreview();
  initDashboardBindings();
  updatePayPreview();

  await Promise.all([
    loadSavedJobs(),
    loadNotifications(),
    loadWorkboard(),
  ]);

  loadJobs();
});

/* ── FEED-STYLE OVERRIDE FOR DASHBOARD ──
   The center column uses flex-column so job cards are full-width feed posts.
   Cards keep all image+body structure but fill the column. */
(function patchFeedLayout() {
  const orig = window.renderJobs;
  if (!orig) return;
  window.renderJobs = function(jobs) {
    const container = document.getElementById("jobs");
    if (!container) return orig(jobs);
    // Ensure feed layout
    container.style.display = "flex";
    container.style.flexDirection = "column";
    container.style.gap = "0.85rem";
    orig(jobs);
    // After render, ensure all cards are full-width (not grid cells)
    container.querySelectorAll(".job-card").forEach(el => {
      el.style.flexDirection = "row";
      el.style.minHeight = "auto";
    });
  };
})();
