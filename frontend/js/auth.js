/* ============================================================
   auth.js — TaskLocal Authentication v3 (fixed)
   ============================================================ */

function storeAuthenticatedUser(user) {
  localStorage.setItem("user", JSON.stringify(user || {}));
}

// FIX: handles login, register, and forgot views
function showAuthForm(type) {
  const loginForm  = document.getElementById("loginForm");
  const regForm    = document.getElementById("registerForm");
  const forgotForm = document.getElementById("forgotForm");
  const lNav       = document.getElementById("loginNav");
  const rNav       = document.getElementById("registerNav");
  const isLogin    = type === "login";
  if (loginForm)  loginForm.style.display  = isLogin ? "block" : "none";
  if (regForm)    regForm.style.display    = type === "register" ? "block" : "none";
  if (forgotForm) forgotForm.style.display = "none";
  lNav.classList.toggle("activeNav",  isLogin);
  rNav.classList.toggle("activeNav", !isLogin);
  clearFieldErrors();
}

// FIX: show forgot password panel
function showForgotForm() {
  const loginForm  = document.getElementById("loginForm");
  const forgotForm = document.getElementById("forgotForm");
  if (loginForm)  loginForm.style.display  = "none";
  if (forgotForm) forgotForm.style.display = "block";
  clearFieldErrors();
}

function showFieldError(id, message) {
  const field = document.getElementById(id);
  if (!field) return;
  field.style.borderColor = "var(--danger)";
  field.style.boxShadow   = "0 0 0 3px rgba(255,59,92,0.12)";
  const existing = field.parentNode.querySelector(".field-hint");
  if (existing) existing.remove();
  if (!message) return;
  const hint = document.createElement("p");
  hint.className = "field-hint";
  hint.style.cssText = "color:var(--danger);font-size:0.74rem;margin-top:-6px;margin-bottom:10px;padding-left:2px;display:flex;align-items:center;gap:5px;";
  hint.innerHTML = `<i class="fa-solid fa-circle-exclamation" style="font-size:0.68rem;"></i>${message}`;
  field.parentNode.insertBefore(hint, field.nextSibling);
}

function clearFieldErrors() {
  document.querySelectorAll("input").forEach(el => { el.style.borderColor=""; el.style.boxShadow=""; });
  document.querySelectorAll(".field-hint").forEach(el => el.remove());
}

function resetField(id) {
  const field = document.getElementById(id);
  if (!field) return;
  field.style.borderColor = "";
  field.style.boxShadow   = "";
  const hint = field.parentNode.querySelector(".field-hint");
  if (hint) hint.remove();
}

document.addEventListener("DOMContentLoaded", () => {
  ["loginEmail","loginPassword","name","email","password","location","otp",
   "forgotEmail","resetToken","resetPassword"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener("input", () => resetField(id));
  });
  injectPasswordToggle("loginPassword");
  injectPasswordToggle("password");
  injectPasswordToggle("resetPassword");
  const token = localStorage.getItem("token");
  if (token) window.location = "dashboard.html";
});

function injectPasswordToggle(inputId) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const wrapper = document.createElement("div");
  wrapper.style.cssText = "position:relative;display:block;";
  input.parentNode.insertBefore(wrapper, input);
  wrapper.appendChild(input);
  const toggle = document.createElement("button");
  toggle.type = "button";
  toggle.style.cssText = "position:absolute;right:12px;top:50%;transform:translateY(-50%);background:none;border:none;color:var(--text-3);cursor:pointer;padding:4px;font-size:0.83rem;box-shadow:none;width:auto;height:auto;";
  toggle.innerHTML = `<i class="fa-solid fa-eye"></i>`;
  toggle.addEventListener("click", () => {
    const shown = input.type === "text";
    input.type = shown ? "password" : "text";
    toggle.innerHTML = `<i class="fa-solid fa-eye${shown?"":"-slash"}"></i>`;
    toggle.style.color = shown ? "var(--text-3)" : "var(--accent)";
  });
  toggle.addEventListener("focus", () => { toggle.style.boxShadow = "none"; });
  wrapper.appendChild(toggle);
}

function requireAuth() {
  const token = localStorage.getItem("token");
  if (!token) { window.location.replace("index.html"); }
}

