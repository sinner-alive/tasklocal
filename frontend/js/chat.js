/* ============================================================
   chat.js — TaskLocal Live Chat v4 (fixed)
   ============================================================ */

const userData = JSON.parse(localStorage.getItem("user") || "{}");
const currentUserId = String(userData.id || "");
const username = userData.name || "Guest";

// FIX: only use URL param — never fall back to stale localStorage jobId
const jobId = new URLSearchParams(window.location.search).get("jobId") || "";

const chatBox = document.getElementById("chatBox");
const input = document.getElementById("message");
const imgInput = document.getElementById("imageUpload");
const imgLabel = document.getElementById("imgLabel");
const composer = document.querySelector(".chat-input-row");
const attachBtn = document.querySelector(".chat-attach-btn");
const sendBtn = document.querySelector(".chat-send-btn");

let socket = null;
let chatReady = false;
let typingTimer = null;
let isTyping = false;
const MAX_IMG_SIZE = 4 * 1024 * 1024;

if (jobId) setCurrentJobContext({ jobId });

function setChatTitle(title) {
  const titleEl = document.getElementById("chatJobTitle");
  if (titleEl) titleEl.textContent = title || "Job Chat";
}

function setComposerDisabled(disabled, placeholder) {
  if (composer) composer.classList.toggle("is-disabled", disabled);
  if (input) {
    input.disabled = disabled;
    input.placeholder = placeholder || "Type a message...";
  }
  if (imgInput) imgInput.disabled = disabled;
  if (attachBtn) attachBtn.disabled = disabled;
  if (sendBtn) sendBtn.disabled = disabled;
}

function setChatNotice(message, tone = "neutral") {
  const existing = document.getElementById("chatStateMsg");
  if (existing) existing.remove();

  const notice = document.createElement("div");
  notice.id = "chatStateMsg";
  notice.className = `chat-state-msg ${tone}`;
  notice.innerHTML = `<i class="fa-solid fa-circle-info"></i><span>${message}</span>`;
  chatBox.prepend(notice);
}

function setChatLocked(message) {
  chatReady = false;
  setComposerDisabled(true, "Chat is unavailable for this job");
  setChatNotice(message, "locked");
}

