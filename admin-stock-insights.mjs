import { alertDialog } from "./ui.js?v=20261221a";
import { auth, db } from "./auth.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { collection, onSnapshot, query, orderBy } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $=id=>document.getElementById(id);
const money=n=>"₦"+Number(n||0).toLocaleString("en-NG");
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let orders=[],stock=[],stops=[],started=false,lastRows=[];
const approved=o=>["confirmed","dispatched","delivered"].includes(String(o.status||"").toLowerCase());
const dateOf=v=>{if(!v)return null;const d=typeof v.toDate==="function"?v.toDate():new Date(v);return Number.isNaN(d.getTime())?null:d;};
const dayStart=d=>new Date(d.getFullYear(),d.getMonth(),d.getDate());
function buildRows(){
 const today=dayStart(new Date()),sold=new Map();
 for(const o of orders){if(!approved(o))continue;const d=dateOf(o.createdAt);if(!d)continue;const age=Math.floor((today-dayStart(d))/86400000);if(age<0||age>=30)continue;
  for(const item of (Array.isArray(o.items)?o.items:[])){const id=String(item.id||"");if(!id)continue;const qty=Math.max(0,Number(item.qty)||0);if(!sold.has(id))sold.set(id,{7:0,14:0,30:0});const x=sold.get(id);x[30]+=qty;if(age<14)x[14]+=qty;if(age<7)x[7]+=qty;}
 }
 return stock.map(s=>{
  const q=sold.get(s.productId)||{7:0,14:0,30:0},onHand=Math.max(0,Number(s.quantityOnHand)||0),reorder=Math.max(0,Number(s.reorderLevel)||0);
  const avg7=q[7]/7,avg14=q[14]/14,avg30=q[30]/30;
  // Use the stronger recent pace when demand is accelerating; otherwise retain the steadier 30-day baseline.
  const daily=Math.max(avg30,avg14,avg7),cover=daily>0?onHand/daily:null;
  const target=Math.max(reorder,Math.ceil(daily*14)),suggest=Math.max(0,target-onHand);
  const prior7=Math.max(0,q[14]-q[7]),trend=prior7>0?((q[7]-prior7)/prior7)*100:q[7]>0?100:null;
  const urgency=onHand<=0||cover!==null&&cover<=3?"URGENT":onHand<=reorder||cover!==null&&cover<=7?"SOON":suggest>0?"PLAN":"OK";
  return {id:s.productId,name:s.productName||s.productId,unit:s.unit||"unit",onHand,reorder,sold7:q[7],sold14:q[14],sold30:q[30],avg7,avg14,avg30,daily,cover,target,suggest,trend,urgency,cost:Math.max(0,Number(s.costPrice)||0)};
 }).sort((a,b)=>({URGENT:0,SOON:1,PLAN:2,OK:3}[a.urgency]-({URGENT:0,SOON:1,PLAN:2,OK:3}[b.urgency]))||((a.cover??999999)-(b.cover??999999)));
}
function csvCell(v){return '"'+String(v??"").replace(/"/g,'""')+'"';}
function exportCsv(){
 const rows=lastRows;if(!rows.length){alertDialog("There are no inventory records to export yet.");return;}
 const data=[["Product","Unit","Stock on hand","Reorder level","Sold 7 days","Sold 14 days","Sold 30 days","Average daily demand","Estimated days cover","Suggested reorder quantity","Urgency","Estimated purchase cost"]];
 rows.forEach(x=>data.push([x.name,x.unit,x.onHand,x.reorder,x.sold7,x.sold14,x.sold30,x.daily.toFixed(2),x.cover===null?"":x.cover.toFixed(1),x.suggest,x.urgency,x.suggest*x.cost]));
 const blob=new Blob(["\uFEFF"+data.map(r=>r.map(csvCell).join(",")).join("\r\n")],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a");
 a.href=url;a.download="buliamix-stock-plan-"+new Date().toISOString().slice(0,10)+".csv";a.click();URL.revokeObjectURL(url);
}
function render(){
 const el=$("dashStockInsights");if(!el)return;
 if(!stock.length){el.innerHTML='<p class="mut">No inventory records yet. Add stock records in Inventory to activate reorder guidance.</p>';return;}
 const rows=lastRows=buildRows(),urgent=rows.filter(x=>x.urgency==="URGENT").length,soon=rows.filter(x=>x.urgency==="SOON").length,restock=rows.filter(x=>x.suggest>0).length,estimated=rows.reduce((n,x)=>n+x.suggest*x.cost,0);
 const fmtTrend=x=>x===null?"Not enough comparison data":(x>0?"+":"")+x.toFixed(0)+"% vs previous 7 days";
 const visible=rows.filter(x=>x.urgency!=="OK");
 el.innerHTML='<div class="two" style="margin:10px 0"><div class="card"><div class="mut">Urgent</div><h2 style="margin:4px 0">'+urgent+'</h2></div><div class="card"><div class="mut">Restock soon</div><h2 style="margin:4px 0">'+soon+'</h2></div><div class="card"><div class="mut">Products to consider</div><h2 style="margin:4px 0">'+restock+'</h2></div><div class="card"><div class="mut">Estimated restock cost*</div><h2 style="margin:4px 0">'+money(estimated)+'</h2></div></div>'+
 '<div class="acts"><button type="button" class="sec" id="stockPlanCsv">Export stock plan (CSV)</button><span class="mut">Updated live from approved orders and inventory.</span></div>'+
 (visible.length?visible.map(x=>'<div style="padding:12px 0;border-top:1px solid var(--line)"><div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap"><strong>'+esc(x.name)+'</strong><span class="bdg '+(x.urgency==="URGENT"?"bad":x.urgency==="SOON"?"warn":"")+'">'+x.urgency+'</span></div><div class="mut">On hand: '+x.onHand+' '+esc(x.unit)+' · Cover: '+(x.cover===null?"No recent sales":x.cover.toFixed(1)+" days")+'</div><div class="mut">Sold: '+x.sold7+' (7d) · '+x.sold14+' (14d) · '+x.sold30+' (30d) · Trend: '+fmtTrend(x.trend)+'</div><div><strong>Suggested restock: '+x.suggest+' '+esc(x.unit)+'</strong></div>'+(x.cost>0&&x.suggest>0?'<div class="mut">Estimated cost: '+money(x.suggest*x.cost)+'</div>':"")+'</div>').join(""):'<p class="mut">No immediate replenishment suggestions. Stock is above the configured reorder level and estimated demand target.</p>')+
 '<p class="mut" style="margin-top:12px">*Cost estimate uses the latest inventory cost per unit and excludes supplier minimums, transport and price changes. The suggested quantity targets up to 14 days of demand, using the stronger recent sales pace. Check supplier pack sizes and availability before buying. This is guidance only: it does not create a purchase or change stock.</p>';
 $("stockPlanCsv").onclick=exportCsv;
}
export function initStockInsights(){
 if(started)return;started=true;
 stops.push(onSnapshot(query(collection(db,"orders"),orderBy("createdAt","desc")),s=>{orders=s.docs.map(d=>({id:d.id,...d.data()}));render();},e=>{const el=$("dashStockInsights");if(el)el.innerHTML='<p class="err">Could not calculate sales trends: '+esc(e.message)+'</p>';}));
 stops.push(onSnapshot(collection(db,"inventory"),s=>{stock=s.docs.map(d=>({productId:d.id,...d.data()}));render();},e=>{const el=$("dashStockInsights");if(el)el.innerHTML='<p class="err">Could not load stock records: '+esc(e.message)+'</p>';}));
}
function stop(){stops.forEach(fn=>fn());stops=[];started=false;orders=[];stock=[];lastRows=[];}
onAuthStateChanged(auth,u=>{if(!u)stop();});
