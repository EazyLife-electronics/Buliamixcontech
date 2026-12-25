import { auth, db } from "./auth.js";
import { collection, doc, getDoc, getDocs, onSnapshot, query, orderBy, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { alertDialog, confirmDialog, formDialog } from "./ui.js?v=20261221a";
const $=id=>document.getElementById(id),esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const money=n=>"₦"+Number(n||0).toLocaleString("en-NG",{maximumFractionDigits:2});
const METHODS={cash:"Cash",bank_transfer:"Bank transfer",pos:"POS",other:"Other"};
const CASH={cash_on_hand:"Cash on hand",bank:"Bank",pos_clearing:"POS / card clearing",other_cash:"Other cash"};
let claims=[],balances=[],salespeople=[],remittances=[],stops=[],started=false;
function stop(){stops.forEach(fn=>fn());stops=[];started=false;claims=[];balances=[];salespeople=[];remittances=[];}
function render(){
 if(!$("staffCashPanel")||!$("staffCashSummary")||!$("staffCashPending")||!$("staffCashBalances")||!$("staffCashHistory")||!$("staffRemitHistory")||!$("staffRemitPerson"))return;
 const pending=claims.filter(x=>x.status==="pending");
 const verified=claims.filter(x=>x.status==="verified");
 const held=balances.reduce((s,x)=>s+Math.max(0,Number(x.balance)||0),0);
 const cashRows=salespeople.filter(s=>s.role==="salesman"&&s.status==="approved").map(s=>{const b=balances.find(x=>x.staffUid===s.id);return {...(b||{}),staffUid:s.id,staffName:b?.staffName||s.name||s.email||s.id,balance:Math.max(0,Number(b?.balance)||0)}}).sort((a,b)=>a.staffName.localeCompare(b.staffName));
 $("staffCashSummary").innerHTML='<div class="two"><div class="card"><div class="mut">Awaiting verification</div><h2>'+money(pending.reduce((s,x)=>s+Number(x.amount||0),0))+'</h2><div class="mut">'+pending.length+' submission(s)</div></div><div class="card"><div class="mut">Verified staff cash in custody</div><h2>'+money(held)+'</h2><div class="mut">Not yet remitted to business accounts</div></div></div>';
 $("staffCashPending").innerHTML=pending.length?pending.map(x=>'<div class="card"><div class="item"><strong>'+esc(x.staffName||"Salesperson")+' · '+money(x.amount)+'</strong><span class="bdg warn">Awaiting verification</span></div><div class="mut">'+esc(x.orderCode||x.orderId)+' · '+esc(x.customerName||"Customer")+' · '+esc(METHODS[x.method]||x.method)+' · '+esc(x.reference||"No reference")+'</div><div class="acts" style="margin-top:8px"><button type="button" data-verify="'+esc(x.id)+'">Verify collection</button><button type="button" class="sec" data-reject="'+esc(x.id)+'">Reject claim</button></div></div>').join(""):'<p class="mut">No collection claims awaiting review.</p>';
 $("staffCashBalances").innerHTML=cashRows.length?cashRows.map(x=>'<div class="item" style="border-top:1px solid var(--line);padding:9px 0"><div><strong>'+esc(x.staffName)+'</strong><div class="mut">Approved salesman · verified collections less remittances</div></div><strong>'+money(x.balance)+'</strong></div>').join(""):'<p class="mut">No approved salespeople found.</p>';
 const select=$("staffRemitPerson"),keep=select.value;
 select.innerHTML='<option value="">Choose salesperson</option>'+cashRows.map(x=>'<option value="'+esc(x.staffUid)+'" '+(x.balance<=0?"disabled":"")+'>'+esc(x.staffName)+' · '+money(x.balance)+(x.balance<=0?" (no cash available)":"")+'</option>').join("");
 if(cashRows.some(x=>x.staffUid===keep&&x.balance>0))select.value=keep;
 const history=claims.filter(x=>x.status!=="pending").slice(0,30);
 $("staffCashHistory").innerHTML=history.length?history.map(x=>'<div class="item" style="border-top:1px solid var(--line);padding:7px 0"><div>'+esc(x.staffName||"Staff")+' · '+money(x.amount)+'<div class="mut">'+esc(x.orderCode||x.orderId)+' · '+esc(x.status)+(x.adminNote?" · "+esc(x.adminNote):"")+'</div></div><span class="mut">'+(x.verifiedAt?"Verified":"Reviewed")+'</span></div>').join(""):'<p class="mut">No reviewed claims yet.</p>';
 $("staffRemitHistory").innerHTML=remittances.length?remittances.slice(0,50).map(x=>'<div class="item" style="border-top:1px solid var(--line);padding:7px 0"><div><strong>'+esc(x.staffName||"Salesperson")+' · '+money(x.amount)+'</strong><div class="mut">Received into '+esc(CASH[x.cashAccount]||x.cashAccount||"account")+' · '+esc(x.reference||"No reference")+(x.receivedAt?.toDate?" · "+x.receivedAt.toDate().toLocaleString():"")+'</div></div><span class="bdg ok">Recorded</span></div>').join(""):'<p class="mut">No remittances recorded yet.</p>';
}
async function verify(id){
 const claimRef=doc(db,"staffCollections",id),initialClaim=await getDoc(claimRef);
 if(!initialClaim.exists())throw new Error("Collection claim no longer exists.");
 const initialOrderId=initialClaim.data().orderId;
 if(!initialOrderId)throw new Error("Collection claim has no linked order.");
 // Read any legacy payment entries before the transaction. The order document
 // is re-read inside the transaction and acts as the concurrency lock; once a
 // concurrent payment writes paymentTotal, a retry uses that canonical total.
 const claimSnap=await getDocs(collection(db,"orders",initialOrderId,"payments"));
 const legacyPaid=claimSnap.docs.reduce((sum,d)=>sum+Math.max(0,Number(d.data().amount)||0),0);
 const legacyRefunded=claimSnap.docs.reduce((sum,d)=>sum+Math.max(0,Number(d.data().refundAmount)||0),0);
 await runTransaction(db,async tx=>{
  const cs=await tx.get(claimRef);if(!cs.exists())throw new Error("Collection claim no longer exists.");
  const c=cs.data();if(c.status!=="pending")throw new Error("This claim has already been reviewed.");if(c.orderId!==initialOrderId)throw new Error("The linked order changed during verification. Refresh and retry.");
  const orderRef=doc(db,"orders",c.orderId),balanceRef=doc(db,"staffCashBalances",c.staffUid),openingRef=doc(db,"financeSettings","openingBalances"),lockRef=doc(db,"staffCollectionLocks",c.orderId);
  const [os,bs,fs,ls]=await Promise.all([tx.get(orderRef),tx.get(balanceRef),tx.get(openingRef),tx.get(lockRef)]);
  if(!os.exists())throw new Error("Linked order no longer exists.");
  const o=os.data();if(o.salesmanId!==c.staffUid)throw new Error("The order is not assigned to this salesperson.");
  if(!["confirmed","dispatched","delivered"].includes(String(o.status||"").toLowerCase()))throw new Error("Only approved orders can receive verified payments.");
  const amount=Number(c.amount)||0,paid=o.paymentTotal==null?legacyPaid:Math.max(0,Number(o.paymentTotal)||0),refunded=legacyRefunded,due=Math.max(0,Number(o.total||0)-Math.max(0,paid-refunded));
  if(amount<=0||amount>due+.001)throw new Error("The amount now exceeds the order's outstanding balance. Review the order before proceeding.");
  if(!fs.exists())throw new Error("Establish the finance opening position before verifying collections.");
  const payRef=doc(collection(db,"orders",c.orderId,"payments")),journalRef=doc(collection(db,"financeTransactions"));
  const method=c.method||"other",heldByStaff=method==="cash"||method==="other",cashAccount=method==="bank_transfer"?"bank":method==="pos"?"pos_clearing":"staff_cash_custody",cashBalance=bs.exists()?Number(bs.data().balance)||0:0;
  tx.set(payRef,{amount,method,reference:c.reference||"",note:"Verified salesperson collection",receivedAt:serverTimestamp(),createdAt:serverTimestamp(),recordedByUid:auth.currentUser.uid,collectedByUid:c.staffUid,collectionClaimId:id});
  const newPaid=paid+amount,newDue=Math.max(0,due-amount);
  tx.update(orderRef,{paymentTotal:newPaid,paymentBalance:newDue,paymentStatus:newDue<=.001?"paid":"partial",paymentUpdatedAt:serverTimestamp()});
  if(heldByStaff)tx.set(balanceRef,{staffUid:c.staffUid,staffName:c.staffName||"Salesperson",balance:cashBalance+amount,updatedAt:serverTimestamp(),updatedByUid:auth.currentUser.uid},{merge:true});
  tx.set(journalRef,{type:"staff_collection_verified",description:"Verified customer collection · "+(c.orderCode||c.orderId),reference:c.reference||"",orderId:c.orderId,staffUid:c.staffUid,effectiveDate:new Date().toISOString().slice(0,10),amount,cashAccount,lines:[{account:cashAccount,debit:amount,credit:0},{account:"accounts_receivable",debit:0,credit:amount}],createdAt:serverTimestamp(),createdByUid:auth.currentUser.uid});
  tx.update(claimRef,{status:"verified",verifiedAt:serverTimestamp(),verifiedByUid:auth.currentUser.uid});
  if(ls.exists()&&ls.data().claimId===id)tx.delete(lockRef);
 });
}
async function reject(id){
 const result=await formDialog({title:"Reject collection claim",text:"Give a clear reason so the salesperson can understand the decision.",fields:[{name:"note",label:"Reason for rejection",type:"textarea",required:true,maxlength:240}],ok:"Reject claim",danger:true});if(!result||!result.note)return;
 await runTransaction(db,async tx=>{const r=doc(db,"staffCollections",id),s=await tx.get(r);if(!s.exists()||s.data().status!=="pending")throw new Error("Claim is no longer pending.");const c=s.data(),lockRef=doc(db,"staffCollectionLocks",c.orderId),lock=await tx.get(lockRef);tx.update(r,{status:"rejected",adminNote:result.note.slice(0,240),reviewedAt:serverTimestamp(),reviewedByUid:auth.currentUser.uid});if(lock.exists()&&lock.data().claimId===id)tx.delete(lockRef);});
}
async function remit(e){
 e.preventDefault();const uid=$("staffRemitPerson").value,amount=Math.round(Number($("staffRemitAmount").value)*100)/100,account=$("staffRemitAccount").value,reference=$("staffRemitReference").value.trim();
 if(!uid||!Number.isFinite(amount)||amount<=0||!Object.prototype.hasOwnProperty.call(CASH,account)){alertDialog("Choose a salesperson, a valid receiving account and a positive remittance amount.");return;}
 const row=balances.find(x=>x.staffUid===uid);if(!row||amount>Number(row.balance)+.001){alertDialog("Remittance exceeds verified cash currently held by this salesperson.");return;}
 if(!await confirmDialog({title:"Record staff remittance?",text:"Confirm that "+money(amount)+" from "+(row.staffName||"this salesperson")+" has physically reached the selected business account. This will reduce staff cash custody.",ok:"Confirm remittance"}))return;
 const btn=$("staffRemitSave");btn.disabled=true;
 try{
  await runTransaction(db,async tx=>{
   const br=doc(db,"staffCashBalances",uid),bs=await tx.get(br),opening=await tx.get(doc(db,"financeSettings","openingBalances"));
   if(!bs.exists()||!opening.exists())throw new Error("Staff balance or finance opening record is missing.");
   const available=Number(bs.data().balance)||0;if(amount>available+.001)throw new Error("The verified staff balance changed. Refresh and try again.");
   const j=doc(collection(db,"financeTransactions")),r=doc(collection(db,"staffRemittances"));
   tx.update(br,{balance:Math.max(0,available-amount),updatedAt:serverTimestamp(),updatedByUid:auth.currentUser.uid});
   tx.set(r,{staffUid:uid,staffName:row.staffName||"",amount,cashAccount:account,reference,status:"verified",receivedAt:serverTimestamp(),receivedByUid:auth.currentUser.uid});
   tx.set(j,{type:"staff_cash_remittance",description:"Cash remitted by "+(row.staffName||"salesperson"),reference,staffUid:uid,effectiveDate:new Date().toISOString().slice(0,10),amount,cashAccount:account,lines:[{account, debit:amount,credit:0},{account:"staff_cash_custody",debit:0,credit:amount}],createdAt:serverTimestamp(),createdByUid:auth.currentUser.uid});
  });
  $("staffRemitForm")?.reset();alertDialog("Remittance recorded and staff cash balance updated.");
 }catch(err){alertDialog("Could not record remittance: "+err.message);}
 finally{btn.disabled=false;}
}
export function initStaffCash(){
 if(started)return;started=true;
 const panel=$("staffCashPanel");if(!panel){started=false;console.error("Buliamix Contech staff cash panel is missing from admin.html.");return;}
 panel.addEventListener("click",async e=>{
  const v=e.target.closest("[data-verify]"),r=e.target.closest("[data-reject]");
  try{if(v){v.disabled=true;await verify(v.dataset.verify);alertDialog("Collection verified. Order payment and staff cash custody updated.");}
   if(r){r.disabled=true;await reject(r.dataset.reject);alertDialog("Collection claim rejected.");}}
  catch(err){alertDialog(err.message||"Could not process collection.");}
 });
 const remitForm=$("staffRemitForm");if(remitForm)remitForm.onsubmit=remit;else console.error("Buliamix Contech staff remittance form is missing from admin.html.");
 stops.push(onSnapshot(query(collection(db,"staffCollections"),orderBy("createdAt","desc")),s=>{claims=s.docs.map(d=>({id:d.id,...d.data()}));render();},e=>{$("staffCashPending").textContent="Could not load claims: "+e.message;}));
 stops.push(onSnapshot(collection(db,"staffCashBalances"),s=>{balances=s.docs.map(d=>({id:d.id,...d.data(),staffUid:d.id}));render();},e=>{$("staffCashBalances").textContent="Could not load staff balances: "+e.message;}));
 stops.push(onSnapshot(collection(db,"staff"),s=>{salespeople=s.docs.map(d=>({id:d.id,...d.data()}));render();},e=>{$("staffCashBalances").textContent="Could not load approved staff directory: "+e.message;}));
 stops.push(onSnapshot(query(collection(db,"staffRemittances"),orderBy("receivedAt","desc")),s=>{remittances=s.docs.map(d=>({id:d.id,...d.data()}));render();},e=>{$("staffRemitHistory").textContent="Could not load remittance history: "+e.message;}));
}
export function stopStaffCash(){stop();}