function formatTime(date) {
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function scrollToBottom() {
  chatBox.scrollTop = chatBox.scrollHeight;
}

function appendMessage(sender, message, isMine = false, imageSrc = null, timestamp = new Date()) {
  const wrap = document.createElement("div");
  wrap.className = `chat-msg-wrap ${isMine ? "mine" : "theirs"}`;

  if (!isMine) {
    const nameEl = document.createElement("span");
    nameEl.className = "chat-sender";
    nameEl.textContent = sender;
    wrap.appendChild(nameEl);
  }

  const bubble = document.createElement("div");
  bubble.className = `chat-msg ${isMine ? "mine" : "theirs"}`;

  if (imageSrc) {
    const img = document.createElement("img");
    img.src = imageSrc;
    img.alt = "Image";
    img.style.cssText = "max-width:200px;border-radius:10px;display:block;margin-bottom:4px;cursor:pointer;";
    img.onclick = () => window.open(imageSrc, "_blank");
    bubble.appendChild(img);
  }

  if (message) {
    const textEl = document.createElement("span");
    textEl.textContent = message;
    bubble.appendChild(textEl);
  }

  wrap.appendChild(bubble);

  const timeEl = document.createElement("span");
  timeEl.className = "chat-time";
  timeEl.textContent = formatTime(timestamp);
  wrap.appendChild(timeEl);

  chatBox.appendChild(wrap);
  scrollToBottom();
}

// FIX: load job metadata to set the correct avatar (other party's initial)
async function loadJobMeta() {
  if (!jobId) return;
  try {
    const res = await fetch(`${API}/api/jobs/${jobId}`, {
      headers: { Authorization: `Bearer ${localStorage.getItem("token")}` }
    });
    if (!res.ok) return;
    const job = await res.json();

    setChatTitle(job.title || "Job Chat");
    localStorage.setItem("jobTitle", job.title || "");

    // FIX: show the OTHER party's initial in the avatar, not the current user's
    const avatar = document.getElementById("chatAvatarEl");
    if (avatar) {
      const posterId = String(job.poster?._id || job.poster || "");
      const isOwner = posterId === currentUserId;
      const other = isOwner ? job.worker : job.poster;
      const otherName = other?.name || "";
      avatar.textContent = otherName ? otherName.charAt(0).toUpperCase() : "?";
    }
  } catch {}
}

async function loadHistory() {
  if (!jobId) return false;

  try {
    const res = await fetch(`${API}/api/messages/${jobId}`, {
      headers: { Authorization: `Bearer ${localStorage.getItem("token")}` }
    });

    if (res.status === 403) {
      setChatLocked("Chat opens only for the job poster and the worker who accepted the job.");
      return false;
    }

    if (res.status === 404) {
      setChatLocked("This job could not be found.");
      return false;
    }

    if (!res.ok) {
      setChatNotice("Could not load earlier messages yet. New messages will still appear here.", "soft");
      return false;
    }

    const msgs = await res.json();
    msgs.forEach(msg => {
      const senderId = String(msg.sender?._id || msg.sender || "");
      appendMessage(
        msg.senderName || msg.sender?.name || "User",
        msg.message,
        senderId === currentUserId,
        msg.image ? (msg.image.startsWith("http") || msg.image.startsWith("/") ? msg.image : `${API}${msg.image}`) : null,
        new Date(msg.createdAt)
      );
    });
    return true;
  } catch {
    setChatNotice("Connection looks shaky. Trying live chat anyway.", "soft");
    return false;
  }
}

// FIX: upload image as a file and get back a URL, not base64
async function uploadChatImage(file) {
  const formData = new FormData();
  formData.append("image", file);
  const res = await fetch(`${API}/api/upload/chat`, {
    method: "POST",
    headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
    body: formData,
  });
  if (!res.ok) throw new Error("Image upload failed");
  const data = await res.json();
  return data.url; // e.g. "/uploads/chat/filename.jpg"
}

async function saveMessageToServer({ message, image }) {
  if (!jobId) return;
  const token = localStorage.getItem("token");
  if (!token) return;

  try {
    const res = await fetch(`${API}/api/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ jobId, message, image, senderName: username }),
    });

    if (!res.ok && res.status === 403) {
      setChatLocked("This chat is locked until you are the assigned worker or the job poster.");
    }
  } catch {}
}

function clearInput() {
  if (input) input.value = "";
  if (imgInput) imgInput.value = "";
  if (imgLabel) {
    imgLabel.textContent = "";
    imgLabel.style.display = "none";
  }
  stopTyping();
}

async function sendMessage() {
  const message = input?.value.trim() || "";
  const file = imgInput?.files[0];

  if (!chatReady) {
    toastWarn("Open the job chat first.");
    return;
  }
  if (!message && !file) return;
  if (!jobId) {
    setChatLocked("Pick a job before opening chat.");
    return;
  }

  if (file) {
    if (file.size > MAX_IMG_SIZE) {
      toastWarn("Max image size is 4 MB.");
      return;
    }

    // FIX: upload to server first, send URL (not base64) through socket + DB
    const originalSendBtnDisabled = sendBtn?.disabled;
    if (sendBtn) sendBtn.disabled = true;
    try {
      const imageUrl = await uploadChatImage(file);
      const fullUrl = imageUrl.startsWith("http") ? imageUrl : `${API}${imageUrl}`;
      socket.emit("sendMessage", { message, image: imageUrl, jobId });
      appendMessage(username, message, true, fullUrl);
      saveMessageToServer({ message, image: imageUrl });
      clearInput();
    } catch {
      toastWarn("Could not upload image. Try again.");
    } finally {
      if (sendBtn) sendBtn.disabled = originalSendBtnDisabled;
    }
    return;
  }

  socket.emit("sendMessage", { message, jobId });
  appendMessage(username, message, true);
  saveMessageToServer({ message });
  clearInput();
}

function startTyping() {
  if (!chatReady || !socket) return;
  if (!isTyping) {
    socket.emit("typing");
    isTyping = true;
  }
  clearTimeout(typingTimer);
  typingTimer = setTimeout(stopTyping, 1800);
}

function stopTyping() {
  if (!socket) return;
  isTyping = false;
  clearTimeout(typingTimer);
  socket.emit("stopTyping");
}

function setTypingText(text) {
  const el = document.getElementById("typing");
  if (!el) return;
  el.innerHTML = text
    ? `<i class="fa-solid fa-ellipsis" style="animation:pulse 1s ease infinite;"></i> ${text}`
    : "";
}

function bindInputEvents() {
  imgInput?.addEventListener("change", e => {
    const file = e.target.files[0];
    if (file && imgLabel) {
      imgLabel.innerHTML = `<i class="fa-solid fa-paperclip" style="color:var(--accent);"></i> ${file.name}`;
      imgLabel.style.display = "block";
    }
  });

  input?.addEventListener("keydown", e => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });
  input?.addEventListener("input", startTyping);
}

function initSocket() {
  socket = io(API, { auth: { token: localStorage.getItem("token") } });

  socket.on("connect", () => {
    socket.emit("joinJob", { jobId });
  });

  socket.on("chatReady", () => {
    chatReady = true;
    setComposerDisabled(false, "Type a message...");
    setChatTitle(localStorage.getItem("jobTitle") || "Job Chat");
    toastInfo("Chat connected", 1500);
  });

  socket.on("chatError", data => {
    setChatLocked(data?.message || "You do not have access to this chat.");
    toastError(data?.message || "Chat unavailable.", 3200);
  });

  socket.on("disconnect", () => {
    if (chatReady) toastError("Disconnected. Reconnecting...", 3500);
  });

  socket.on("receiveMessage", data => {
    if (String(data.senderId || "") === currentUserId) return;
    const imageSrc = data.image
      ? (data.image.startsWith("http") || data.image.startsWith("/") ? data.image : `${API}${data.image}`)
      : null;
    appendMessage(data.sender, data.message, false, imageSrc);
  });

  socket.on("typing", data => {
    if (data.username === username) return;
    setTypingText(`${data.username} is typing`);
    clearTimeout(window._remoteTypingTimer);
    window._remoteTypingTimer = setTimeout(() => setTypingText(""), 2500);
  });

  socket.on("stopTyping", data => {
    if (data.username === username) return;
    setTypingText("");
  });

  socket.on("onlineUsers", users => {
    const count = users.length;
    const indicator = document.querySelector(".online-indicator");
    if (indicator) {
      indicator.textContent = count > 1 ? `${count} online` : "Online";
      indicator.className = "online-indicator";
    }
  });
}

async function initChat() {
  const ok = await protectPage();
  if (!ok) return;

  setComposerDisabled(true, "Checking chat access...");
  bindInputEvents();

  if (!jobId) {
    setChatLocked("Pick a job from the dashboard before opening chat.");
    return;
  }

  await loadJobMeta();
  await loadHistory();
  initSocket();
}

document.addEventListener("DOMContentLoaded", initChat);
