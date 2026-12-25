// Admin-only editor for the public bank transfer details shown at checkout.
import { auth, db, onAuthStateChanged } from "./auth.js";
import { doc, getDoc, writeBatch, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let started = false, currentUid = null, loading = false;

function slotHtml(n, a = {}, isDefault = false) {
  return `<div class="card" style="margin:10px 0">
    <div class="item"><strong>Bank account ${n}</strong><label style="display:flex;align-items:center;gap:6px"><input type="checkbox" data-bank-active="${n}" ${a.active ? "checked" : ""} style="width:auto;margin:0"> Show at checkout</label></div>
    <label>Display label (optional)</label><input data-bank-label="${n}" maxlength="80" value="${esc(a.label || "")}" placeholder="e.g. Buliamix Contech business account">
    <label>Bank name</label><input data-bank-name="${n}" maxlength="100" value="${esc(a.bankName || "")}" placeholder="e.g. Access Bank">
    <label>Account name</label><input data-bank-owner="${n}" maxlength="120" value="${esc(a.accountName || "")}" placeholder="Registered business account name">
    <label>Account number</label><input data-bank-number="${n}" maxlength="30" inputmode="numeric" value="${esc(a.accountNumber || "")}" placeholder="10-digit account number">
    <label style="display:flex;align-items:center;gap:6px"><input type="radio" name="buliamix-default-bank" data-bank-default="${n}" ${isDefault ? "checked" : ""} style="width:auto;margin:0"> Make this the default account</label>
  </div>`;
}

async function render() {
  const root = document.getElementById("bankAccountEditor");
  if (!root || !currentUid || loading) return;
  loading = true;
  root.textContent = "Loading bank account settings…";
  try {
    const snap = await getDoc(doc(db, "adminSettings", "paymentAccounts"));
    const data = snap.exists() ? snap.data() : {};
    const accounts = Array.isArray(data.accounts) ? data.accounts.slice(0, 2) : [];
    const a1 = accounts[0] || {}, a2 = accounts[1] || {};
    root.innerHTML = `
      <p class="mut">Only active accounts appear in checkout. Account name and number are public. Do not enter card PINs, passwords, OTPs or banking credentials.</p>
      ${slotHtml(1, a1, !!a1.isDefault || (!a1.id && !!a1.bankName))}
      ${slotHtml(2, a2, !!a2.isDefault)}
      <div class="err" id="bankAccountError" role="status"></div>
      <button type="button" id="saveBankAccounts">Save payment accounts</button>
    `;
    root.querySelector("#saveBankAccounts").onclick = save;
  } catch (e) {
    root.innerHTML = '<p class="err">Could not load payment accounts. Check the Firestore rules and try again.</p>';
    console.error("Buliamix Contech bank accounts:", e);
  } finally { loading = false; }
}

async function save() {
  const root = document.getElementById("bankAccountEditor");
  const error = root.querySelector("#bankAccountError"), button = root.querySelector("#saveBankAccounts");
  const accounts = [];
  let defaultId = null;
  for (let n = 1; n <= 2; n++) {
    const get = key => root.querySelector(`[data-bank-${key}="${n}"]`);
    const bankName = get("name").value.trim(), accountName = get("owner").value.trim(), accountNumber = get("number").value.trim();
    const label = get("label").value.trim(), active = get("active").checked;
    const filled = bankName || accountName || accountNumber || label;
    if (!filled) continue;
    if (!bankName || !accountName || !accountNumber) {
      error.textContent = `Complete the bank name, account name and account number for account ${n}, or clear the unused fields.`;
      return;
    }
    if (!/^[0-9]{10}$/.test(accountNumber)) {
      error.textContent = `Account ${n} must have a valid 10-digit Nigerian account number.`;
      return;
    }
    const id = "bank-" + n;
    const isDefault = !!root.querySelector(`[data-bank-default="${n}"]`).checked;
    if (isDefault) defaultId = id;
    accounts.push({ id, label: label || bankName, bankName, accountName, accountNumber, active, isDefault });
  }
  if (!accounts.some(a => a.id === defaultId && a.active)) defaultId = (accounts.find(a => a.active) || {}).id || null;
  accounts.forEach(a => a.isDefault = !!defaultId && a.id === defaultId);
  button.disabled = true; error.textContent = "Saving…";
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, "adminSettings", "paymentAccounts"), { accounts, updatedAt: serverTimestamp(), updatedByUid: currentUid });
    // Publish only active account details. Inactive account numbers remain admin-private.
    batch.set(doc(db, "publicSettings", "paymentAccounts"), { accounts: accounts.filter(a => a.active), updatedAt: serverTimestamp(), updatedByUid: currentUid });
    await batch.commit();
    error.textContent = "Payment accounts saved. New checkouts will use these details.";
    await render();
  } catch (e) {
    error.textContent = e.code === "permission-denied"
      ? "Permission denied. Confirm that the latest Firestore rules have been published and your admin access is approved."
      : "Could not save payment accounts: " + (e.message || "Unknown error");
    button.disabled = false;
  }
}

export function initBankAccounts() {
  if (started) return;
  started = true;
  onAuthStateChanged(auth, async user => {
    currentUid = user && user.emailVerified ? user.uid : null;
    if (currentUid) {
      try {
        const access = await getDoc(doc(db, "adminAccess", currentUid));
        if (access.exists() && access.data().role === "admin" && access.data().status === "approved") await render();
      } catch (e) { console.warn("Buliamix Contech bank account admin access:", e); }
    }
  });
}
