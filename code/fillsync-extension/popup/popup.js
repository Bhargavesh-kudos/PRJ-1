/**
 * ============================================================================
 * FILE: extension/popup/popup.js
 * PURPOSE: Connects the Browser Extension Popup to the FillSync Backend
 *          (http://localhost:5000/api) and adapts features based on whether
 *          the logged-in user is on the Normal (Free) Plan or Premium Plan.
 * ============================================================================
 */

// Dynamic API Base: Defaults to Live Deployed Backend on Render, or user-selected Localhost
let API_BASE = localStorage.getItem("fillsync_api_url") || "https://fillsync-api.onrender.com/api";

const loginSection = document.getElementById("loginSection");
const googleChooserSection = document.getElementById("googleChooserSection");
const googleAccountList = document.getElementById("googleAccountList");
const controlsSection = document.getElementById("controlsSection");
const folderSelect = document.getElementById("folderSelect");
const templateSelect = document.getElementById("templateSelect");
const statusMsg = document.getElementById("statusMsg");
const planBadge = document.getElementById("planBadge");
const userNameDisplay = document.getElementById("userNameDisplay");
const userEmailDisplay = document.getElementById("userEmailDisplay");
const apiStatusText = document.getElementById("apiStatusText");
const apiUrlBox = document.getElementById("apiUrlBox");
const customApiUrlInput = document.getElementById("customApiUrlInput");
const saveApiUrlBtn = document.getElementById("saveApiUrlBtn");
const resetApiUrlBtn = document.getElementById("resetApiUrlBtn");

function updateApiStatusLabel() {
  if (!apiStatusText) return;
  const isLocal = API_BASE.includes("localhost") || API_BASE.includes("127.0.0.1");
  apiStatusText.textContent = isLocal
    ? "🔗 Server: Localhost (Port 5000) • Switch"
    : `🔗 Server: Live (${new URL(API_BASE).hostname}) • Switch`;
}
updateApiStatusLabel();

if (apiStatusText && apiUrlBox) {
  apiStatusText.addEventListener("click", () => {
    apiUrlBox.style.display = apiUrlBox.style.display === "none" ? "block" : "none";
    if (customApiUrlInput) customApiUrlInput.value = API_BASE;
  });

  saveApiUrlBtn?.addEventListener("click", () => {
    const rawVal = customApiUrlInput.value.trim().replace(/\/+$/, "");
    if (!rawVal) return;
    const finalUrl = rawVal.endsWith("/api") ? rawVal : `${rawVal}/api`;
    localStorage.setItem("fillsync_api_url", finalUrl);
    API_BASE = finalUrl;
    updateApiStatusLabel();
    apiUrlBox.style.display = "none";
    statusMsg.textContent = "Server URL updated! Please sign in.";
  });

  resetApiUrlBtn?.addEventListener("click", () => {
    localStorage.removeItem("fillsync_api_url");
    API_BASE = "http://localhost:5000/api";
    updateApiStatusLabel();
    apiUrlBox.style.display = "none";
    statusMsg.textContent = "Reset to Localhost (Port 5000).";
  });
}

// Premium toggles
const aiMappingToggle = document.getElementById("aiMappingToggle");
const multiStepToggle = document.getElementById("multiStepToggle");
const turboSpeedToggle = document.getElementById("turboSpeedToggle");
const freeUpgradeBanner = document.getElementById("freeUpgradeBanner");

let currentUser = null;
let cachedProfile = null;
let cachedFolders = [];
let cachedTemplates = [];

// Check if already logged in
const savedToken = localStorage.getItem("fillsync_ext_token");
const manualLogout = localStorage.getItem("fillsync_ext_manual_logout") === "1";
if (savedToken) {
  loadUserData(savedToken);
} else if (!manualLogout) {
  // Auto-attempt silent sync from active dashboard tab on open (unless user clicked Switch/Logout)
  attemptSilentDashboardSync();
}

async function attemptSilentDashboardSync() {
  try {
    const tabs = await chrome.tabs.query({});
    const dashboardTab = tabs.find(
      (t) =>
        t.url &&
        (t.url.includes("localhost:5173") ||
          t.url.includes("localhost:5000") ||
          t.url.includes("fillsync") ||
          t.url.includes("vercel.app"))
    );

    if (dashboardTab) {
      const results = await chrome.scripting.executeScript({
        target: { tabId: dashboardTab.id },
        func: () => ({
          token: localStorage.getItem("fillsync_token"),
          user: localStorage.getItem("fillsync_user")
        })
      });

      if (results && results[0] && results[0].result && results[0].result.token) {
        const { token } = results[0].result;
        localStorage.setItem("fillsync_ext_token", token);
        await loadUserData(token);
      }
    }
  } catch (e) {
    // Silent failover to standard login view
  }
}

