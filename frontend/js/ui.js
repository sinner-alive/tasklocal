/* ui.js — TaskLocal UI Utilities v3 */
(function injectToastStyles() {
  if (document.getElementById("tl-toast-styles")) return;
  const style = document.createElement("style");
  style.id = "tl-toast-styles";
  style.textContent = `
    #tl-toast-container{position:fixed;bottom:1.6rem;left:50%;transform:translateX(-50%);z-index:99999;display:flex;flex-direction:column-reverse;align-items:center;gap:7px;pointer-events:none;}
    .tl-toast{display:flex;align-items:center;gap:9px;padding:10px 18px;border-radius:100px;font-family:'Plus Jakarta Sans','DM Sans',sans-serif;font-size:0.855rem;font-weight:600;color:#fff;background:#0C0C18;border:1px solid rgba(255,255,255,0.09);box-shadow:0 8px 40px rgba(0,0,0,0.65);pointer-events:auto;animation:toastIn 0.3s cubic-bezier(0.34,1.56,0.64,1) both;white-space:nowrap;max-width:92vw;cursor:pointer;}
    .tl-toast.removing{animation:toastOut 0.2s ease forwards;}
    .tl-toast-icon{font-size:0.92rem;flex-shrink:0;}
    .tl-toast.success{background:linear-gradient(135deg,#041510,#081f14);border-color:rgba(0,229,155,0.22);}.tl-toast.success .tl-toast-icon{color:#00E59B;}
    .tl-toast.error{background:linear-gradient(135deg,#180408,#230810);border-color:rgba(255,59,92,0.22);}.tl-toast.error .tl-toast-icon{color:#FF3B5C;}
    .tl-toast.info{background:linear-gradient(135deg,#050E1E,#0A1830);border-color:rgba(74,139,255,0.22);}.tl-toast.info .tl-toast-icon{color:#4A8BFF;}
    .tl-toast.warning{background:linear-gradient(135deg,#160E00,#221500);border-color:rgba(255,176,32,0.22);}.tl-toast.warning .tl-toast-icon{color:#FFB020;}
    @keyframes toastIn{from{opacity:0;transform:translateY(14px) scale(0.88)}to{opacity:1;transform:translateY(0) scale(1)}}
    @keyframes toastOut{from{opacity:1;transform:translateY(0) scale(1)}to{opacity:0;transform:translateY(6px) scale(0.93)}}
    .logoSpin{animation:logoSpin 0.5s cubic-bezier(0.34,1.56,0.64,1);}
    @keyframes logoSpin{0%{transform:scale(1) rotate(0)}40%{transform:scale(1.18) rotate(16deg)}100%{transform:scale(1) rotate(0)}}
    .tl-btn-loading{pointer-events:none;opacity:0.72;}
    .tl-spinner{display:inline-block;width:14px;height:14px;border:2px solid rgba(255,255,255,0.22);border-top-color:#fff;border-radius:50%;animation:tlSpin 0.5s linear infinite;flex-shrink:0;}
    @keyframes tlSpin{to{transform:rotate(360deg)}}
  `;
  document.head.appendChild(style);
})();

let _toastContainer = null;
function getToastContainer() {
  if (!_toastContainer) { _toastContainer = document.createElement("div"); _toastContainer.id = "tl-toast-container"; document.body.appendChild(_toastContainer); }
  return _toastContainer;
}
const TOAST_ICONS = { success:"fa-circle-check", error:"fa-circle-xmark", info:"fa-circle-info", warning:"fa-triangle-exclamation" };
function toast(message, type="info", duration=3400) {
  const el = document.createElement("div");
  el.className = `tl-toast ${type}`;
  el.innerHTML = `<i class="tl-toast-icon fa-solid ${TOAST_ICONS[type]||TOAST_ICONS.info}"></i><span>${message}</span>`;
  getToastContainer().appendChild(el);
  const dismiss = () => { if(el.classList.contains("removing"))return; el.classList.add("removing"); el.addEventListener("animationend",()=>el.remove(),{once:true}); };
  const timer = setTimeout(dismiss, duration);
  el.addEventListener("click", () => { clearTimeout(timer); dismiss(); });
}
const toastSuccess = (msg,d) => toast(msg,"success",d);
const toastError   = (msg,d) => toast(msg,"error",d);
const toastInfo    = (msg,d) => toast(msg,"info",d);
const toastWarn    = (msg,d) => toast(msg,"warning",d);

