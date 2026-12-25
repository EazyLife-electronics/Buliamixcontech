import { formDialog, alertDialog } from "./ui.js?v=20261221a";
import { auth, db } from "./auth.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, doc, getDoc, getDocs, onSnapshot, query, orderBy,
  runTransaction, serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = id => document.getElementById(id);
const money = n => "₦" + Number(n || 0).toLocaleString("en-NG");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let products = [], inventory = new Map(), movements = [], stopProducts = null, stopInventory = null, stopMovements = null;
let started = false;

function number(v) { const n = Number(v); return Number.isFinite(n) && n >= 0 ? n : 0; }
function render() {
  const panel = $("iv");
  if (!panel) return;
  const rows = products.map(p => {
    const v = inventory.get(p.id) || {};
    return { id:p.id, name:p.name || "Unnamed product", unit:p.unit || "unit", qty:number(v.quantityOnHand), reorder:number(v.reorderLevel), cost:number(v.costPrice), exists:inventory.has(p.id) };
  });
  const low = rows.filter(x => x.qty > 0 && x.qty <= x.reorder).length;
  const zero = rows.filter(x => x.qty <= 0).length;
  const value = rows.reduce((s,x) => s + x.qty*x.cost, 0);
  const total = rows.reduce((s,x) => s+x.qty,0);
  panel.innerHTML =
    '<div class="two" style="margin-top:14px">' +
      '<div class="card"><div class="mut">Warehouse units on hand</div><h2 style="margin:4px 0">' + total.toLocaleString() + '</h2></div>' +
      '<div class="card"><div class="mut">Warehouse stock value at cost</div><h2 style="margin:4px 0">' + money(value) + '</h2></div>' +
      '<div class="card"><div class="mut">Low stock</div><h2 style="margin:4px 0">' + low + '</h2></div>' +
      '<div class="card"><div class="mut">Zero stock</div><h2 style="margin:4px 0">' + zero + '</h2></div>' +
    '</div>' +
    '<div class="card"><h2 style="margin-top:0">Main warehouse inventory</h2><p class="mut">This view is the main warehouse only. Salesperson and van holdings are managed separately in Stock network. Private admin records. Quantities are counted in each product’s existing unit. Public availability remains a separate manual switch.</p>' +
    '<label for="ivSearch">Find a product</label><input id="ivSearch" type="search" placeholder="Search products…"><div id="ivRows"></div></div>' +
    '<div class="card"><h2 style="margin-top:0">Recent stock movements</h2><div id="ivMoves" class="mut">Loading…</div></div>';
  const draw = () => {
    const q = ($("ivSearch")?.value || "").trim().toLowerCase();
    const filtered = rows.filter(x => (x.name+" "+x.unit).toLowerCase().includes(q));
    $("ivRows").innerHTML = filtered.map(x =>
      '<div class="card" style="margin:10px 0;padding:10px"><div class="item"><strong>'+esc(x.name)+'</strong><span class="bdg '+(x.qty<=0?'bad':x.qty<=x.reorder?'warn':'ok')+'">'+(x.qty<=0?'ZERO':x.qty<=x.reorder?'LOW':'OK')+'</span></div>' +
      '<div class="mut">On hand: <strong>'+x.qty+' '+esc(x.unit)+'</strong></div>' +
      '<div class="two"><div><label>Reorder level</label><input data-reorder type="number" min="0" step="1" value="'+x.reorder+'"></div><div><label>Cost price per '+esc(x.unit)+' (₦)</label><input data-cost type="number" min="0" step="0.01" value="'+(x.cost||'')+'"></div></div>' +
      '<div class="acts"><button type="button" data-save="'+esc(x.id)+'" class="sec">Save settings</button><button type="button" data-in="'+esc(x.id)+'">Stock in +</button><button type="button" data-out="'+esc(x.id)+'" class="del">Stock out −</button></div></div>'
    ).join("") || '<p class="mut">No matching products.</p>';
    $("ivRows").querySelectorAll("[data-save]").forEach(b => b.onclick = async () => {
      const row=b.closest(".card"), id=b.dataset.save;
      try { await saveSettings(id,row.querySelector("[data-reorder]").value,row.querySelector("[data-cost]").value); toast("Inventory settings saved"); }
      catch(e) { alertDialog(e.message); }
    });
    $("ivRows").querySelectorAll("[data-in]").forEach(b => b.onclick = () => adjust(b.dataset.in,1));
    $("ivRows").querySelectorAll("[data-out]").forEach(b => b.onclick = () => adjust(b.dataset.out,-1));
  };
  $("ivSearch").addEventListener("input",draw); draw();
  $("ivMoves").innerHTML = movements.slice(0,30).map(m =>
    '<div class="mq"><strong>'+(Number(m.quantity)>0?'+':'')+Number(m.quantity)+'</strong><span>'+esc(m.productName||"Product")+'</span><span class="mut">'+esc(m.reason||m.type||"Adjustment")+' · '+esc(m.reference||m.orderId||"")+'</span><span class="mut">'+Number(m.newQty||0)+' now</span></div>'
  ).join("") || '<p class="mut">No stock movements recorded yet.</p>';
}
function toast(message) {
  const el=$("toast"); if(!el)return; el.textContent=message; el.hidden=false;
  clearTimeout(toast.timer); toast.timer=setTimeout(()=>el.hidden=true,2600);
}
async function saveSettings(id,reorder,cost) {
  const p=products.find(x=>x.id===id); if(!p)throw new Error("Product no longer exists.");
  const ref=doc(db,"inventory",id);
  await runTransaction(db,async tx=>{
    const snap=await tx.get(ref), old=snap.exists()?snap.data():{};
    tx.set(ref,{productId:id,productName:p.name||"",unit:p.unit||"unit",quantityOnHand:number(old.quantityOnHand),reorderLevel:number(reorder),costPrice:number(cost),updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid},{merge:true});
  });
}
async function adjust(id,direction) {
  const p=products.find(x=>x.id===id); if(!p)return;
  const label=direction>0?"Stock received":"Stock removed";
  const r=await formDialog({title:label+" — "+p.name,fields:[{name:"qty",label:"Quantity in "+(p.unit||"unit"),type:"number",min:1,step:1,inputmode:"numeric",required:true},{name:"reason",label:"Reason",placeholder:"purchase, damaged goods, correction…"},{name:"reference",label:"Supplier invoice / reference (optional)"}],ok:"Save"});
  if(!r)return;
  const qty=Number(r.qty); if(!Number.isInteger(qty)||qty<=0){alertDialog("Enter a positive whole number.");return;}
  const reason=r.reason||"Manual adjustment", reference=r.reference||"";
  const invRef=doc(db,"inventory",id), moveRef=doc(collection(db,"inventoryMovements")), financeRef=doc(collection(db,"financeTransactions"));
  try {
    await runTransaction(db,async tx=>{
      const [snap,openingSnap]=await Promise.all([tx.get(invRef),tx.get(doc(db,"financeSettings","openingBalances"))]), old=snap.exists()?snap.data():{};
      const before=number(old.quantityOnHand), delta=direction*qty, after=before+delta;
      if(after<0)throw new Error("Insufficient stock. Current quantity is "+before+".");
      tx.set(invRef,{productId:id,productName:p.name||"",unit:p.unit||"unit",quantityOnHand:after,reorderLevel:old.reorderLevel==null?2:number(old.reorderLevel),costPrice:number(old.costPrice),updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid},{merge:true});
      const adjustmentCost=qty*number(old.costPrice);
      tx.set(moveRef,{productId:id,productName:p.name||"",unit:p.unit||"unit",type:direction>0?"stock_in":"stock_out",quantity:delta,previousQty:before,newQty:after,unitCost:number(old.costPrice),totalCost:adjustmentCost,reason,reference,createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});
      if(openingSnap.exists()&&adjustmentCost>0){const lines=direction>0?[{account:"inventory_asset",debit:adjustmentCost,credit:0},{account:"inventory_adjustment_equity",debit:0,credit:adjustmentCost}]:[{account:"expense_stock_adjustment",debit:adjustmentCost,credit:0},{account:"inventory_asset",debit:0,credit:adjustmentCost}];tx.set(financeRef,{type:"inventory_adjustment",description:reason,reference,productId:id,productName:p.name||"",effectiveDate:new Date().toISOString().slice(0,10),amount:adjustmentCost,lines,createdAt:serverTimestamp(),createdByUid:auth.currentUser.uid});}
    });
    toast("Stock updated"); 
  } catch(e) { alertDialog(e.message||"Could not update stock."); }
}
export async function updateOrderStatusWithInventory(orderId,newStatus) {
  const orderRef=doc(db,"orders",orderId), trackingRef=doc(db,"orderTracking",orderId), financeRef=doc(collection(db,"financeTransactions"));
  await runTransaction(db,async tx=>{
    const orderSnap=await tx.get(orderRef);
    if(!orderSnap.exists())throw new Error("Order no longer exists.");
    const openingSnap=await tx.get(doc(db,"financeSettings","openingBalances"));
    const financeEnabled=openingSnap.exists();
    const order=orderSnap.data(), oldStatus=String(order.status||"").toLowerCase(), next=String(newStatus||"").toLowerCase();
    if(!["new","confirmed","dispatched","delivered","returned","cancelled"].includes(next))throw new Error("Invalid order status.");
    if(oldStatus===next)return;
    const allowed={new:["confirmed","dispatched","cancelled"],confirmed:["dispatched","delivered","cancelled"],dispatched:["delivered","cancelled"],delivered:["returned"],cancelled:[],returned:[]};
    if(!(allowed[oldStatus]||[]).includes(next))throw new Error("This order cannot move from "+oldStatus+" to "+next+". Follow the available status options.");
    const trackingSnap=await tx.get(trackingRef);
    if(!trackingSnap.exists())throw new Error("Order tracking record is missing; status was not changed.");
    const items=Array.isArray(order.items)?order.items:[];
    const grouped=new Map();
    for(const item of items){
      const id=String(item.id||"");
      const qty=Number(item.qty);
      if(!id || !Number.isInteger(qty) || qty<=0)throw new Error("Order item is missing a valid product ID or quantity. Stock was not changed.");
      grouped.set(id,(grouped.get(id)||0)+qty);
    }
    const deduct=["confirmed","dispatched","delivered"].includes(next) && !["confirmed","dispatched","delivered"].includes(oldStatus) && order.inventoryApplied!==true;
    const restore=["cancelled","returned"].includes(next) && order.inventoryApplied===true && order.inventoryReturned!==true;
    const stockOwnerUid=String(order.salesmanId||""),sourceIsSalesman=!!stockOwnerUid;
    const changes=[];
    if(deduct||restore){
      for(const [id,qty] of grouped){
        const locationId=sourceIsSalesman?stockOwnerUid:"warehouse",ref=doc(db,sourceIsSalesman?"locationInventory":"inventory",sourceIsSalesman?stockOwnerUid+"_"+id:id), snap=await tx.get(ref), data=snap.exists()?snap.data():{};
        const before=number(data.quantityOnHand), delta=deduct?-qty:qty, after=before+delta;
        if(after<0)throw new Error("Insufficient stock for "+(items.find(i=>i.id===id)?.name||id)+". Available: "+before+", required: "+qty+". No stock or order status was changed.");
        const currentUnitCost=number(data.costPrice),snapshotCost=restore&&Array.isArray(order.inventoryCostSnapshot)?order.inventoryCostSnapshot.find(x=>String(x.productId)===id):null,unitCost=snapshotCost?number(snapshotCost.unitCost):currentUnitCost,costTotal=qty*unitCost,newCostPrice=restore&&after>0?((before*currentUnitCost)+costTotal)/after:currentUnitCost;
        changes.push({id,ref,data,before,delta,after,qty,unitCost,costTotal,newCostPrice,locationId});
      }
    }
    for(const c of changes){
      const p=products.find(x=>x.id===c.id);
      tx.set(c.ref,{...(sourceIsSalesman?{locationId:c.locationId,ownerUid:stockOwnerUid}:{productId:c.id}),productId:c.id,productName:c.data.productName||p?.name||"",unit:c.data.unit||p?.unit||"unit",quantityOnHand:c.after,reorderLevel:c.data.reorderLevel==null?2:number(c.data.reorderLevel),costPrice:c.newCostPrice,updatedAt:serverTimestamp(),updatedBy:auth.currentUser.uid},{merge:true});
      const movement=doc(collection(db,"inventoryMovements"));
      tx.set(movement,{productId:c.id,productName:c.data.productName||p?.name||items.find(i=>i.id===c.id)?.name||"",unit:c.data.unit||p?.unit||"unit",type:deduct?"sale":"order_reversal",quantity:c.delta,previousQty:c.before,newQty:c.after,unitCost:c.unitCost,totalCost:c.costTotal,reason:deduct?"Order approved":(next==="returned"?"Returned order; stock restored":"Approved order cancelled; stock restored"),reference:order.trackingCode||orderId,orderId,locationId:c.locationId,salesmanId:sourceIsSalesman?stockOwnerUid:"",ownerUid:sourceIsSalesman?stockOwnerUid:"",createdAt:serverTimestamp(),createdBy:auth.currentUser.uid});
    }
    const saleRecognition=oldStatus==="new"&&["confirmed","dispatched","delivered"].includes(next);
    const saleCost=deduct?changes.reduce((sum,c)=>sum+c.costTotal,0):number(order.inventoryCostTotal);
    const depositTotal=saleRecognition?Math.min(number(order.total),number(order.customerDepositTotal??order.paymentTotal)):0;
    if(financeEnabled&&saleRecognition){const revenue=number(order.total),receivable=Math.max(0,revenue-depositTotal);const lines=[];if(depositTotal>0)lines.push({account:"customer_deposits",debit:depositTotal,credit:0});if(receivable>0)lines.push({account:"accounts_receivable",debit:receivable,credit:0});if(revenue>0)lines.push({account:"sales_revenue",debit:0,credit:revenue});if(saleCost>0){lines.push({account:"expense_cogs",debit:saleCost,credit:0},{account:"inventory_asset",debit:0,credit:saleCost});}tx.set(financeRef,{type:"order_sale",description:"Approved sale · "+(order.trackingCode||orderId),orderId,effectiveDate:new Date().toISOString().slice(0,10),amount:revenue,costOfGoods:saleCost,lines,createdAt:serverTimestamp(),createdByUid:auth.currentUser.uid});}
    if(financeEnabled&&restore&&order.accountingSalePosted===true){const revenue=number(order.total),paid=Math.min(revenue,number(order.paymentTotal)),receivable=Math.max(0,revenue-paid),returnCost=number(order.inventoryCostTotal)||changes.reduce((sum,c)=>sum+c.costTotal,0);const lines=[];if(revenue>0)lines.push({account:"sales_returns",debit:revenue,credit:0});if(receivable>0)lines.push({account:"accounts_receivable",debit:0,credit:receivable});if(paid>0)lines.push({account:"customer_refund_payable",debit:0,credit:paid});if(returnCost>0)lines.push({account:"inventory_asset",debit:returnCost,credit:0},{account:"expense_cogs",debit:0,credit:returnCost});tx.set(financeRef,{type:"order_reversal",description:"Sales return / cancellation · "+(order.trackingCode||orderId),orderId,effectiveDate:new Date().toISOString().slice(0,10),amount:revenue,costOfGoods:returnCost,lines,createdAt:serverTimestamp(),createdByUid:auth.currentUser.uid});}
    if(financeEnabled&&restore&&order.accountingSalePosted!==true){const revenue=number(order.total),paid=Math.min(revenue,number(order.paymentTotal)),receivable=Math.max(0,revenue-paid),returnCost=number(order.inventoryCostTotal)||changes.reduce((sum,c)=>sum+c.costTotal,0),priorProfit=revenue-returnCost,lines=[];if(returnCost>0)lines.push({account:"inventory_asset",debit:returnCost,credit:0});if(priorProfit>0)lines.push({account:"opening_retained_earnings",debit:priorProfit,credit:0});else if(priorProfit<0)lines.push({account:"opening_retained_earnings",debit:0,credit:-priorProfit});if(receivable>0)lines.push({account:"accounts_receivable",debit:0,credit:receivable});if(paid>0)lines.push({account:"customer_refund_payable",debit:0,credit:paid});tx.set(financeRef,{type:"legacy_order_reversal",description:"Legacy order return / cancellation · "+(order.trackingCode||orderId),orderId,effectiveDate:new Date().toISOString().slice(0,10),amount:revenue,costOfGoods:returnCost,lines,createdAt:serverTimestamp(),createdByUid:auth.currentUser.uid});}
    tx.update(orderRef,{status:next,...(deduct?{inventoryApplied:true,inventoryReturned:false,inventoryAppliedAt:serverTimestamp(),inventoryCostTotal:saleCost,inventoryCostSnapshot:changes.map(c=>({productId:c.id,unitCost:c.unitCost,locationId:c.locationId,ownerUid:sourceIsSalesman?stockOwnerUid:""}))}:{}) ,...(financeEnabled&&saleRecognition?{accountingSalePosted:true,accountingSalePostedAt:serverTimestamp()}: {}) ,...(restore?{inventoryReturned:true,inventoryReturnedAt:serverTimestamp()}: {})});
    tx.update(trackingRef,{status:next});
  });
}
onAuthStateChanged(auth, user => {
  if (!user) {
    if (stopProducts) stopProducts();
    if (stopInventory) stopInventory();
    if (stopMovements) stopMovements();
    stopProducts = stopInventory = stopMovements = null;
    products = []; inventory = new Map(); movements = []; started = false;
    const panel = $("iv"); if (panel) panel.innerHTML = "";
  }
});
export function initInventory() {
  if(started)return;
  started=true;
  if(stopProducts)stopProducts(); if(stopInventory)stopInventory(); if(stopMovements)stopMovements();
  stopProducts=onSnapshot(query(collection(db,"products"),orderBy("name")),s=>{products=s.docs.map(d=>({id:d.id,...d.data()}));render();},e=>{const p=$("iv");if(p)p.innerHTML='<div class="card err">Could not load products: '+esc(e.message)+'</div>';});
  stopInventory=onSnapshot(collection(db,"inventory"),s=>{inventory=new Map(s.docs.map(d=>[d.id,d.data()]));render();},e=>{const p=$("iv");if(p)p.innerHTML='<div class="card err">Could not load private inventory: '+esc(e.message)+'</div>';});
  stopMovements=onSnapshot(query(collection(db,"inventoryMovements"),orderBy("createdAt","desc")),s=>{movements=s.docs.map(d=>d.data());render();},e=>{const el=$("ivMoves");if(el)el.textContent="Could not load movements: "+e.message;});
}
