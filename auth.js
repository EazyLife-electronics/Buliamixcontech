// Shared by index.html and admin.html.
// Sign in with Google or email + password. Firebase treats the same email address as ONE account,
// so a person who uses Google one day and email the next is still the same user (and the same admin).
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app-check.js";
import {
  getAuth, onAuthStateChanged, signOut, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  GoogleAuthProvider, signInWithPopup, sendPasswordResetEmail, sendEmailVerification, updateProfile
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { initializeFirestore } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { firebaseConfig, RECAPTCHA_SITE_KEY } from "./firebase-config.js";

export const app = initializeApp(firebaseConfig);

// App Check: only requests from the real site are accepted once enforcement is switched on
if (RECAPTCHA_SITE_KEY && !RECAPTCHA_SITE_KEY.startsWith("YOUR_")) {
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(RECAPTCHA_SITE_KEY), isTokenAutoRefreshEnabled: true });
}

export const auth = getAuth(app);
// Some mobile networks and embedded browsers interrupt Firestore WebChannel streaming.
// Auto-detect the transport and fall back to long polling when needed.
export const db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
export { onAuthStateChanged, signOut, sendEmailVerification };

const ERR = {
  "auth/invalid-credential": "Wrong email or password.",
  "auth/wrong-password": "Wrong email or password.",
  "auth/user-not-found": "Wrong email or password.",
  "auth/invalid-email": "That email address doesn’t look right.",
  "auth/email-already-in-use": "This email already has an account. Sign in with Google or use “Forgot password”.",
  "auth/weak-password": "Use a password of at least 6 characters.",
  "auth/too-many-requests": "Too many attempts. Wait a few minutes and try again.",
  "auth/network-request-failed": "No connection. Check your internet and try again.",
  "auth/popup-blocked": "Your browser blocked the Google window. Allow pop-ups for this site and try again.",
  "auth/unauthorized-domain": "This website’s domain is not authorised in Firebase yet."
};
const SILENT = ["auth/popup-closed-by-user", "auth/cancelled-popup-request"];
const msg = e => ERR[e.code] || "Something went wrong. Try again.";

let dlg, mode = "in";
const q = id => dlg.querySelector("#" + id);