// 1-Click Sync Login from Active Browser Tab (Dashboard)
const syncDashboardBtn = document.getElementById("syncDashboardBtn");
syncDashboardBtn?.addEventListener("click", async () => {
  statusMsg.textContent = "Scanning browser for open FillSync dashboard...";
  try {
    const tabs = await chrome.tabs.query({});
    const dashboardTab = tabs.find(
      (t) =>
        t.url &&
        (t.url.includes("localhost:5173") ||
          t.url.includes("localhost:5000") ||
          t.url.includes("fillsync") ||
          t.url.includes("vercel.app"))
    );

    if (!dashboardTab) {
      statusMsg.textContent = "⚠️ No open FillSync tab found. Please open your dashboard in Chrome first, or use Google / Password login below.";
      return;
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId: dashboardTab.id },
      func: () => ({
        token: localStorage.getItem("fillsync_token"),
        user: localStorage.getItem("fillsync_user")
      })
    });

    if (results && results[0] && results[0].result && results[0].result.token) {
      const { token } = results[0].result;
      localStorage.removeItem("fillsync_ext_manual_logout");
      localStorage.setItem("fillsync_ext_token", token);
      statusMsg.textContent = "✓ Synced session from Dashboard! Loading your data...";
      await loadUserData(token);
    } else {
      statusMsg.textContent = "Dashboard tab is open, but you are not logged in there. Please sign in below.";
    }
  } catch (err) {
    statusMsg.textContent = "Sync note: " + err.message;
  }
});

function rememberExtAccount(userObj) {
  if (!userObj?.email || userObj.role === "superadmin") return;
  try {
    const existing = JSON.parse(localStorage.getItem("fillsync_ext_recent_accounts") || "[]");
    const filtered = existing.filter((x) => x.email.toLowerCase() !== userObj.email.toLowerCase());
    filtered.unshift({ name: userObj.name || userObj.email.split("@")[0], email: userObj.email });
    localStorage.setItem("fillsync_ext_recent_accounts", JSON.stringify(filtered.slice(0, 8)));
  } catch (e) {}
}

async function performGoogleSignIn(targetEmail, targetName = "") {
  const cleanEmail = String(targetEmail || "").trim();
  const cleanName = String(targetName || "").trim();
  if (!cleanEmail) {
    statusMsg.textContent = "Please enter your Gmail address.";
    return;
  }

  statusMsg.textContent = `Signing in with Google (${cleanEmail})...`;

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);

    const res = await fetch(`${API_BASE}/auth/google`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: cleanEmail, name: cleanName }),
      signal: ctrl.signal
    });
    clearTimeout(timer);

    const data = await res.json();
    if (!res.ok) throw new Error(data.message || "Google sign-in failed.");

    rememberExtAccount(data.user);
    localStorage.removeItem("fillsync_ext_manual_logout");
    localStorage.setItem("fillsync_ext_token", data.token);
    googleChooserSection.style.display = "none";
    await loadUserData(data.token);
  } catch (err) {
    statusMsg.textContent = "Google Sign-In: " + err.message;
  }
}

async function collectAvailableGoogleAccounts() {
  const merged = [];
  const seen = new Set();
  let activeDashboardEmail = "";

  const addAccount = (acc, isDashboardActive = false) => {
    if (!acc?.email) return;
    const lower = acc.email.trim().toLowerCase();
    if (!lower || seen.has(lower)) return;
    seen.add(lower);
    merged.push({
      name: (acc.name || lower.split("@")[0]).trim(),
      email: acc.email.trim(),
      isDashboardActive
    });
  };

  // 1. Check open Dashboard tabs for currently logged-in user + recent dashboard emails
  try {
    const tabs = await chrome.tabs.query({});
    const dashboardTabs = tabs.filter(
      (t) =>
        t.url &&
        (t.url.includes("localhost:5173") ||
          t.url.includes("localhost:5000") ||
          t.url.includes("fillsync") ||
          t.url.includes("vercel.app"))
    );
    for (const tab of dashboardTabs) {
      try {
        const res = await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: () => ({
            user: localStorage.getItem("fillsync_user"),
            recent: localStorage.getItem("fillsync_recent_emails")
          })
        });
        const payload = res?.[0]?.result;
        if (payload?.user) {
          const parsedUser = JSON.parse(payload.user);
          if (parsedUser?.email && parsedUser.role !== "superadmin") {
            activeDashboardEmail = parsedUser.email.toLowerCase();
            addAccount(parsedUser, true);
          }
        }
        if (payload?.recent) {
          const recentList = JSON.parse(payload.recent);
          if (Array.isArray(recentList)) {
            recentList.forEach((r) => addAccount(r, r.email?.toLowerCase() === activeDashboardEmail));
          }
        }
      } catch (e) {}
    }
  } catch (e) {}

  // 2. Check extension's own remembered accounts
  try {
    const extSaved = JSON.parse(localStorage.getItem("fillsync_ext_recent_accounts") || "[]");
    extSaved.forEach((acc) => addAccount(acc, acc.email?.toLowerCase() === activeDashboardEmail));
  } catch (e) {}

  // 3. Fetch registered accounts from backend (/auth/known-accounts)
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    const res = await fetch(`${API_BASE}/auth/known-accounts`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = await res.json();
      (data.accounts || []).forEach((acc) =>
        addAccount(acc, acc.email?.toLowerCase() === activeDashboardEmail)
      );
    }
  } catch (e) {}

  return merged;
}

