import { alertDialog, confirmDialog, formDialog } from "./ui.js?v=20261221a";
import { auth, db } from "./auth.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, doc, getDoc, onSnapshot, query, orderBy, runTransaction, serverTimestamp, setDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = id => document.getElementById(id);
const money = n => "₦" + Number(n || 0).toLocaleString("en-NG", {maximumFractionDigits:2});
const num = v => Math.max(0, Number(v) || 0);
const esc = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let products=[], warehouse=new Map(), staff=[], orders=[], locations=new Map(), balances=new Map(), transfers=[], receipts=[], movements=[], stops=[], started=false, busy=new Set();

const balanceId=(uid,pid)=>uid+"_"+pid;
const locationName=uid=>staff.find(s=>s.id===uid)?.name||locations.get(uid)?.name||"Salesperson";
function movementLocation(m){if(m.toLocationId==="warehouse"&&m.fromLocationId)return locationName(m.fromLocationId)+" → Main warehouse";if(m.toLocationId&&m.toLocationId!=="warehouse")return "Main warehouse → "+locationName(m.toLocationId);if(m.locationId==="supplier_transit")return "Supplier transit";if(m.locationId&&m.locationId!=="warehouse")return locationName(m.locationId);return "Main warehouse";}
function locationRows(uid){return products.map(p=>{const v=balances.get(balanceId(uid,p.id))||{};return {product:p,qty:num(v.quantityOnHand),cost:num(v.costPrice)};}).filter(x=>x.qty>0);}
function warehouseQty(pid){return num(warehouse.get(pid)?.quantityOnHand);}
function stopAll(){stops.forEach(fn=>fn());stops=[];started=false;products=[];warehouse=new Map();staff=[];locations=new Map();balances=new Map();orders=[];transfers=[];receipts=[];movements=[];}
function toast(t){const el=$("toast");if(!el)return;el.textContent=t;el.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.hidden=true,2600);}