async function register() {
  clearFieldErrors();
  const name     = document.getElementById("name").value.trim();
  const email    = document.getElementById("email").value.trim();
  const password = document.getElementById("password").value;
  const location = document.getElementById("location").value.trim();
  let hasError = false;
  if (!name)                                   { showFieldError("name","Full name is required"); hasError=true; }
  if (!email||!/^\S+@\S+\.\S+$/.test(email))  { showFieldError("email","Enter a valid email address"); hasError=true; }
  if (!password||password.length<6)            { showFieldError("password","Password must be at least 6 characters"); hasError=true; }
  if (!location)                               { showFieldError("location","Please enter your area"); hasError=true; }
  if (hasError) return;
  const btn = document.querySelector("#registerForm > button");
  const restore = setButtonLoading(btn, "Creating account...");
  startProgress();
  localStorage.setItem("tempUser", JSON.stringify({ email }));
  try {
    const res  = await fetch(`${API}/api/register`, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({name,email,password,location}) });
    const data = await res.json();
    if (res.ok) {
      setProgress(60);
      toastSuccess("OTP sent to your email!");
      const otpSec = document.getElementById("otpSection");
      otpSec.style.display = "block";
      otpSec.scrollIntoView({ behavior:"smooth", block:"center" });
      document.getElementById("otp").focus();
    } else {
      setProgress(0);
      toastError(data.message || "Registration failed.");
    }
  } catch { setProgress(0); toastError("Could not connect to server."); }
  finally { restore(); }
}

async function verifyOtp() {
  clearFieldErrors();
  const otp      = document.getElementById("otp").value.trim();
  const tempUser = JSON.parse(localStorage.getItem("tempUser") || "{}");
  if (!otp)             { showFieldError("otp","Please enter the OTP"); return; }
  if (!tempUser?.email) { toastError("Session error. Please register again."); return; }
  const btn = document.querySelector("#otpSection button");
  const restore = setButtonLoading(btn, "Verifying...");
  setProgress(80);
  try {
    const res  = await fetch(`${API}/api/verify`, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({email:tempUser.email,otp}) });
    const data = await res.json();
    if (data.token) {
      completeProgress();
      localStorage.setItem("token", data.token);
      storeAuthenticatedUser(data.user);
      localStorage.removeItem("tempUser");
      toastSuccess("Welcome to TaskLocal!", 1500);
      animateLogo();
      setTimeout(() => { window.location = "dashboard.html"; }, 1200);
    } else {
      setProgress(60);
      showFieldError("otp", data.message || "Invalid OTP.");
    }
  } catch { setProgress(0); toastError("Could not connect to server."); }
  finally { restore(); }
}

async function login() {
  clearFieldErrors();
  const email    = document.getElementById("loginEmail").value.trim();
  const password = document.getElementById("loginPassword").value;
  let hasError = false;
  if (!email)    { showFieldError("loginEmail","Email is required"); hasError=true; }
  if (!password) { showFieldError("loginPassword","Password is required"); hasError=true; }
  if (hasError) return;
  const btn = document.querySelector("#loginForm button");
  const restore = setButtonLoading(btn, "Signing in...");
  startProgress();
  try {
    const res  = await fetch(`${API}/api/login`, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({email,password}) });
    const data = await res.json();
    if (data.token) {
      completeProgress();
      localStorage.setItem("token", data.token);
      storeAuthenticatedUser(data.user);
      toastSuccess("Welcome back!", 1500);
      animateLogo();
      setTimeout(() => { window.location = "dashboard.html"; }, 1200);
    } else {
      setProgress(0);
      const msg = data.message || "Invalid email or password";
      showFieldError("loginEmail", msg);
      toastError(msg);
    }
  } catch { setProgress(0); toastError("Could not connect to server."); }
  finally { restore(); }
}

/* ── FORGOT PASSWORD ── */
async function sendResetCode() {
  clearFieldErrors();
  const email = document.getElementById("forgotEmail")?.value.trim();
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) {
    showFieldError("forgotEmail", "Enter a valid email address");
    return;
  }
  const btn = document.querySelector("#forgotForm > button");
  const restore = setButtonLoading(btn, "Sending...");
  try {
    const res  = await fetch(`${API}/api/forgot-password`, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ email }) });
    const data = await res.json();
    toastSuccess(data.message || "Reset code sent!");
    const resetSection = document.getElementById("resetSection");
    if (resetSection) resetSection.style.display = "block";
  } catch {
    toastError("Could not connect to server.");
  } finally {
    restore();
  }
}

async function resetPassword() {
  clearFieldErrors();
  const email       = document.getElementById("forgotEmail")?.value.trim();
  const token       = document.getElementById("resetToken")?.value.trim();
  const newPassword = document.getElementById("resetPassword")?.value;
  let hasError = false;
  if (!token)                                 { showFieldError("resetToken",    "Paste your reset code"); hasError=true; }
  if (!newPassword || newPassword.length < 6) { showFieldError("resetPassword", "Password must be at least 6 characters"); hasError=true; }
  if (hasError) return;
  const btn = document.querySelector("#resetSection button");
  const restore = setButtonLoading(btn, "Resetting...");
  try {
    const res  = await fetch(`${API}/api/reset-password`, { method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ email, token, newPassword }) });
    const data = await res.json();
    if (res.ok) {
      toastSuccess("Password reset! Please sign in.", 2200);
      setTimeout(() => showAuthForm("login"), 1500);
    } else {
      toastError(data.message || "Reset failed.");
      showFieldError("resetToken", data.message || "Invalid or expired code");
    }
  } catch {
    toastError("Could not connect to server.");
  } finally {
    restore();
  }
}