// 1-Click Google / Gmail Sign-In -> Opens Multi-Account Chooser
const googleLoginBtn = document.getElementById("googleLoginBtn");
googleLoginBtn?.addEventListener("click", async () => {
  loginSection.style.display = "none";
  googleChooserSection.style.display = "block";
  googleAccountList.innerHTML = `<div style="font-size:11px;color:#64748b;padding:8px 0">Loading your accounts...</div>`;
  statusMsg.textContent = "Choose a Google account to continue.";

  const accounts = await collectAvailableGoogleAccounts();
  googleAccountList.innerHTML = "";

  if (accounts.length === 0) {
    googleAccountList.innerHTML = `<div style="font-size:11px;color:#64748b;padding:4px 0">No saved accounts found yet. Enter your Gmail below.</div>`;
  } else {
    accounts.forEach((acc) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "account-item";

      const avatar = document.createElement("div");
      avatar.className = "account-avatar";
      avatar.textContent = (acc.name || acc.email)[0].toUpperCase();

      const info = document.createElement("div");
      info.style.cssText = "min-width:0;flex:1;";
      const nameDiv = document.createElement("div");
      nameDiv.style.cssText = "font-size:12px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
      nameDiv.textContent = acc.name;
      const emailDiv = document.createElement("div");
      emailDiv.style.cssText = "font-size:10px;color:#475569;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;";
      emailDiv.textContent = acc.email;
      info.appendChild(nameDiv);
      info.appendChild(emailDiv);

      btn.appendChild(avatar);
      btn.appendChild(info);

      if (acc.isDashboardActive) {
        const badge = document.createElement("span");
        badge.className = "account-badge";
        badge.textContent = "Dashboard";
        btn.appendChild(badge);
      }

      btn.addEventListener("click", () => performGoogleSignIn(acc.email, acc.name));
      googleAccountList.appendChild(btn);
    });
  }
});

document.getElementById("closeGoogleChooserBtn")?.addEventListener("click", () => {
  googleChooserSection.style.display = "none";
  loginSection.style.display = "block";
  statusMsg.textContent = "";
});

document.getElementById("customGoogleSubmitBtn")?.addEventListener("click", () => {
  const gName = document.getElementById("customGoogleName")?.value || "";
  const gEmail = document.getElementById("customGoogleEmail")?.value || "";
  performGoogleSignIn(gEmail, gName);
});

