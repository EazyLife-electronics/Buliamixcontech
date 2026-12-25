import { alertDialog } from "./ui.js?v=20261221a";
import { auth, db } from "./auth.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, doc, getDoc, getDocs, updateDoc, query, orderBy, runTransaction, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
const METHODS={cash:"Cash",bank_transfer:"Bank transfer",pos:"POS",card:"Card",other:"Other"};
const TERMS={prepaid:"Prepaid",pay_on_delivery:"Pay on delivery",credit:"Credit",installment:"Installment"};
const CLOSED=new Set(["cancelled","returned"]);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=n=>"₦"+Number(n||0).toLocaleString("en-NG");
const pending=new WeakSet();
let observer=null,authStop=null,toggleBound=false;
async function paymentsFor(id){
 const snap=await getDocs(query(collection(db,"orders",id,"payments"),orderBy("createdAt","asc")));
 return snap.docs.map(d=>({id:d.id,...d.data()}));
}
function summary(order,payments){
 const total=Math.max(0,Number(order.total)||0);
 const paid=payments.reduce((s,p)=>s+Math.max(0,Number(p.amount)||0),0);
 const refunded=payments.reduce((s,p)=>s+Math.max(0,Number(p.refundAmount)||0),0);
 const net=Math.max(0,paid-refunded),balance=Math.max(0,total-net);
 return {total,paid,refunded,net,balance,status:net>total?"overpaid":balance===0&&total>0?"paid":net>0?"partial":"unpaid"};
}
async function recordPayment(id,payment){
 const amount=Math.round(Number(payment.amount)*100)/100,method=payment.method||"other";
 if(!Number.isFinite(amount)||amount<=0)throw new Error("Enter a payment amount greater than zero.");
 if(!Object.prototype.hasOwnProperty.call(METHODS,method))throw new Error("Choose a valid payment method.");
 const user=auth.currentUser;if(!user)throw new Error("Admin session expired. Sign in again.");
 const orderRef=doc(db,"orders",id),paymentRef=doc(collection(db,"orders",id,"payments")),financeRef=doc(collection(db,"financeTransactions"));
 // Firestore transactions support document reads, not query reads. Load legacy
 // payment entries first; the order document remains the transaction lock.
 const legacyPayments=await paymentsFor(id);
 await runTransaction(db,async tx=>{
  const orderSnap=await tx.get(orderRef);if(!orderSnap.exists())throw new Error("Order no longer exists.");
  const openingSnap=await tx.get(doc(db,"financeSettings","openingBalances"));
  const order=orderSnap.data();if(CLOSED.has(String(order.status||"").toLowerCase()))throw new Error("Payment collection is closed for this order.");
  const prior=summary(order,legacyPayments);
  const paidBefore=order.paymentTotal==null?prior.paid:Math.max(0,Number(order.paymentTotal)||0);
  const balanceBefore=order.paymentBalance==null?Math.max(0,prior.total-Math.max(0,paidBefore-prior.refunded)):Math.max(0,Number(order.paymentBalance)||0);
  if(amount>balanceBefore)throw new Error("Payment exceeds the outstanding balance of "+money(balanceBefore)+".");
  const paidTotal=paidBefore+amount, netPaid=Math.max(0,paidTotal-prior.refunded), balance=Math.max(0,prior.total-netPaid);
  tx.set(paymentRef,{amount,method,reference:String(payment.reference||"").trim(),note:String(payment.note||"").trim(),receivedAt:serverTimestamp(),createdAt:serverTimestamp(),recordedByUid:user.uid,recordedByEmail:user.email||""});
  const cashAccount=method==="bank_transfer"?"bank":method==="pos"||method==="card"?"pos_clearing":method==="cash"?"cash_on_hand":"other_cash";
  const isApproved=["confirmed","dispatched","delivered"].includes(String(order.status||"").toLowerCase());
  const creditAccount=isApproved?"accounts_receivable":"customer_deposits";
  const depositTotal=isApproved?Math.max(0,Number(order.customerDepositTotal)||0):Math.max(0,Number(order.customerDepositTotal)||0)+amount;
  if(openingSnap.exists())tx.set(financeRef,{type:isApproved?"customer_receipt":"customer_deposit",description:(isApproved?"Customer payment · ":"Customer advance · ")+(order.trackingCode||id),reference:String(payment.reference||"").trim(),orderId:id,effectiveDate:new Date().toISOString().slice(0,10),amount,cashAccount,lines:[{account:cashAccount,debit:amount,credit:0},{account:creditAccount,debit:0,credit:amount}],createdAt:serverTimestamp(),createdByUid:user.uid});
  tx.update(orderRef,{paymentTotal:paidTotal,paymentBalance:balance,paymentStatus:balance===0?"paid":netPaid>0?"partial":"unpaid",...(isApproved?{}:{customerDepositTotal:depositTotal}),paymentUpdatedAt:serverTimestamp()});
 });
}
async function enhance(card){
 if(!card||!card.isConnected||card.querySelector(".buliamix-payment-panel")||pending.has(card))return;
 pending.add(card);
 try{
  const id=card.dataset.orderCard;if(!id)return;
  const [orderSnap,payments]=await Promise.all([
   getDoc(doc(db,"orders",id)),
   paymentsFor(id).catch(()=>[])
  ]);
  if(!orderSnap.exists()||!card.isConnected)return;
  const order={id,...orderSnap.data()},sum=summary(order,payments);
  const closed=CLOSED.has(String(order.status||"").toLowerCase());
  const panel=document.createElement("div");panel.className="buliamix-payment-panel";panel.style.cssText="border-top:1px solid var(--line);padding-top:10px;margin-top:10px";
  const terms=order.paymentTerms||"pay_on_delivery";
  const bankInfo=order.paymentMethod==="bank_transfer"&&order.paymentAccountSnapshot?`<div class="card" style="margin:8px 0"><strong>Customer selected bank transfer</strong><div class="mut">${esc(order.paymentAccountSnapshot.bankName)} · ${esc(order.paymentAccountSnapshot.accountName)} · ${esc(order.paymentAccountSnapshot.accountNumber)}</div><div class="mut">Order reference: ${esc(order.trackingCode||id)}. Verify actual bank credit before recording payment.</div></div>`:"";
  const history=payments.length?payments.map(p=>'<div class="mq"><span>'+esc(METHODS[p.method]||p.method||"Payment")+(p.reference?" · "+esc(p.reference):"")+'</span><strong>'+money(p.amount)+'</strong></div>').join(""):'<p class="mut">No payments recorded yet.</p>';
  if(closed){
   panel.innerHTML='<div class="item"><strong>Payment history</strong><span class="bdg">CLOSED</span></div><p class="mut">Order cancelled · Received before cancellation: '+money(sum.paid)+'</p>'+history;
  }else{
   panel.innerHTML=bankInfo+'<div class="item"><div><strong>Payment</strong><div class="mut">'+esc(TERMS[terms]||terms)+' · '+esc(sum.status.toUpperCase())+'</div></div><div style="text-align:right"><div class="mut">Balance due</div><strong style="color:'+(sum.balance>0?'#b91c1c':'#087E76')+'">'+money(sum.balance)+'</strong></div></div>'+
    '<div style="margin:8px 0">'+history+'</div>'+
    '<div class="two"><div><label>Payment terms</label><select data-payment-terms><option value="pay_on_delivery">Pay on delivery</option><option value="prepaid">Prepaid</option><option value="credit">Credit</option><option value="installment">Installment</option></select></div><div style="display:flex;align-items:end"><button type="button" class="sec" data-payment-toggle '+(sum.balance<=0?'disabled':'')+'>Record payment</button></div></div>'+
    '<div data-payment-form hidden class="card" style="margin-top:8px"><label>Amount received (₦)</label><input data-pay-amount type="number" min="0.01" max="'+sum.balance+'" step="0.01" placeholder="Amount"><label>Method</label><select data-pay-method><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="pos">POS</option><option value="card">Card</option><option value="other">Other</option></select><label>Reference (optional)</label><input data-pay-reference maxlength="120" placeholder="Transfer / POS reference"><label>Note (optional)</label><input data-pay-note maxlength="250" placeholder="Payment note"><button type="button" data-pay-save>Save payment</button></div>';
   panel.querySelector("[data-payment-terms]").value=terms;
   const payMethodSelect=panel.querySelector("[data-pay-method]"); if(payMethodSelect) payMethodSelect.value=order.paymentMethod==="bank_transfer"?"bank_transfer":"cash";
   panel.querySelector("[data-payment-terms]").onchange=async e=>{
    const before=order.paymentTerms||"pay_on_delivery";e.target.disabled=true;
    try{await updateDoc(doc(db,"orders",id),{paymentTerms:e.target.value,paymentTermsUpdatedAt:serverTimestamp()});order.paymentTerms=e.target.value;}
    catch(err){alertDialog(err.message||"Could not update payment terms.");e.target.value=before;}
    finally{e.target.disabled=false;}
   };
   panel.querySelector("[data-payment-toggle]").onclick=()=>{panel.querySelector("[data-payment-form]").hidden=!panel.querySelector("[data-payment-form]").hidden;};
   panel.querySelector("[data-pay-save]").onclick=async e=>{
    const btn=e.currentTarget;btn.disabled=true;btn.textContent="Saving…";
    try{
     await recordPayment(id,{amount:panel.querySelector("[data-pay-amount]").value,method:panel.querySelector("[data-pay-method]").value,reference:panel.querySelector("[data-pay-reference]").value,note:panel.querySelector("[data-pay-note]").value});
     panel.remove();await enhance(card);
    }catch(err){alertDialog(err.message||"Could not record payment.");btn.disabled=false;btn.textContent="Save payment";}
   };
  }
  card.appendChild(panel);
 }catch(err){console.warn("Buliamix Contech payment panel:",err);}
 finally{pending.delete(card);}
}
function start(){
 const target=document.getElementById("ol");if(!target)return;
 if(observer)observer.disconnect();
 observer=new MutationObserver(()=>target.querySelectorAll("[data-order-card]").forEach(c=>{if(c.open)enhance(c);}));
 observer.observe(target,{childList:true,subtree:true});
 target.querySelectorAll("[data-order-card]").forEach(c=>{if(c.open)enhance(c);});
 // Payment details load only when an order card is opened, so a long order list stays fast.
 if(!toggleBound){target.addEventListener("toggle",e=>{const c=e.target;if(c&&c.matches&&c.matches("[data-order-card]")&&c.open)enhance(c);},true);toggleBound=true;}
}
export function initPaymentsAdmin(){
 if(authStop)return;
 authStop=onAuthStateChanged(auth,user=>{
  if(observer){observer.disconnect();observer=null;}
  if(user)start();
 });
}
export function stopPaymentsAdmin(){
 if(observer){observer.disconnect();observer=null;}
 if(authStop){authStop();authStop=null;}
}
initPaymentsAdmin();
