import { alertDialog, confirmDialog, formDialog } from "./ui.js?v=20261221a";
import { auth, db } from "./auth.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, doc, onSnapshot, query, orderBy, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
const $=id=>document.getElementById(id),money=n=>"₦"+Number(n||0).toLocaleString("en-NG",{maximumFractionDigits:2}),num=v=>Math.max(0,Number(v)||0),esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let products=[],suppliers=[],purchases=[],stops=[],started=false;
function stop(){stops.forEach(f=>f());stops=[];started=false;products=[];suppliers=[];purchases=[];}
function render(){
 const panel=$("supTransit");if(!panel)return;
 const open=purchases.filter(p=>p.purchaseType==="supplier_order"&&["ordered","in_transit","part_received"].includes(p.status));
 const transit=open.filter(p=>["in_transit","part_received"].includes(p.status));
 const transitValue=transit.filter(p=>p.ownershipStatus==="on_dispatch").reduce((s,p)=>s+Math.max(0,num(p.quantity)-num(p.quantityReceived))*num(p.unitCost),0);
 const advances=open.reduce((s,p)=>s+Math.max(0,num(p.paidAmount)-num(p.advanceApplied)),0);
 const commitments=open.reduce((s,p)=>s+Math.max(0,num(p.quantity)-num(p.quantityReceived))*num(p.unitCost),0);
 const recognisedPayable=purchases.filter(p=>p.purchaseType==="supplier_order").reduce((s,p)=>s+num(p.balance),0);
 panel.innerHTML=
 '<div class="two"><div class="card"><div class="mut">Buliamix Contech-owned goods in supplier transit</div><h2>'+money(transitValue)+'</h2></div><div class="card"><div class="mut">Supplier advances not yet applied</div><h2>'+money(advances)+'</h2></div><div class="card"><div class="mut">Open supplier commitments (remaining goods)</div><h2>'+money(commitments)+'</h2></div><div class="card"><div class="mut">Recognised supplier credit outstanding</div><h2>'+money(recognisedPayable)+'</h2></div></div>'+
 '<div class="card"><h2 style="margin-top:0">Create supplier order</h2><p class="mut">Record the supplier commitment before goods arrive. Ownership terms determine when the goods become Buliamix Contech inventory and when unpaid credit is recognised as a payable.</p><form id="stOrder"><label>Supplier</label><select id="stSupplier" required><option value="">Choose supplier</option>'+suppliers.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join("")+'</select><label>Product</label><select id="stProduct" required><option value="">Choose product</option>'+products.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+' ('+esc(x.unit||"unit")+')</option>').join("")+'</select><div class="two"><div><label>Quantity ordered</label><input id="stQty" type="number" min="1" step="1" required></div><div><label>Cost per unit (₦)</label><input id="stCost" type="number" min="0" step=".01" required></div></div><div class="two"><div><label>Paid now (₦)</label><input id="stPaid" type="number" min="0" step=".01" value="0" required></div><div><label>Payment method</label><select id="stMethod"><option value="cash">Cash</option><option value="bank_transfer">Bank transfer</option><option value="pos">POS / card</option><option value="other">Other</option></select></div></div><label>When does ownership pass to Buliamix Contech?</label><select id="stOwnership"><option value="on_dispatch">At supplier dispatch (goods count as our stock in transit)</option><option value="on_receipt">At physical receipt (prepayments remain supplier advances until received)</option></select><label>Invoice / order reference</label><input id="stRef" maxlength="100"><label>Supplier due date (if credit applies)</label><input id="stDue" type="date"><label>Notes / credit terms</label><input id="stNotes" maxlength="300" placeholder="e.g. 14 days credit, expected delivery…"><button type="submit">Save supplier order</button></form></div>'+
 '<div class="card"><h2 style="margin-top:0">Supplier orders and goods in transit</h2>'+open.map(p=>'<div class="card"><div class="item"><strong>'+esc(p.productName||"Product")+' · '+esc(p.supplierName||"Supplier")+'</strong><span class="bdg '+(p.status==="ordered"?"warn":"ok")+'">'+esc(p.status.replace("_"," "))+'</span></div><div class="mut">'+num(p.quantityReceived)+' / '+num(p.quantity)+' '+esc(p.unit||"unit")+' received · '+money(p.totalCost)+' total</div><div class="mut">Paid '+money(p.paidAmount)+' · supplier payable '+money(p.balance)+' · ownership '+(p.ownershipStatus==="on_dispatch"?"on dispatch":"on receipt")+'</div><div class="mut">Ref: '+esc(p.reference||"—")+' · '+esc(p.notes||"")+'</div><div class="acts">'+(p.status==="ordered"?'<button data-st-dispatch="'+esc(p.id)+'">Mark supplier dispatched</button>':"")+(["in_transit","part_received"].includes(p.status)?'<button class="sec" data-st-receive="'+esc(p.id)+'">Record goods received</button>':"")+'</div></div>').join("")||'<p class="mut">No open supplier orders. Fully received purchases remain in the Purchases history.</p>'+'</div>';
 const supplierOrderForm=$("stOrder");
 if(supplierOrderForm)supplierOrderForm.onsubmit=createOrder;else console.error("Buliamix Contech supplier order form is missing after panel render.");
 panel.querySelectorAll("[data-st-dispatch]").forEach(b=>b.onclick=()=>markDispatched(b.dataset.stDispatch));
 panel.querySelectorAll("[data-st-receive]").forEach(b=>b.onclick=()=>receiveGoods(b.dataset.stReceive));
}
async function createOrder(e){
 e.preventDefault();
 const supplier=suppliers.find(x=>x.id===$("stSupplier").value),product=products.find(x=>x.id===$("stProduct").value),qty=Number($("stQty").value),unitCost=Number($("stCost").value),paid=Number($("stPaid").value),total=qty*unitCost;
 if(!supplier||!product||!Number.isInteger(qty)||qty<=0||!Number.isFinite(unitCost)||unitCost<0||!Number.isFinite(paid)||paid<0||paid>total){alertDialog("Choose a supplier and product, enter valid quantities and cost, and ensure payment does not exceed the order total.");return;}
 const purchaseRef=doc(collection(db,"purchases")),financeRef=doc(collection(db,"financeTransactions"));
 const method=$("stMethod").value,cash=method==="bank_transfer"?"bank":method==="pos"?"pos_clearing":method==="cash"?"cash_on_hand":"other_cash";
 try{
  await runTransaction(db,async tx=>{
   const [ss,ps,opening]=await Promise.all([tx.get(doc(db,"suppliers",supplier.id)),tx.get(doc(db,"products",product.id)),tx.get(doc(db,"financeSettings","openingBalances"))]);
   if(!ss.exists()||ss.data().active===false)throw new Error("Supplier is no longer active.");
   if(!ps.exists())throw new Error("Product no longer exists.");
   const p=ps.data();
   tx.set(purchaseRef,{purchaseType:"supplier_order",supplierId:supplier.id,supplierName:supplier.name,productId:product.id,productName:p.name||product.name,unit:p.unit||product.unit||"unit",quantity:qty,quantityReceived:0,unitCost,totalCost:total,paidAmount:paid,advanceApplied:0,payableAmount:0,payablePaidAmount:0,balance:0,paymentStatus:paid>0?"advance":"unpaid",paymentMethod:method,ownershipStatus:$("stOwnership").value,reference:$("stRef").value.trim(),dueDate:$("stDue").value||"",notes:$("stNotes").value.trim(),status:"ordered",createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});
   if(opening.exists()&&paid>0)tx.set(financeRef,{type:"supplier_advance",description:"Supplier advance · "+(p.name||product.name),reference:$("stRef").value.trim(),supplierId:supplier.id,supplierName:supplier.name,purchaseId:purchaseRef.id,effectiveDate:new Date().toISOString().slice(0,10),amount:paid,lines:[{account:"supplier_advances",debit:paid,credit:0},{account:cash, debit:0,credit:paid}],createdAt:serverTimestamp(),createdByUid:auth.currentUser.uid});
  });
  e.target.reset();alertDialog("Supplier order saved. It is recorded as a commitment; mark it dispatched when the supplier sends the goods.");
 }catch(err){alertDialog("Could not save supplier order: "+err.message);}
}
async function markDispatched(id){
 if(!await confirmDialog({title:"Record supplier dispatch?",text:"If ownership transfers on dispatch, the full goods value and any unpaid supplier credit will enter the balance sheet now, even before warehouse receipt.",ok:"Mark dispatched"}))return;
 const financeRef=doc(collection(db,"financeTransactions")),movementRef=doc(collection(db,"inventoryMovements"));
 try{
  await runTransaction(db,async tx=>{
   const ref=doc(db,"purchases",id),[snap,opening]=await Promise.all([tx.get(ref),tx.get(doc(db,"financeSettings","openingBalances"))]);if(!snap.exists())throw new Error("Supplier order no longer exists.");
   const p=snap.data();if(p.purchaseType!=="supplier_order"||p.status!=="ordered")throw new Error("This order is not awaiting dispatch.");
   const total=num(p.totalCost),paid=num(p.paidAmount),lines=[];
   if(p.ownershipStatus==="on_dispatch"){lines.push({account:"inventory_asset",debit:total,credit:0});if(paid>0)lines.push({account:"supplier_advances",debit:0,credit:paid});if(total>paid)lines.push({account:"supplier_payable",debit:0,credit:total-paid});}
   tx.set(movementRef,{productId:p.productId,productName:p.productName,unit:p.unit,type:"supplier_dispatch_in_transit",quantity:num(p.quantity)-num(p.quantityReceived),previousQty:0,newQty:num(p.quantity)-num(p.quantityReceived),unitCost:num(p.unitCost),totalCost:(num(p.quantity)-num(p.quantityReceived))*num(p.unitCost),reason:"Supplier dispatched goods; awaiting warehouse receipt",reference:p.reference||p.supplierName,purchaseId:id,supplierId:p.supplierId,locationId:"supplier_transit",createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});
   tx.update(ref,{status:"in_transit",dispatchedAt:serverTimestamp(),dispatchedBy:auth.currentUser.uid,payableAmount:p.ownershipStatus==="on_dispatch"?total:0,payablePaidAmount:p.ownershipStatus==="on_dispatch"?paid:0,advanceApplied:p.ownershipStatus==="on_dispatch"?paid:0,balance:p.ownershipStatus==="on_dispatch"?Math.max(0,total-paid):0,paymentStatus:total<=paid?"paid":paid>0?"partial":"credit"});
   if(opening.exists()&&p.ownershipStatus==="on_dispatch"&&total>0)tx.set(financeRef,{type:"supplier_stock_in_transit",description:"Supplier goods dispatched · "+p.productName,reference:p.reference||"",supplierId:p.supplierId,supplierName:p.supplierName,purchaseId:id,effectiveDate:new Date().toISOString().slice(0,10),amount:total,paidAmount:paid,balance:Math.max(0,total-paid),lines,createdAt:serverTimestamp(),createdByUid:auth.currentUser.uid});
  });
  alertDialog("Supplier dispatch recorded. Ownership and supplier credit have been reflected according to the agreed terms.");
 }catch(err){alertDialog("Could not record dispatch: "+err.message);}
}
async function receiveGoods(id){
 const p=purchases.find(x=>x.id===id);if(!p)return;
 const remaining=Math.max(0,num(p.quantity)-num(p.quantityReceived));
 const result=await formDialog({title:"Receive supplier goods · "+p.productName,fields:[{name:"qty",label:"Quantity received now (remaining "+remaining+")",type:"number",min:1,max:remaining,step:1,required:true},{name:"note",label:"Delivery / condition note"}],ok:"Receive goods"});
 if(!result)return;const qty=Number(result.qty);
 if(!Number.isInteger(qty)||qty<=0||qty>remaining){alertDialog("Enter a valid whole-number quantity within the remaining order.");return;}
 const purchaseRef=doc(db,"purchases",id),inventoryRef=doc(db,"inventory",p.productId),movementRef=doc(collection(db,"inventoryMovements")),financeRef=doc(collection(db,"financeTransactions"));
 try{
  await runTransaction(db,async tx=>{
   const [ps,is,opening]=await Promise.all([tx.get(purchaseRef),tx.get(inventoryRef),tx.get(doc(db,"financeSettings","openingBalances"))]);
   if(!ps.exists())throw new Error("Supplier order no longer exists.");
   const current=ps.data();if(!["in_transit","part_received"].includes(current.status))throw new Error("This supplier order is not in transit.");
   const remain=Math.max(0,num(current.quantity)-num(current.quantityReceived));if(qty>remain)throw new Error("The remaining quantity changed. Refresh and try again.");
   const inv=is.exists()?is.data():{},before=num(inv.quantityOnHand),after=before+qty,oldCost=num(inv.costPrice),unitCost=num(current.unitCost),avg=after>0?((before*oldCost)+(qty*unitCost))/after:unitCost;
   const receivedTotal=num(current.quantityReceived)+qty,complete=receivedTotal>=num(current.quantity),value=qty*unitCost;
   tx.set(inventoryRef,{productId:current.productId,productName:current.productName,unit:current.unit,quantityOnHand:after,costPrice:avg,updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid},{merge:true});
   tx.set(movementRef,{productId:current.productId,productName:current.productName,unit:current.unit,type:"supplier_transit_received",quantity:qty,previousQty:before,newQty:after,unitCost,totalCost:value,reason:"Supplier goods received into warehouse",reference:current.reference||current.supplierName,purchaseId:id,supplierId:current.supplierId,createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});
   if(current.ownershipStatus==="on_receipt"){
    const advanceRemaining=Math.max(0,num(current.paidAmount)-num(current.advanceApplied)),advanceUse=Math.min(value,advanceRemaining),payableAdd=value-advanceUse,lines=[{account:"inventory_asset",debit:value,credit:0}];
    if(advanceUse>0)lines.push({account:"supplier_advances",debit:0,credit:advanceUse});
    if(payableAdd>0)lines.push({account:"supplier_payable",debit:0,credit:payableAdd});
    if(opening.exists())tx.set(financeRef,{type:"supplier_stock_received",description:"Supplier goods received · "+current.productName,reference:current.reference||"",supplierId:current.supplierId,supplierName:current.supplierName,purchaseId:id,effectiveDate:new Date().toISOString().slice(0,10),amount:value,lines,createdAt:serverTimestamp(),createdByUid:auth.currentUser.uid});
    const payableAmount=num(current.payableAmount)+payableAdd,advanceApplied=num(current.advanceApplied)+advanceUse,payableBalance=Math.max(0,payableAmount-num(current.payablePaidAmount));
    tx.update(purchaseRef,{quantityReceived:receivedTotal,advanceApplied,payableAmount,payablePaidAmount:num(current.payablePaidAmount),balance:payableBalance,paymentStatus:payableBalance<=0?"paid":"partial",status:complete?"received":"part_received",receivedAt:serverTimestamp(),lastReceiptNote:result.note||""});
   }else{
    tx.update(purchaseRef,{quantityReceived:receivedTotal,status:complete?"received":"part_received",receivedAt:serverTimestamp(),lastReceiptNote:result.note||""});
   }
  });
  alertDialog("Supplier receipt recorded. Warehouse stock and stock-in-transit values have been updated.");
 }catch(err){alertDialog("Could not receive supplier goods: "+err.message);}
}
onAuthStateChanged(auth,u=>{if(!u)stop();});
export function initSupplierTransit(){
 if(started)return;started=true;
 stops.push(onSnapshot(query(collection(db,"products"),orderBy("name")),s=>{products=s.docs.map(d=>({id:d.id,...d.data()}));render();},e=>{const p=$("st");if(p)p.textContent="Could not load products: "+e.message;}));
 stops.push(onSnapshot(query(collection(db,"suppliers"),orderBy("name")),s=>{suppliers=s.docs.map(d=>({id:d.id,...d.data()}));render();},e=>{const p=$("st");if(p)p.textContent="Could not load suppliers: "+e.message;}));
 stops.push(onSnapshot(query(collection(db,"purchases"),orderBy("createdAt","desc")),s=>{purchases=s.docs.map(d=>({id:d.id,...d.data()}));render();},e=>{const p=$("st");if(p)p.textContent="Could not load supplier orders: "+e.message;}));
}
export function stopSupplierTransit(){stop();}