async function ensureStaffLocations(rows){
 for(const s of rows){
  const ref=doc(db,"stockLocations",s.id),snap=await getDoc(ref);
  if(!snap.exists())await setDoc(ref,{ownerUid:s.id,name:s.name||"Salesperson",type:"salesman",active:true,createdAt:serverTimestamp(),createdByUid:auth.currentUser.uid});
  else if(snap.data().name!==s.name)await setDoc(ref,{name:s.name||"Salesperson",updatedAt:serverTimestamp(),updatedByUid:auth.currentUser.uid},{merge:true});
 }
}
function render(){
 const panel=$("sn");if(!panel)return;
 const activeStaff=staff.filter(s=>s.status==="approved"&&s.role==="salesman");
 const warehouseValue=products.reduce((sum,p)=>sum+warehouseQty(p.id)*num(warehouse.get(p.id)?.costPrice),0);
 const sellerValue=[...balances.values()].reduce((sum,v)=>sum+num(v.quantityOnHand)*num(v.costPrice),0);
 const inTransit=transfers.filter(t=>t.status==="in_transit");
 const transitValue=inTransit.reduce((sum,t)=>sum+(t.items||[]).reduce((n,x)=>n+num(x.qty)*num(x.unitCost),0),0);
 const pending=transfers.filter(t=>t.status==="requested").length;
 const accountability=activeStaff.map(s=>{const rows=locationRows(s.id),value=rows.reduce((n,x)=>n+x.qty*x.cost,0),sales=orders.filter(o=>o.salesmanId===s.id&&["confirmed","dispatched","delivered"].includes(String(o.status||"").toLowerCase())),revenue=sales.reduce((n,o)=>n+num(o.total),0),collected=sales.reduce((n,o)=>n+Math.min(num(o.total),num(o.paymentTotal)),0);return {name:s.name||"Salesperson",uid:s.id,units:rows.reduce((n,x)=>n+x.qty,0),stock:value,orders:sales.length,sales:revenue,collected,credit:Math.max(0,revenue-collected)};});
 const requestedTransfers=transfers.filter(t=>t.status==="requested").sort((a,b)=>(b.requestedAt?.seconds||0)-(a.requestedAt?.seconds||0));
 const activeTransfers=transfers.filter(t=>["approved","in_transit"].includes(t.status)).sort((a,b)=>(b.requestedAt?.seconds||0)-(a.requestedAt?.seconds||0));
 const requestCard=t=>{
  const lines=(t.items||[]).map(x=>'<div class="mq"><span>'+esc(x.productName||"Product")+'</span><strong>'+num(x.qty)+' '+esc(x.unit||"unit")+'</strong></div>').join("");
  const requester=t.requestedByName||staff.find(s=>s.id===t.toUid)?.name||"Salesperson";
  const actions=t.status==="requested"?'<button class="sec" data-edit-request="'+esc(t.id)+'">Edit request</button><button data-approve="'+esc(t.id)+'">Approve</button><button class="del" data-reject="'+esc(t.id)+'">Decline</button>':t.status==="approved"?(t.type==="recall"?'<button data-recall-dispatch="'+esc(t.id)+'">Dispatch recalled stock</button>':'<button data-dispatch="'+esc(t.id)+'">Dispatch from warehouse</button>'):t.status==="in_transit"?(t.type==="recall"?'<button data-recall-receive="'+esc(t.id)+'">Receive into warehouse</button>':(receipts.some(r=>r.transferId===t.id&&r.status==="pending")?'<button data-receive="'+esc(t.id)+'">Review receipt and add stock</button>':'<span class="bdg warn">Awaiting salesperson receipt</span>')):"";
  return '<div class="card"><div class="item"><strong>'+esc(t.type==="recall"?(t.fromName||"Stock recall"):(t.toName||requester))+'</strong><span class="bdg '+(t.status==="in_transit"?"warn":"ok")+'">'+esc(t.status.replace("_"," "))+'</span></div><p class="mut">'+(t.status==="requested"?"Requested by "+esc(requester)+" · ":"")+esc(t.requestNote||"Stock replenishment request")+' · '+esc(t.id)+'</p>'+lines+'<div class="acts">'+actions+'</div></div>';
 };
 const requestQueue='<div class="card"><h2 style="margin-top:0">Requests awaiting admin review ('+requestedTransfers.length+')</h2><p class="mut">Review the salesperson, requested products and quantities. You can adjust quantities or the note before approving. Approval does not deduct warehouse stock; dispatch does.</p>'+(requestedTransfers.map(requestCard).join("")||'<p class="mut">No pending stock requests.</p>')+'</div><div class="card"><h2 style="margin-top:0">Approved issues and stock in transit</h2>'+(activeTransfers.map(requestCard).join("")||'<p class="mut">No approved transfers or stock in transit.</p>')+'</div>';
 panel.innerHTML=
 '<div class="two"><div class="card"><div class="mut">Main warehouse · cost value</div><h2>'+money(warehouseValue)+'</h2></div><div class="card"><div class="mut">Salespeople holding stock</div><h2>'+money(sellerValue)+'</h2></div><div class="card"><div class="mut">Stock in internal transit</div><h2>'+money(transitValue)+'</h2></div><div class="card"><div class="mut">Requests awaiting approval</div><h2>'+pending+'</h2></div></div>'+
 requestQueue+
 '<div class="card"><h2 style="margin-top:0">Stock movement control</h2><p class="mut">Warehouse stock is issued only after approval and dispatch. Dispatched stock remains in transit until the salesperson confirms physical receipt. Every step is recorded. Drop points are treated as the responsible salesperson’s holding location, not a separate stock pool.</p></div>'+
 '<div class="card"><h2 style="margin-top:0">Salesperson stock accounts</h2>'+activeStaff.map(s=>{
  const rows=locationRows(s.id),value=rows.reduce((n,x)=>n+x.qty*x.cost,0);
  return '<details class="card"><summary><strong>'+esc(s.name||"Salesperson")+'</strong> · '+money(value)+' · '+rows.reduce((n,x)=>n+x.qty,0)+' units</summary>'+
   (rows.map(x=>'<div class="mq"><span>'+esc(x.product.name||"Product")+'</span><strong>'+x.qty+' '+esc(x.product.unit||"unit")+'</strong><span class="mut">'+money(x.qty*x.cost)+'</span><button class="sec" data-recall="'+esc(s.id)+'" data-product="'+esc(x.product.id)+'">Recall</button></div>').join("")||'<p class="mut">No stock currently assigned.</p>')+
   '<div class="acts"><button class="sec" data-recall-all="'+esc(s.id)+'">Recall all stock</button></div></details>';
 }).join("")||'<p class="mut">No approved salespeople yet.</p>'+'</div>'+
 '<div class="card"><h2 style="margin-top:0">Salesperson accountability</h2><p class="mut">Compare stock still in each salesperson’s custody with approved sales, recorded customer collections and customer credit outstanding.</p><div style="overflow:auto"><table><thead><tr><th>Salesperson</th><th>Units held</th><th>Stock at cost</th><th>Approved sales</th><th>Collected</th><th>Customer credit</th></tr></thead><tbody>'+accountability.map(x=>'<tr><td>'+esc(x.name)+'</td><td>'+x.units+'</td><td>'+money(x.stock)+'</td><td>'+money(x.sales)+'</td><td>'+money(x.collected)+'</td><td>'+money(x.credit)+'</td></tr>').join("")+'</tbody></table></div></div>'+
 '<div class="card"><h2 style="margin-top:0">Recent stock movement audit</h2><p class="mut">Every receipt, issue, sale, recall, return and adjustment is recorded against a product and holding location.</p>'+movements.slice(0,50).map(m=>'<div class="mq"><strong>'+esc(m.productName||"Product")+'</strong><span>'+((Number(m.quantity)>0?"+":"")+Number(m.quantity))+' '+esc(m.unit||"unit")+'</span><span>'+esc(movementLocation(m))+'</span><span class="mut">'+esc(m.reason||m.type||"Movement")+' · '+esc(m.reference||m.orderId||m.transferId||"")+'</span></div>').join("")+'</div>'+
  '<div class="card"><h2 style="margin-top:0">Start an admin stock issue</h2><form id="snIssue"><div class="two"><div><label>Salesperson</label><select id="snPerson" required><option value="">Choose salesperson</option>'+activeStaff.map(s=>'<option value="'+esc(s.id)+'">'+esc(s.name)+'</option>').join("")+'</select></div><div><label>Product</label><select id="snProduct" required><option value="">Choose product</option>'+products.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+' ('+esc(p.unit||"unit")+')</option>').join("")+'</select></div></div><label>Quantity</label><input id="snQty" type="number" min="1" step="1" required><label>Reason / reference</label><input id="snReason" maxlength="160" placeholder="Replenishment, market deployment…"><button type="submit">Create approved issue</button></form></div>';
 const issueForm=panel.querySelector("#snIssue");
 if(issueForm)issueForm.onsubmit=createAdminIssue;else console.error("Buliamix Contech stock issue form is missing after panel render.");
 panel.querySelectorAll("[data-edit-request]").forEach(b=>b.onclick=()=>editTransferRequest(b.dataset.editRequest));
 panel.querySelectorAll("[data-approve]").forEach(b=>b.onclick=()=>setTransferStatus(b.dataset.approve,"approved"));
 panel.querySelectorAll("[data-reject]").forEach(b=>b.onclick=()=>setTransferStatus(b.dataset.reject,"rejected"));
 panel.querySelectorAll("[data-dispatch]").forEach(b=>b.onclick=()=>dispatchTransfer(b.dataset.dispatch));
 panel.querySelectorAll("[data-receive]").forEach(b=>b.onclick=()=>receiveIssue(b.dataset.receive));
 panel.querySelectorAll("[data-recall]").forEach(b=>b.onclick=()=>createRecall(b.dataset.recall,b.dataset.product,false));
 panel.querySelectorAll("[data-recall-all]").forEach(b=>b.onclick=()=>createRecall(b.dataset.recall,"",true));
 panel.querySelectorAll("[data-recall-dispatch]").forEach(b=>b.onclick=()=>dispatchRecall(b.dataset.recallDispatch));
 panel.querySelectorAll("[data-recall-receive]").forEach(b=>b.onclick=()=>receiveRecall(b.dataset.recallReceive));
}
async function editTransferRequest(id){
 const t=transfers.find(x=>x.id===id);
 if(!t||t.status!=="requested"){alertDialog("This request is no longer awaiting review.");return;}
 const fields=(t.items||[]).map((line,i)=>({name:"qty_"+i,label:(line.productName||"Product")+" quantity ("+(line.unit||"unit")+")",type:"number",min:0,step:1,required:true,value:String(num(line.qty))}));
 fields.push({name:"note",label:"Request note",type:"textarea",value:t.requestNote||"",maxlength:240});
 const result=await formDialog({title:"Review and edit stock request",text:"Adjust quantities as needed. Set a line to zero to remove it. At least one product must remain. Changes are saved to the request only; no stock moves until dispatch.",fields,ok:"Save changes"});
 if(!result)return;
 const items=(t.items||[]).map((line,i)=>({...line,qty:Number(result["qty_"+i])})).filter(line=>Number.isInteger(line.qty)&&line.qty>0);
 if(!items.length||(t.items||[]).some((line,i)=>!Number.isInteger(Number(result["qty_"+i]))||Number(result["qty_"+i])<0)){alertDialog("Keep at least one product and enter valid whole-number quantities.");return;}
 try{
  await runTransaction(db,async tx=>{
   const ref=doc(db,"stockTransfers",id),snap=await tx.get(ref);
   if(!snap.exists()||snap.data().status!=="requested")throw new Error("This request has already been reviewed.");
   tx.update(ref,{items,requestNote:String(result.note||"").slice(0,240),editedAt:serverTimestamp(),editedByUid:auth.currentUser.uid});
  });
  toast("Stock request updated.");
 }catch(e){alertDialog(e.message||"Could not update stock request.");}
}
async function setTransferStatus(id,status){
 const ok=await confirmDialog({title:status==="approved"?"Approve stock request?":"Reject stock request?",text:"This does not move any stock. Stock leaves the warehouse only when you dispatch it.",ok:status==="approved"?"Approve":"Reject",danger:status==="rejected"});
 if(!ok)return;
 try{await runTransaction(db,async tx=>{const ref=doc(db,"stockTransfers",id),snap=await tx.get(ref);if(!snap.exists()||snap.data().status!=="requested")throw new Error("This request is no longer awaiting approval.");tx.update(ref,{status,reviewedAt:serverTimestamp(),reviewedByUid:auth.currentUser.uid});});toast("Request "+status);}
 catch(e){alertDialog(e.message);}
}
async function createAdminIssue(e){
 e.preventDefault();const uid=$("snPerson").value,pid=$("snProduct").value,qty=Number($("snQty").value),p=products.find(x=>x.id===pid),s=staff.find(x=>x.id===uid);
 if(!uid||!p||!Number.isInteger(qty)||qty<=0){alertDialog("Choose a salesperson and product, and enter a whole-number quantity.");return;}
 try{const ref=doc(collection(db,"stockTransfers"));await setDoc(ref,{type:"issue",fromLocationId:"warehouse",toLocationId:uid,toUid:uid,toName:s?.name||"Salesperson",items:[{productId:pid,productName:p.name||"Product",unit:p.unit||"unit",qty}],status:"approved",requestNote:$("snReason").value.trim()||"Admin-issued stock",requestedByUid:auth.currentUser.uid,requestedByName:"Admin",requestedAt:serverTimestamp(),reviewedAt:serverTimestamp(),reviewedByUid:auth.currentUser.uid,createdByAdmin:true});e.target.reset();toast("Issue created. Dispatch it when ready.");}
 catch(err){alertDialog("Could not create stock issue: "+err.message);}
}
async function dispatchTransfer(id){
 const ok=await confirmDialog({title:"Dispatch stock from warehouse?",text:"Warehouse quantities will reduce now. The stock will remain in transit until the salesperson confirms receipt.",ok:"Dispatch stock"});
 if(!ok)return;
 try{
  await runTransaction(db,async tx=>{
   const tr=doc(db,"stockTransfers",id),snap=await tx.get(tr);if(!snap.exists()||snap.data().status!=="approved")throw new Error("This transfer is no longer approved.");
   const t=snap.data(),changes=[];
   for(const line of t.items||[]){const ref=doc(db,"inventory",line.productId),ss=await tx.get(ref),v=ss.exists()?ss.data():{},before=num(v.quantityOnHand),qty=num(line.qty);if(!Number.isInteger(qty)||qty<=0||before<qty)throw new Error("Insufficient warehouse stock for "+(line.productName||"a product")+". Available: "+before+".");changes.push({ref,line,v,before,after:before-qty,cost:num(v.costPrice)});}
   const savedItems=[];
   for(const c of changes){tx.set(c.ref,{...c.v,quantityOnHand:c.after,updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid},{merge:true});const m=doc(collection(db,"inventoryMovements"));tx.set(m,{productId:c.line.productId,productName:c.line.productName,unit:c.line.unit,type:"warehouse_dispatch",quantity:-num(c.line.qty),previousQty:c.before,newQty:c.after,unitCost:c.cost,totalCost:c.cost*num(c.line.qty),reason:"Stock dispatched to "+(t.toName||"salesperson"),transferId:id,locationId:"warehouse",toLocationId:t.toLocationId,ownerUid:t.toUid,createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});savedItems.push({...c.line,unitCost:c.cost,totalCost:c.cost*num(c.line.qty)});}
   tx.update(tr,{items:savedItems,status:"in_transit",dispatchedAt:serverTimestamp(),dispatchedByUid:auth.currentUser.uid});
  });toast("Stock dispatched. Awaiting physical receipt.");
 }catch(e){alertDialog(e.message||"Could not dispatch stock.");}
}
async function receiveIssue(id){
 const ok=await confirmDialog({title:"Confirm stock received?",text:"This adds the dispatched stock to the salesperson’s accountable holding inventory.",ok:"Confirm receipt"});
 if(!ok)return;
 try{
  await runTransaction(db,async tx=>{
   const tr=doc(db,"stockTransfers",id),snap=await tx.get(tr);
   if(!snap.exists()||snap.data().status!=="in_transit")throw new Error("This transfer is no longer awaiting receipt.");
   const t=snap.data(),receipt=receipts.find(r=>r.transferId===id&&r.status==="pending");
   if(!receipt)throw new Error("No receipt confirmation from the salesperson was found.");
   const receiptRef=doc(db,"stockReceipts",receipt.id),receiptSnap=await tx.get(receiptRef);
   if(!receiptSnap.exists()||receiptSnap.data().status!=="pending"||receiptSnap.data().transferId!==id)throw new Error("The receipt confirmation has already been processed.");
   const counted=receiptSnap.data().items||[],planned=new Map((t.items||[]).map(x=>[x.productId,x]));
   if(counted.length!==planned.size||counted.some(x=>!planned.has(x.productId)||!Number.isInteger(Number(x.qty))||Number(x.qty)<0||Number(x.qty)>num(planned.get(x.productId).qty)))throw new Error("Receipt counts do not match the dispatched products or quantities.");
   const changes=[];
   for(const line of counted){if(num(line.qty)<=0)continue;const ref=doc(db,"locationInventory",balanceId(t.toUid,line.productId)),ss=await tx.get(ref);changes.push({line,ref,v:ss.exists()?ss.data():{}});}
   for(const c of changes){
    const line=c.line,dispatched=planned.get(line.productId),before=num(c.v.quantityOnHand),qty=num(line.qty),incomingCost=num(dispatched.unitCost),oldCost=num(c.v.costPrice),after=before+qty,averageCost=after>0?((before*oldCost)+(qty*incomingCost))/after:incomingCost;
    tx.set(c.ref,{locationId:t.toLocationId,ownerUid:t.toUid,productId:line.productId,productName:line.productName,unit:line.unit,quantityOnHand:after,costPrice:averageCost,updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid,lastTransferId:id},{merge:true});
    const m=doc(collection(db,"inventoryMovements"));
    tx.set(m,{productId:line.productId,productName:line.productName,unit:line.unit,type:"salesman_receipt",quantity:qty,previousQty:before,newQty:after,unitCost:incomingCost,totalCost:qty*incomingCost,reason:"Salesperson confirmed actual quantity received",transferId:id,locationId:t.toLocationId,ownerUid:t.toUid,createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});
   }
   const discrepancy=counted.filter(x=>num(x.qty)<num(planned.get(x.productId).qty)).map(x=>({productId:x.productId,productName:x.productName,expected:num(planned.get(x.productId).qty),received:num(x.qty),short:num(planned.get(x.productId).qty)-num(x.qty)}));
   for(const d of discrepancy){const m=doc(collection(db,"inventoryMovements"));tx.set(m,{productId:d.productId,productName:d.productName,type:"salesman_receipt_shortage",quantity:0,expectedQty:d.expected,receivedQty:d.received,shortQty:d.short,reason:"Short shipment discrepancy recorded; only counted units added to salesperson stock",transferId:id,locationId:t.toLocationId,ownerUid:t.toUid,createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});}
   tx.update(tr,{status:"received",receivedAt:serverTimestamp(),receivedByUid:t.toUid,receiptConfirmedByAdmin:auth.currentUser.uid,receivedItems:counted,receiptDiscrepancy:discrepancy});
   tx.update(receiptRef,{status:"accepted",reviewedAt:serverTimestamp(),reviewedByUid:auth.currentUser.uid});
  });toast("Stock received into salesperson inventory.");
 }catch(e){alertDialog(e.message||"Could not confirm receipt.");}
}
async function createRecall(uid,pid,all){
 let items=[];
 if(all)items=locationRows(uid).map(x=>({productId:x.product.id,productName:x.product.name||"Product",unit:x.product.unit||"unit",qty:x.qty})).filter(x=>x.qty>0);
 else{const row=locationRows(uid).find(x=>x.product.id===pid);if(!row)return;const r=await formDialog({title:"Recall "+row.product.name,fields:[{name:"qty",label:"Quantity to recall (available "+row.qty+")",type:"number",min:1,max:row.qty,step:1,required:true}],ok:"Create recall"});if(!r)return;const qty=Number(r.qty);if(!Number.isInteger(qty)||qty<=0||qty>row.qty){alertDialog("Enter a valid quantity within the available balance.");return;}items=[{productId:row.product.id,productName:row.product.name||"Product",unit:row.product.unit||"unit",qty}];}
 if(!items.length){alertDialog("There is no stock available to recall.");return;}
 const ok=await confirmDialog({title:all?"Recall all salesperson stock?":"Create stock recall?",text:"The selected quantities will be removed from the salesperson’s available balance when dispatched, then returned to the warehouse after receipt.",ok:"Create recall"});
 if(!ok)return;
 try{await setDoc(doc(collection(db,"stockTransfers")),{type:"recall",fromLocationId:uid,fromUid:uid,fromName:locationName(uid),toLocationId:"warehouse",items,status:"approved",requestNote:"Admin stock recall",requestedByUid:auth.currentUser.uid,requestedByName:"Admin",requestedAt:serverTimestamp(),reviewedAt:serverTimestamp(),reviewedByUid:auth.currentUser.uid,createdByAdmin:true});toast("Recall created. Dispatch it from the transfer queue.");}
 catch(e){alertDialog("Could not create recall: "+e.message);}
}
async function dispatchRecall(id){
 await runTransaction(db,async tx=>{
  const tr=doc(db,"stockTransfers",id),snap=await tx.get(tr);if(!snap.exists()||snap.data().status!=="approved")throw new Error("Recall is no longer approved.");
  const t=snap.data(),changes=[];
  for(const line of t.items||[]){const ref=doc(db,"locationInventory",balanceId(t.fromUid,line.productId)),ss=await tx.get(ref),v=ss.exists()?ss.data():{},before=num(v.quantityOnHand),qty=num(line.qty);if(before<qty)throw new Error("The salesperson no longer has enough "+line.productName+".");changes.push({ref,line,v,before,after:before-qty,cost:num(v.costPrice)});}
  const saved=[];
  for(const c of changes){tx.set(c.ref,{...c.v,quantityOnHand:c.after,updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid},{merge:true});const m=doc(collection(db,"inventoryMovements"));tx.set(m,{productId:c.line.productId,productName:c.line.productName,unit:c.line.unit,type:"salesman_dispatch_return",quantity:-num(c.line.qty),previousQty:c.before,newQty:c.after,unitCost:c.cost,totalCost:c.cost*num(c.line.qty),reason:"Admin recalled stock to warehouse",transferId:id,locationId:t.fromLocationId,toLocationId:"warehouse",ownerUid:t.fromUid,createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});saved.push({...c.line,unitCost:c.cost,totalCost:c.cost*num(c.line.qty)});}
  tx.update(tr,{items:saved,status:"in_transit",dispatchedAt:serverTimestamp(),dispatchedByUid:auth.currentUser.uid});
 });
}
async function receiveRecall(id){
 const transfer=transfers.find(x=>x.id===id);if(!transfer||transfer.status!=="in_transit"||transfer.type!=="recall")return;
 const counted=[];
 for(const line of transfer.items||[]){const result=await formDialog({title:"Count returned · "+(line.productName||"Product"),fields:[{name:"qty",label:"Actual quantity returned (sent "+Number(line.qty)+")",type:"number",min:0,max:Number(line.qty),step:1,required:true}],ok:"Save count"});if(!result)return;const qty=Number(result.qty);if(!Number.isInteger(qty)||qty<0||qty>Number(line.qty)){alertDialog("Enter a whole-number quantity between zero and the dispatched quantity.");return;}counted.push({...line,qty});}
 if(!await confirmDialog({title:"Confirm warehouse receipt?",text:"Only the counted quantities will be returned to warehouse stock. Any shortage will be recorded for investigation.",ok:"Confirm receipt"}))return;
 try{
  await runTransaction(db,async tx=>{
   const tr=doc(db,"stockTransfers",id),snap=await tx.get(tr);
   if(!snap.exists()||snap.data().status!=="in_transit"||snap.data().type!=="recall")throw new Error("Recall is not awaiting warehouse receipt.");
   const t=snap.data(),planned=new Map((t.items||[]).map(x=>[x.productId,x]));
   if(counted.length!==planned.size||counted.some(x=>!planned.has(x.productId)||!Number.isInteger(Number(x.qty))||Number(x.qty)<0||Number(x.qty)>num(planned.get(x.productId).qty)))throw new Error("Returned counts do not match the dispatched products or quantities.");
   const changes=[];
   for(const line of counted){if(num(line.qty)<=0)continue;const ref=doc(db,"inventory",line.productId),ss=await tx.get(ref);changes.push({line,planned:planned.get(line.productId),ref,v:ss.exists()?ss.data():{}});}
   for(const c of changes){
    const line=c.line,v=c.v,before=num(v.quantityOnHand),qty=num(line.qty),cost=num(c.planned.unitCost),after=before+qty,oldCost=num(v.costPrice),avg=after>0?((before*oldCost)+(qty*cost))/after:cost;
    tx.set(c.ref,{productId:line.productId,productName:line.productName,unit:line.unit,quantityOnHand:after,costPrice:avg,updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid},{merge:true});
    const m=doc(collection(db,"inventoryMovements"));
    tx.set(m,{productId:line.productId,productName:line.productName,unit:line.unit,type:"warehouse_recall_receipt",quantity:qty,previousQty:before,newQty:after,unitCost:cost,totalCost:qty*cost,reason:"Recalled stock received at warehouse",transferId:id,locationId:"warehouse",fromLocationId:t.fromLocationId,ownerUid:t.fromLocationId,createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});
   }
   const discrepancy=counted.filter(x=>num(x.qty)<num(planned.get(x.productId).qty)).map(x=>({productId:x.productId,productName:x.productName,expected:num(planned.get(x.productId).qty),received:num(x.qty),short:num(planned.get(x.productId).qty)-num(x.qty)}));
   for(const d of discrepancy){const m=doc(collection(db,"inventoryMovements"));tx.set(m,{productId:d.productId,productName:d.productName,type:"warehouse_recall_shortage",quantity:0,expectedQty:d.expected,receivedQty:d.received,shortQty:d.short,reason:"Short recall receipt recorded; only counted units returned to warehouse",transferId:id,locationId:"warehouse",fromLocationId:t.fromLocationId,ownerUid:t.fromLocationId,createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});}
   tx.update(tr,{status:"received",receivedAt:serverTimestamp(),receivedByUid:auth.currentUser.uid,receivedItems:counted,receiptDiscrepancy:discrepancy});
  });toast("Recalled stock returned to warehouse.");
 }catch(e){alertDialog(e.message||"Could not receive recalled stock.");}
}
function bindEvents(){
 const panel=$("sn");if(!panel)return;
 panel.querySelectorAll("[data-recall]").forEach(b=>b.onclick=()=>createRecall(b.dataset.recall,b.dataset.product,false));
 panel.querySelectorAll("[data-recall-all]").forEach(b=>b.onclick=()=>createRecall(b.dataset.recall,"",true));
 panel.querySelectorAll("[data-recall-dispatch]").forEach(b=>b.onclick=()=>dispatchRecall(b.dataset.recallDispatch));
 panel.querySelectorAll("[data-recall-receive]").forEach(b=>b.onclick=()=>receiveRecall(b.dataset.recallReceive));
}
onAuthStateChanged(auth,user=>{if(!user)stopAll();});
export function initStockNetwork(){
 if(started)return;started=true;
 stops.push(onSnapshot(query(collection(db,"products"),orderBy("name")),s=>{products=s.docs.map(d=>({id:d.id,...d.data()}));render();}));
 stops.push(onSnapshot(collection(db,"inventory"),s=>{warehouse=new Map(s.docs.map(d=>[d.id,d.data()]));render();}));
 stops.push(onSnapshot(query(collection(db,"orders"),orderBy("createdAt","desc")),s=>{orders=s.docs.map(d=>({id:d.id,...d.data()}));render();}));
 stops.push(onSnapshot(collection(db,"staff"),s=>{staff=s.docs.map(d=>({id:d.id,...d.data()}));ensureStaffLocations(staff.filter(x=>x.role==="salesman"&&x.status==="approved")).catch(e=>console.error(e));render();}));
 stops.push(onSnapshot(collection(db,"stockLocations"),s=>{locations=new Map(s.docs.map(d=>[d.id,d.data()]));render();}));
 stops.push(onSnapshot(collection(db,"locationInventory"),s=>{balances=new Map(s.docs.map(d=>[d.id,d.data()]));render();}));
 stops.push(onSnapshot(query(collection(db,"inventoryMovements"),orderBy("createdAt","desc")),s=>{movements=s.docs.map(d=>({id:d.id,...d.data()}));render();}));
 stops.push(onSnapshot(query(collection(db,"stockTransfers"),orderBy("requestedAt","desc")),s=>{transfers=s.docs.map(d=>({id:d.id,...d.data()}));render();}));
 stops.push(onSnapshot(collection(db,"stockReceipts"),s=>{receipts=s.docs.map(d=>({id:d.id,...d.data()}));render();}));
}
