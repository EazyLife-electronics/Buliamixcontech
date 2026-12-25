import { alertDialog, previewDialog } from "./ui.js?v=20261221a";
import { auth, db } from "./auth.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, onSnapshot, query, orderBy } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
const $=id=>document.getElementById(id), money=n=>"₦"+Number(n||0).toLocaleString("en-NG");
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let orders=[],inventory=new Map(),stops=[],started=false;
const approved=o=>["confirmed","dispatched","delivered"].includes(String(o.status||"").toLowerCase());
function asDate(v){if(!v)return null;const d=typeof v.toDate==="function"?v.toDate():new Date(v);return Number.isNaN(d.getTime())?null:d;}
function localDate(d){return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
function render(){
 const panel=$("rp");if(!panel)return;
 if(!panel.querySelector("#reportForm")){
  const now=new Date(),first=new Date(now.getFullYear(),now.getMonth(),1);
  panel.innerHTML='<div class="card"><h2 style="margin-top:0">Sales &amp; profit report</h2><p class="mut">Reports count confirmed, out-for-delivery and delivered orders only. Cost of goods uses the order’s recorded cost snapshot where available; older orders fall back to current recorded inventory cost.</p><form id="reportForm"><div class="two"><div><label>From</label><input id="reportFrom" type="date" value="'+localDate(first)+'" required></div><div><label>To</label><input id="reportTo" type="date" value="'+localDate(now)+'" required></div></div><div class="acts"><button type="submit">Generate report</button><button type="button" class="sec" id="reportCsv">Export CSV</button><button type="button" class="sec" id="reportPdf">Preview / save PDF</button></div></form></div><div id="reportOutput"></div>';
  $("reportForm").onsubmit=e=>{e.preventDefault();draw();};
  $("reportCsv").onclick=exportCsv;
   $("reportPdf").onclick=exportPdf;
 }
 draw();
}
function getRows(){
 const from=$("reportFrom")?.value,to=$("reportTo")?.value;
 if(!from||!to||from>to)return {error:"Choose a valid date range."};
 const start=new Date(from+"T00:00:00"),end=new Date(to+"T00:00:00");end.setDate(end.getDate()+1);
 const rows=orders.filter(o=>{if(!approved(o))return false;const d=asDate(o.createdAt);return d&&d>=start&&d<end;}).map(o=>{
  let cogs=0;const productCosts=[],snapshots=Array.isArray(o.inventoryCostSnapshot)?o.inventoryCostSnapshot:[];
  (o.items||[]).forEach(i=>{const id=String(i.id||""),qty=Number(i.qty)||0,snap=snapshots.find(x=>String(x.productId)===id),cost=snap?Number(snap.unitCost)||0:Number(inventory.get(id)?.costPrice)||0;cogs+=qty*cost;productCosts.push({id,name:i.name||"Product",qty,sales:Number(i.lineTotal)||qty*(Number(i.price)||0),cogs:qty*cost});});
  const revenue=Number(o.total)||0,balance=o.paymentBalance==null?Math.max(0,revenue-Math.max(0,Number(o.paymentTotal)||0)):Math.max(0,Number(o.paymentBalance)||0),paid=Math.max(0,revenue-balance);
  return {order:o,date:asDate(o.createdAt),revenue,paid,balance,cogs,profit:revenue-cogs,productCosts};
 });
 return {rows};
}
function draw(){
 const out=$("reportOutput");if(!out)return;
 const result=getRows();if(result.error){out.innerHTML='<div class="card err">'+esc(result.error)+'</div>';return;}
 const rows=result.rows,rev=rows.reduce((s,x)=>s+x.revenue,0),paid=rows.reduce((s,x)=>s+x.paid,0),balance=rows.reduce((s,x)=>s+x.balance,0),cogs=rows.reduce((s,x)=>s+x.cogs,0),profit=rev-cogs;
 const products=new Map(),staff=new Map();
 rows.forEach(x=>{
  x.productCosts.forEach(p=>{const r=products.get(p.id)||{name:p.name,qty:0,sales:0};r.qty+=p.qty;r.sales+=p.sales;products.set(p.id,r);});
  const key=x.order.salesmanId||"direct",name=x.order.salesmanName||(x.order.createdByUid?"Staff sale":"Online / direct"),r=staff.get(key)||{name,orders:0,sales:0,collected:0,credit:0};r.orders++;r.sales+=x.revenue;r.collected+=x.paid;r.credit+=x.balance;staff.set(key,r);
 });
 const top=[...products.values()].sort((a,b)=>b.sales-a.sales).slice(0,10),sellers=[...staff.values()].sort((a,b)=>b.sales-a.sales);
 out.innerHTML='<div class="two"><div class="card"><div class="mut">Sales</div><h2>'+money(rev)+'</h2></div><div class="card"><div class="mut">Collected</div><h2>'+money(paid)+'</h2></div><div class="card"><div class="mut">Receivables</div><h2>'+money(balance)+'</h2></div><div class="card"><div class="mut">Estimated cost of goods</div><h2>'+money(cogs)+'</h2></div><div class="card"><div class="mut">Estimated gross profit</div><h2>'+money(profit)+'</h2></div><div class="card"><div class="mut">Approved orders</div><h2>'+rows.length+'</h2></div></div>'+
 '<div class="card"><h2 style="margin-top:0">Best-selling products</h2>'+top.map((x,i)=>'<div class="mq"><strong>'+(i+1)+'. '+esc(x.name)+'</strong><span>'+x.qty+' units</span><span class="mut">'+money(x.sales)+'</span></div>').join("")+'</div>'+
 '<div class="card"><h2 style="margin-top:0">Sales performance</h2>'+sellers.map(x=>'<div class="mq"><strong>'+esc(x.name)+'</strong><span>'+x.orders+' orders</span><span>Sales '+money(x.sales)+'</span><span>Collected '+money(x.collected)+'</span><span class="mut">Customer credit '+money(x.credit)+'</span></div>').join("")+'</div>'+
 '<div class="card"><h2 style="margin-top:0">Order breakdown</h2>'+rows.map(x=>'<div class="mq"><strong>'+esc(x.order.trackingCode||x.order.id)+'</strong><span>'+esc(x.order.name||"Customer")+'</span><span>'+money(x.revenue)+'</span><span class="mut">COGS '+money(x.cogs)+' · Profit '+money(x.profit)+'</span></div>').join("")+'</div>';
}
function exportPdf(){
 const result=getRows();if(result.error){alertDialog(result.error);return;}
 const rows=result.rows,from=$("reportFrom").value,to=$("reportTo").value;
 const rev=rows.reduce((s,x)=>s+x.revenue,0),paid=rows.reduce((s,x)=>s+x.paid,0),balance=rows.reduce((s,x)=>s+x.balance,0),cogs=rows.reduce((s,x)=>s+x.cogs,0),profit=rev-cogs;
 const products=new Map(),staff=new Map();
 rows.forEach(x=>{
  x.productCosts.forEach(p=>{const r=products.get(p.id)||{name:p.name,qty:0,sales:0};r.qty+=p.qty;r.sales+=p.sales;products.set(p.id,r);});
  const key=x.order.salesmanId||"direct",name=x.order.salesmanName||(x.order.createdByUid?"Staff sale":"Online / direct"),r=staff.get(key)||{name,orders:0,sales:0,collected:0,credit:0};r.orders++;r.sales+=x.revenue;r.collected+=x.paid;r.credit+=x.balance;staff.set(key,r);
 });
 const top=[...products.values()].sort((a,b)=>b.sales-a.sales).slice(0,12),sellers=[...staff.values()].sort((a,b)=>b.sales-a.sales);
 const cash=n=>"NGN "+Number(n||0).toLocaleString("en-NG",{maximumFractionDigits:2});
 const cell=s=>esc(s==null?"":s);
 const productRows=top.map((x,i)=>`<tr><td>${i+1}</td><td>${cell(x.name)}</td><td class="r">${x.qty.toLocaleString("en-NG")}</td><td class="r">${cash(x.sales)}</td></tr>`).join("");
 const staffRows=sellers.map(x=>`<tr><td>${cell(x.name)}</td><td class="r">${x.orders}</td><td class="r">${cash(x.sales)}</td><td class="r">${cash(x.collected)}</td><td class="r">${cash(x.credit)}</td></tr>`).join("");
 const orderRows=rows.map(x=>`<tr><td>${cell(x.order.trackingCode||x.order.id)}</td><td>${x.date.toLocaleDateString("en-NG")}</td><td>${cell(x.order.name||"Customer")}</td><td>${cell(x.order.salesmanName||"Online / direct")}</td><td class="r">${cash(x.revenue)}</td><td class="r">${cash(x.paid)}</td><td class="r">${cash(x.balance)}</td><td class="r">${cash(x.cogs)}</td><td class="r">${cash(x.profit)}</td></tr>`).join("");
 const html=`<!doctype html><html><head><meta charset="utf-8"><title>Buliamix Contech sales report</title><style>
 *{box-sizing:border-box}body{font:11px/1.4 Arial,sans-serif;color:#1d2b21;margin:0}.page{padding:22px 26px;max-width:1200px;margin:auto}
 header{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #087E76;padding-bottom:12px}h1{margin:0;color:#03241F;font-size:25px}h2{color:#03241F;font-size:14px;margin:20px 0 8px}.sub{color:#667469;margin-top:4px}.meta{text-align:right;color:#526257}
 .kpis{display:grid;grid-template-columns:repeat(6,1fr);gap:8px;margin:16px 0}.kpi{border:1px solid #D9EAE5;border-radius:7px;padding:10px}.kpi span{display:block;color:#647268;font-size:9px;text-transform:uppercase}.kpi strong{display:block;color:#03241F;font-size:14px;margin-top:5px}
 .cols{display:grid;grid-template-columns:1fr 1fr;gap:16px}table{width:100%;border-collapse:collapse;margin:6px 0 14px}th{background:#03241F;color:white;text-align:left;font-size:9px;text-transform:uppercase;padding:7px 6px}td{padding:6px;border-bottom:1px solid #e1e8e0;vertical-align:top}tbody tr:nth-child(even){background:#f6f9f5}.r{text-align:right;white-space:nowrap}
 .note{font-size:9px;color:#68766b;margin-top:8px}.foot{border-top:1px solid #D9EAE5;padding-top:8px;margin-top:18px;color:#778279;font-size:9px;display:flex;justify-content:space-between}
 @page{size:A4 landscape;margin:10mm}@media print{.page{max-width:none;padding:0;print-color-adjust:exact;-webkit-print-color-adjust:exact}thead{display:table-header-group}tr{break-inside:avoid}}
 </style></head><body><main class="page"><header><div><h1>Buliamix Contech</h1><div class="sub">SALES &amp; PROFIT PERFORMANCE REPORT</div></div><div class="meta"><b>Reporting period</b><br>${from} to ${to}<br>Generated ${new Date().toLocaleString("en-NG")}</div></header>
 <section class="kpis"><div class="kpi"><span>Sales</span><strong>${cash(rev)}</strong></div><div class="kpi"><span>Collected</span><strong>${cash(paid)}</strong></div><div class="kpi"><span>Receivables</span><strong>${cash(balance)}</strong></div><div class="kpi"><span>Estimated COGS</span><strong>${cash(cogs)}</strong></div><div class="kpi"><span>Estimated gross profit</span><strong>${cash(profit)}</strong></div><div class="kpi"><span>Approved orders</span><strong>${rows.length}</strong></div></section>
 <div class="cols"><section><h2>Best-selling products</h2><table><thead><tr><th>#</th><th>Product</th><th class="r">Qty</th><th class="r">Sales</th></tr></thead><tbody>${productRows||'<tr><td colspan="4">No sales in this period.</td></tr>'}</tbody></table></section>
 <section><h2>Sales performance by staff / channel</h2><table><thead><tr><th>Salesperson / channel</th><th class="r">Orders</th><th class="r">Sales</th><th class="r">Collected</th><th class="r">Customer credit</th></tr></thead><tbody>${staffRows||'<tr><td colspan="5">No sales in this period.</td></tr>'}</tbody></table></section></div>
 <h2>Order-level breakdown</h2><table><thead><tr><th>Order ref</th><th>Date</th><th>Customer</th><th>Salesperson / channel</th><th class="r">Sales</th><th class="r">Collected</th><th class="r">Balance</th><th class="r">Est. COGS</th><th class="r">Est. profit</th></tr></thead><tbody>${orderRows||'<tr><td colspan="9">No approved orders in this period.</td></tr>'}</tbody></table>
 <p class="note">Only confirmed, dispatched and delivered orders are included. Cost of goods uses the inventory cost captured when the order was approved where available. Older orders without a cost snapshot use the latest recorded inventory cost and are estimates. Returned and cancelled orders are excluded.</p>
 <footer class="foot"><span>Buliamix Contech · We Sell. We Repair. We Swap.</span><span>Confidential business report · ${from} to ${to}</span></footer></main></body></html>`;
 previewDialog({title:"Sales report · "+from+" to "+to,html,printLabel:"Print / Save PDF"});
}
function csvCell(v){return '"'+String(v??"").replace(/"/g,'""')+'"';}
function exportCsv(){
 const result=getRows();if(result.error){alertDialog(result.error);return;}
 const data=[["Date","Order","Customer","Phone","Status","Salesperson","Sales","Collected","Balance","Estimated COGS","Estimated Gross Profit"]];
 result.rows.forEach(x=>data.push([x.date.toLocaleString("en-NG"),x.order.trackingCode||x.order.id,x.order.name,x.order.phone,x.order.status,x.order.salesmanName||"Online / direct",x.revenue,x.paid,x.balance,x.cogs,x.profit]));
 const csv=data.map(row=>row.map(csvCell).join(",")).join("\r\n");
 const blob=new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a");
 a.href=url;a.download="buliamix-sales-report-"+$("reportFrom").value+"-to-"+$("reportTo").value+".csv";a.click();URL.revokeObjectURL(url);
}
onAuthStateChanged(auth,user=>{if(!user)stopReports();});
export function initReports(){
 if(started)return;started=true;
 stops.push(onSnapshot(query(collection(db,"orders"),orderBy("createdAt","desc")),s=>{orders=s.docs.map(d=>({id:d.id,...d.data()}));render();},e=>{const p=$("rp");if(p)p.innerHTML='<div class="card err">Could not load orders: '+esc(e.message)+'</div>';}));
 stops.push(onSnapshot(collection(db,"inventory"),s=>{inventory=new Map(s.docs.map(d=>[d.id,d.data()]));render();},e=>{const p=$("rp");if(p)p.innerHTML='<div class="card err">Could not load costs: '+esc(e.message)+'</div>';}));
}
export function stopReports(){stops.forEach(fn=>fn());stops=[];started=false;orders=[];inventory=new Map();}