function setButtonLoading(btn, loadingText="Loading...") {
  if (!btn) return ()=>{};
  const original=btn.innerHTML, w=btn.offsetWidth;
  btn.style.minWidth=w+"px"; btn.disabled=true; btn.classList.add("tl-btn-loading");
  btn.innerHTML=`<span class="tl-spinner"></span>${loadingText}`;
  return ()=>{ btn.disabled=false; btn.classList.remove("tl-btn-loading"); btn.innerHTML=original; btn.style.minWidth=""; };
}

function startProgress() {
  const bar=document.getElementById("progressBar"); if(!bar)return;
  bar.style.transition="width 0.55s cubic-bezier(0.16,1,0.3,1)"; bar.style.opacity="1"; bar.style.width="0%";
  requestAnimationFrame(()=>{ bar.style.width="36%"; });
}
function setProgress(value) { const bar=document.getElementById("progressBar"); if(bar) bar.style.width=Math.min(value,98)+"%"; }
function completeProgress() {
  const bar=document.getElementById("progressBar"); if(!bar)return;
  bar.style.width="100%";
  setTimeout(()=>{ bar.style.transition="opacity 0.35s ease"; bar.style.opacity="0"; setTimeout(()=>{ bar.style.width="0%"; bar.style.opacity="1"; bar.style.transition="width 0.55s cubic-bezier(0.16,1,0.3,1)"; },400); },300);
}

function animateLogo() {
  const logo=document.querySelector(".logo"); if(!logo)return;
  logo.classList.remove("logoSpin"); void logo.offsetWidth; logo.classList.add("logoSpin");
  setTimeout(()=>logo.classList.remove("logoSpin"),650);
}

function toggleTheme() {
  const isLight=document.body.classList.toggle("light");
  localStorage.setItem("theme", isLight?"light":"dark");
  const icon=document.querySelector(".themeBtn i");
  if(icon) icon.className=isLight?"fa-solid fa-sun":"fa-solid fa-moon";
  toastInfo(isLight?"Light mode":"Dark mode",1600);
}
function loadTheme() {
  if(localStorage.getItem("theme")==="light") {
    document.body.classList.add("light");
    const icon=document.querySelector(".themeBtn i");
    if(icon) icon.className="fa-solid fa-sun";
  }
}

function clearSession() {
  localStorage.removeItem("token");
  localStorage.removeItem("user");
}

function redirectToLogin(message) {
  if (message) sessionStorage.setItem("tasklocal_auth_message", message);
  clearSession();
  window.location.replace("index.html");
}

async function validateSession() {
  const token = localStorage.getItem("token");
  if (!token) return { ok: false, reason: "missing" };

  try {
    const res = await fetch(`${API}/api/auth/check`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.ok) return { ok: true, reason: "ok" };
    return { ok: false, reason: res.status === 401 ? "unauthorized" : "server" };
  } catch {
    return { ok: false, reason: "offline" };
  }
}

async function protectPage() {
  const result = await validateSession();
  if (result.ok) return true;

  if (result.reason === "missing" || result.reason === "unauthorized") {
    redirectToLogin("Please sign in to continue.");
  } else {
    toastError("Could not verify your session. Please try again in a moment.", 3200);
  }
  return false;
}

function requireAuth() {
  const token=localStorage.getItem("token");
  if(!token){ window.location="index.html"; return false; }
  return true;
}

function getCurrentJobId() {
  const params = new URLSearchParams(window.location.search);
  return params.get("jobId") || params.get("id") || localStorage.getItem("jobId") || "";
}

function setCurrentJobContext(job) {
  if (!job) return;
  if (job.id || job.jobId) localStorage.setItem("jobId", job.id || job.jobId);
  if (job.title) localStorage.setItem("jobTitle", job.title);
}

function buildJobUrl(jobId) {
  return `job.html?id=${encodeURIComponent(jobId)}`;
}

function buildChatUrl(jobId) {
  return `chat.html?jobId=${encodeURIComponent(jobId)}`;
}

setInterval(async()=>{
  const token=localStorage.getItem("token"); if(!token)return;
  try {
    const res=await fetch(`${API}/api/auth/check`,{headers:{Authorization:`Bearer ${token}`}});
    if(res.status===401){ toastError("Session expired. Please sign in again.",5000); setTimeout(()=>{ redirectToLogin(); },2600); }
  } catch {}
}, 60_000);

document.addEventListener("DOMContentLoaded",()=>{
  loadTheme();
  const authMessage = sessionStorage.getItem("tasklocal_auth_message");
  if (authMessage) {
    sessionStorage.removeItem("tasklocal_auth_message");
    toastError(authMessage, 3200);
  }
  document.querySelectorAll(".card, .catCard, .stat-box").forEach((el,i)=>{ el.style.animationDelay=`${i*0.04}s`; });
});