function build() {
  if (dlg) return;
  const st = document.createElement("style");
  st.textContent = `
#authDlg{border:1px solid var(--line,#dfe5dc);border-radius:14px;background:var(--bg,#fff);color:var(--ink,#16221a);padding:20px;width:min(400px,calc(100% - 24px));font:16px/1.5 system-ui,sans-serif}
#authDlg::backdrop{background:rgba(0,0,0,.5)}
#authDlg [hidden]{display:none!important}
#authDlg h2{margin:0;font-size:22px}
#authDlg .top{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}
#authDlg .xx{background:none;border:0;color:inherit;font-size:26px;cursor:pointer;line-height:1}
#authDlg label{display:block;font-size:14px;color:var(--mut,#5b6a5f);margin:8px 0 2px}
#authDlg input{width:100%;padding:10px;border:1px solid var(--line,#dfe5dc);border-radius:8px;background:var(--card,#fff);color:inherit;font:inherit}
#authDlg .gbtn,#authDlg .sub{width:100%;padding:11px;border-radius:10px;font:inherit;font-weight:700;cursor:pointer;margin-top:12px}
#authDlg .gbtn{border:1px solid var(--line,#dfe5dc);background:var(--card,#fff);color:inherit;margin-top:0}
#authDlg .sub{border:0;background:var(--g,#1b6b21);color:var(--on,#fff)}
#authDlg .sub:disabled,#authDlg .gbtn:disabled{opacity:.6}
#authDlg .or{text-align:center;color:var(--mut,#5b6a5f);font-size:14px;margin:12px 0 0}
#authDlg .lk{background:none;border:0;color:var(--g,#1b6b21);text-decoration:underline;cursor:pointer;font:inherit;padding:0}
#authDlg .small{font-size:14px;margin-top:10px;color:var(--mut,#5b6a5f)}
#authDlg .err{color:var(--o,#f26522);font-size:14px;min-height:1.2em;margin-top:8px}`;
  document.head.append(st);

  dlg = document.createElement("dialog");
  dlg.id = "authDlg";
  dlg.setAttribute("aria-labelledby", "a_title");
  dlg.innerHTML = `
<div class="top"><h2 id="a_title">Sign in</h2><button type="button" class="xx" id="a_x" aria-label="Close">×</button></div>
<button type="button" class="gbtn" id="a_g">Continue with Google</button>
<p class="or">or use your email</p>
<form id="a_f" novalidate>
<div id="a_nmw" hidden><label for="a_nm">Your name</label><input id="a_nm" autocomplete="name"></div>
<label for="a_em">Email</label><input id="a_em" type="email" autocomplete="email" inputmode="email">
<label for="a_pw">Password</label><input id="a_pw" type="password" autocomplete="current-password">
<div class="err" id="a_err" role="status"></div>
<button type="submit" class="sub" id="a_sub">Sign in</button>
</form>
<p class="small" id="a_fg"><button type="button" class="lk" id="a_fp">Forgot password?</button></p>
<p class="small" id="a_sw"></p>`;
  document.body.append(dlg);
  // Google refuses to sign people in from inside an Android WebView, so the app offers email + password only.
  if (/BuliamixAndroid/.test(navigator.userAgent)) {
    q("a_g").hidden = true;
    dlg.querySelector(".or").textContent = "Sign in with your email and password";
  }

  q("a_x").onclick = () => dlg.close();
  q("a_g").onclick = google;
  q("a_fp").onclick = forgot;
  q("a_f").onsubmit = submit;
  q("a_sw").addEventListener("click", e => {
    if (e.target.id === "a_tg") setMode(mode === "in" ? "up" : "in");
  });
}

function setMode(m) {
  mode = m;
  const up = m === "up";
  q("a_title").textContent = up ? "Create your account" : "Sign in";
  q("a_sub").textContent = up ? "Create account" : "Sign in";
  q("a_nmw").hidden = !up;
  q("a_fg").hidden = up;
  q("a_pw").autocomplete = up ? "new-password" : "current-password";
  q("a_sw").innerHTML = up
    ? 'Already have an account? <button type="button" class="lk" id="a_tg">Sign in</button>'
    : 'New here? <button type="button" class="lk" id="a_tg">Create an account</button>';
  q("a_err").textContent = "";
}
const err = t => { q("a_err").textContent = t; };
const busy = b => { q("a_sub").disabled = b; q("a_g").disabled = b; };

async function google() {
  err(""); busy(true);
  try {
    await signInWithPopup(auth, new GoogleAuthProvider());
    dlg.close();
  } catch (e) { if (!SILENT.includes(e.code)) err(msg(e)); }
  busy(false);
}

async function submit(e) {
  e.preventDefault();
  const email = q("a_em").value.trim(), pw = q("a_pw").value, name = q("a_nm").value.trim();
  if (!email || !pw) return err("Enter your email and password.");
  if (mode === "up" && !name) return err("Enter your name.");
  err(""); busy(true);
  try {
    if (mode === "in") {
      await signInWithEmailAndPassword(auth, email, pw);
    } else {
      const c = await createUserWithEmailAndPassword(auth, email, pw);
      await updateProfile(c.user, { displayName: name });
      try { await sendEmailVerification(c.user); } catch (_) {}
      document.dispatchEvent(new Event("auth-profile"));
    }
    q("a_f").reset();
    dlg.close();
  } catch (x) { err(msg(x)); }
  busy(false);
}

async function forgot() {
  const email = q("a_em").value.trim();
  if (!email) return err("Enter your email above first.");
  try {
    await sendPasswordResetEmail(auth, email);
    err("If that email has an account, we sent a reset link.");
  } catch (x) { err(msg(x)); }
}

export function openAuth(start = "in") {
  build();
  setMode(start);
  dlg.showModal();
}