document.getElementById("loginBtn").addEventListener("click", async () => {
  const email = document.getElementById("emailInput").value.trim();
  const password = document.getElementById("passwordInput").value;

  if (!email || !password) {
    statusMsg.textContent = "Please enter both email and password.";
    return;
  }

  statusMsg.textContent = "Signing in...";

  try {
    const res = await fetch(`${API_BASE}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.message);

    localStorage.removeItem("fillsync_ext_manual_logout");
    localStorage.setItem("fillsync_ext_token", data.token);
    await loadUserData(data.token);
  } catch (err) {
    statusMsg.textContent = "Error: " + err.message;
  }
});

async function loadUserData(token) {
  try {
    const [meRes, profRes, foldRes, tplRes] = await Promise.all([
      fetch(`${API_BASE}/auth/me`, { headers: { Authorization: `Bearer ${token}` } }),
      fetch(`${API_BASE}/profiles/me`, { headers: { Authorization: `Bearer ${token}` } }),
      fetch(`${API_BASE}/folders`, { headers: { Authorization: `Bearer ${token}` } }),
      fetch(`${API_BASE}/templates`, { headers: { Authorization: `Bearer ${token}` } })
    ]);

    if (!meRes.ok) throw new Error("Session expired. Please sign in again.");

    const meData = await meRes.json();
    const profData = await profRes.json();
    const foldData = await foldRes.json();
    const tplData = await tplRes.json();

    currentUser = meData.user;
    cachedProfile = profData.profile;
    cachedFolders = foldData.folders || [];
    cachedTemplates = tplData.templates || [];
    rememberExtAccount(currentUser);

    // Update User Name, Email & Plan Badge (Normal Free vs Premium)
    userNameDisplay.textContent = currentUser.name;
    if (userEmailDisplay) userEmailDisplay.textContent = currentUser.email || "";
    const isPremium = currentUser.role === "premium";

    if (isPremium) {
      planBadge.textContent = "★ PREMIUM";
      planBadge.className = "badge-premium";
      aiMappingToggle.disabled = false;
      aiMappingToggle.checked = true;
      multiStepToggle.disabled = false;
      multiStepToggle.checked = true;
      turboSpeedToggle.disabled = false;
      freeUpgradeBanner.style.display = "none";
    } else {
      planBadge.textContent = "FREE PLAN";
      planBadge.className = "badge-free";
      aiMappingToggle.disabled = true;
      aiMappingToggle.checked = false;
      multiStepToggle.disabled = true;
      multiStepToggle.checked = false;
      turboSpeedToggle.disabled = true;
      turboSpeedToggle.checked = false;
      freeUpgradeBanner.style.display = "block";
    }

    // Populate Folders Dropdown
    folderSelect.innerHTML = "";
    cachedFolders.forEach((f, idx) => {
      const opt = document.createElement("option");
      opt.value = idx;
      opt.textContent = `${f.folderName} (${f.category})`;
      folderSelect.appendChild(opt);
    });

    // Populate Smart Templates Dropdown
    templateSelect.innerHTML = "";
    cachedTemplates.forEach((t, idx) => {
      const opt = document.createElement("option");
      opt.value = idx;
      opt.textContent = t.title;
      templateSelect.appendChild(opt);
    });

    loginSection.style.display = "none";
    controlsSection.style.display = "block";
    statusMsg.textContent = isPremium
      ? "Premium Mode Active: All features unlocked!"
      : "Free Mode Active: Standard form fill ready.";
  } catch (err) {
    localStorage.removeItem("fillsync_ext_token");
    loginSection.style.display = "block";
    controlsSection.style.display = "none";
    statusMsg.textContent = err.message;
  }
}

// 1-Click Form Fill Handler
document.getElementById("fillFormBtn").addEventListener("click", async () => {
  const selectedFolder = cachedFolders[folderSelect.value] || { fields: [] };
  const isPremium = currentUser?.role === "premium";
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });

  chrome.tabs.sendMessage(
    tab.id,
    {
      action: "FILLSYNC_INJECT_FORM",
      masterProfile: cachedProfile,
      folderFields: selectedFolder.fields,
      isPremium,
      useAiMapping: isPremium && aiMappingToggle.checked,
      useMultiStep: isPremium && multiStepToggle.checked,
      useTurboSpeed: isPremium && turboSpeedToggle.checked
    },
    (response) => {
      if (response && response.status) {
        statusMsg.textContent = response.status;
      } else {
        statusMsg.textContent = "Form filled on active page!";
      }
    }
  );
});

// Smart Template Injection Handler
document.getElementById("injectTemplateBtn").addEventListener("click", async () => {
  const selectedTemplate = cachedTemplates[templateSelect.value];
  if (!selectedTemplate) {
    statusMsg.textContent = "No template selected.";
    return;
  }

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  chrome.tabs.sendMessage(
    tab.id,
    {
      action: "FILLSYNC_INJECT_TEMPLATE",
      templateBody: selectedTemplate.body,
      variables: selectedTemplate.variables || [],
      userName: currentUser?.name || ""
    },
    (response) => {
      if (response && response.status) {
        statusMsg.textContent = response.status;
      } else {
        statusMsg.textContent = "Template injected!";
      }
    }
  );
});

document.getElementById("logoutBtn").addEventListener("click", () => {
  localStorage.removeItem("fillsync_ext_token");
  localStorage.setItem("fillsync_ext_manual_logout", "1");
  currentUser = null;
  planBadge.textContent = "Not Signed In";
  planBadge.className = "badge-free";
  loginSection.style.display = "block";
  googleChooserSection.style.display = "none";
  controlsSection.style.display = "none";
  statusMsg.textContent = "Logged out. Pick an account with Google Sign-In or Password.";
});
