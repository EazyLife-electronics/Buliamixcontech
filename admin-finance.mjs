import { alertDialog, confirmDialog, previewDialog } from "./ui.js?v=20261221a";
import { auth, db } from "./auth.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  collection, doc, onSnapshot, query, orderBy, runTransaction, serverTimestamp, setDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const $ = id => document.getElementById(id);
const money = n => "₦" + Number(n || 0).toLocaleString("en-NG", {maximumFractionDigits:2});
const num = v => Math.max(0, Number(v) || 0);
const esc = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const CASH = {
  cash_on_hand:"Cash on hand", bank:"Bank", pos_clearing:"POS / card clearing", other_cash:"Other cash"
};
const EXPENSES = {
  rent:"Rent", salaries:"Salaries & wages", transport:"Transport & logistics", fuel:"Fuel",
  utilities:"Electricity & utilities", communication:"Phone, data & internet", repairs:"Repairs & maintenance",
  bank_charges:"Bank & POS charges", packaging:"Packaging", marketing:"Marketing & advertising",
  professional:"Professional & accounting fees", insurance:"Insurance", taxes:"Taxes & levies",
  security:"Security", cleaning:"Cleaning", interest:"Loan interest & finance charges", stock_adjustment:"Stock damage / adjustment loss",
  other_expense:"Other operating expense"
};
const LIABILITY = {supplier_payable:"Supplier / trade payable",loan_payable:"Loans payable",other_payable:"Other liabilities",tax_payable:"Tax payable"};
let orders=[], inventory=new Map(), locationInventory=new Map(), stockTransfers=[], transactions=[], purchases=[], suppliers=[], opening=null, stops=[], started=false, renderPending=false, focusHandlerBound=false, loaded={orders:false,inventory:false,locations:false,transfers:false,transactions:false,opening:false,purchases:false,suppliers:false}, loadError="";
const approved=o=>["confirmed","dispatched","delivered"].includes(String(o.status||"").toLowerCase());
function dateOf(v){if(!v)return null;const d=typeof v.toDate==="function"?v.toDate():new Date(v);return Number.isNaN(d.getTime())?null:d;}
function isoToday(){const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");}
function cashCode(method){return method==="bank_transfer"?"bank":method==="pos"||method==="card"?"pos_clearing":method==="cash"?"cash_on_hand":"other_cash";}
function cashSelect(id,label="Money account"){
 return '<label>'+label+'</label><select id="'+id+'">'+Object.entries(CASH).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join("")+'</select>';
}
function linesFor(type,d){
 const a=[];
 const line=(code,debit,credit)=>{if(debit||credit)a.push({account:code,debit:Math.round(debit*100)/100,credit:Math.round(credit*100)/100});};
 const cash=d.cashAccount||"cash_on_hand", amount=num(d.amount);
 if(type==="expense"){line("expense_"+d.category,amount,0);line(d.paid?"": "other_payable",0,d.paid?0:amount);if(d.paid)line(cash,0,amount);}
 if(type==="other_income"){line(cash,amount,0);line("other_income",0,amount);}
 if(type==="capital"){line(cash,amount,0);line("owner_capital",0,amount);}
 if(type==="drawing"){line("owner_drawings",amount,0);line(cash,0,amount);}
 if(type==="loan_received"){line(cash,amount,0);line("loan_payable",0,amount);}
 if(type==="loan_repayment"){const principal=num(d.principal),interest=num(d.interest);line("loan_payable",principal,0);line("expense_interest",interest,0);line(cash,0,principal+interest);}
 if(type==="asset_purchase"){line("fixed_assets",amount,0);line(cash,0,amount);}
 if(type==="liability_increase"){line("expense_"+d.category,amount,0);line(d.liabilityAccount||"other_payable",0,amount);}
 if(type==="liability_payment"){line(d.liabilityAccount||"other_payable",amount,0);line(cash,0,amount);}
 if(type==="transfer"){line(d.toAccount,amount,0);line(d.fromAccount,0,amount);}
 if(type==="cash_adjustment"){if(d.direction==="increase"){line(cash,amount,0);line("other_income",0,amount);}else{line("expense_other_expense",amount,0);line(cash,0,amount);}}
 return a;
}
function balanced(lines){const debit=lines.reduce((s,x)=>s+x.debit,0),credit=lines.reduce((s,x)=>s+x.credit,0);return Math.abs(debit-credit)<0.011&&debit>0;}
function accountNet(code){return transactions.reduce((s,t)=>s+(t.lines||[]).reduce((v,l)=>v+(l.account===code?num(l.debit)-num(l.credit):0),0),0);}
function liabilityBalance(code,base=0){return Math.max(0,base-transactions.reduce((s,t)=>s+(t.lines||[]).reduce((v,l)=>v+(l.account===code?num(l.debit)-num(l.credit):0),0),0));}
function metrics(){
 const cash={};for(const code of Object.keys(CASH))cash[code]=num(opening?.[code]||0)+accountNet(code);
 const cashTotal=Object.values(cash).reduce((a,b)=>a+b,0);
 const warehouseStockValue=[...inventory.values()].reduce((s,v)=>s+num(v.quantityOnHand)*num(v.costPrice),0);
 const salespersonStockValue=[...locationInventory.values()].reduce((s,v)=>s+num(v.quantityOnHand)*num(v.costPrice),0);
 const internalTransitStockValue=stockTransfers.filter(t=>(t.type==="issue"||t.type==="recall")&&t.status==="in_transit").reduce((s,t)=>s+(t.items||[]).reduce((n,x)=>n+num(x.qty)*num(x.unitCost),0),0);
 const supplierTransitStockValue=purchases.filter(p=>p.purchaseType==="supplier_order"&&(p.status==="in_transit"||p.status==="part_received")&&p.ownershipStatus==="on_dispatch").reduce((s,p)=>s+Math.max(0,num(p.quantity)-num(p.quantityReceived))*num(p.unitCost),0);
 const supplierAdvanceAsset=opening?Math.max(0,num(opening.supplierAdvances)+accountNet("supplier_advances")):purchases.filter(p=>p.purchaseType==="supplier_order").reduce((s,p)=>s+Math.max(0,num(p.paidAmount)-num(p.advanceApplied)),0);
 const operationalStock=warehouseStockValue+salespersonStockValue+internalTransitStockValue+supplierTransitStockValue;
 const stock=opening?num(opening.inventoryValue)+accountNet("inventory_asset"):operationalStock;
 const stockVariance=operationalStock-stock;
 const receivables=orders.filter(approved).reduce((s,o)=>{const total=num(o.total),balance=o.paymentBalance==null?Math.max(0,total-num(o.paymentTotal)):Math.max(0,num(o.paymentBalance));return s+balance;},0);
 const sales=transactions.reduce((sum,t)=>sum+(t.lines||[]).reduce((v,l)=>v+(l.account==="sales_revenue"?num(l.credit)-num(l.debit):l.account==="sales_returns"?num(l.credit)-num(l.debit):0),0),0);
 const cogs=transactions.reduce((sum,t)=>sum+(t.lines||[]).reduce((v,l)=>v+(l.account==="expense_cogs"?num(l.debit)-num(l.credit):0),0),0);
 const expenses=transactions.reduce((sum,t)=>sum+(t.lines||[]).reduce((v,l)=>v+(String(l.account).startsWith("expense_")&&l.account!=="expense_cogs"?num(l.debit)-num(l.credit):0),0),0);
 const expenseBreakdown={};transactions.forEach(t=>(t.lines||[]).forEach(l=>{if(String(l.account).startsWith("expense_")&&l.account!=="expense_cogs"){const key=l.account.slice(8);expenseBreakdown[key]=(expenseBreakdown[key]||0)+num(l.debit)-num(l.credit);}}));
 const interest=transactions.reduce((s,t)=>s+(t.lines||[]).reduce((v,l)=>v+(l.account==="expense_interest"?num(l.debit):0),0),0);
 const otherIncome=transactions.reduce((s,t)=>s+(t.lines||[]).reduce((v,l)=>v+(l.account==="other_income"?num(l.credit)-num(l.debit):0),0),0);
 const supplierPayable=liabilityBalance("supplier_payable",num(opening?.supplierPayable));
 const loanPayable=liabilityBalance("loan_payable",num(opening?.loanPayable));
 const otherPayable=liabilityBalance("other_payable",num(opening?.otherPayable));
 const taxPayable=liabilityBalance("tax_payable",num(opening?.taxPayable));
 const customerDeposits=liabilityBalance("customer_deposits",num(opening?.customerDeposits));
 const customerRefundPayable=liabilityBalance("customer_refund_payable",num(opening?.customerRefundPayable));
 const liabilities=supplierPayable+loanPayable+otherPayable+taxPayable+customerDeposits+customerRefundPayable;
 const fixedAssets=Math.max(0,num(opening?.fixedAssets)+accountNet("fixed_assets"));
 const otherAssets=Math.max(0,num(opening?.otherAssets)+accountNet("other_assets"));
 const staffCashCustody=Math.max(0,accountNet("staff_cash_custody"));
 const assets=cashTotal+staffCashCustody+stock+supplierAdvanceAsset+receivables+fixedAssets+otherAssets;
 const equity=assets-liabilities;
 const gross=sales-cogs, net=gross-expenses+otherIncome;
 const ownerCapital=transactions.reduce((sum,t)=>sum+(t.lines||[]).reduce((v,l)=>v+(l.account==="owner_capital"?num(l.credit)-num(l.debit):0),0),0);
 const ownerDrawings=transactions.reduce((sum,t)=>sum+(t.lines||[]).reduce((v,l)=>v+(l.account==="owner_drawings"?num(l.debit)-num(l.credit):0),0),0);
 const retainedEquity=equity-ownerCapital+ownerDrawings;
 const currentLiabilities=supplierPayable+otherPayable+taxPayable+loanPayable+customerDeposits+customerRefundPayable;
 const currentAssets=cashTotal+staffCashCustody+stock+supplierAdvanceAsset+receivables;
 const working=currentAssets-currentLiabilities;
 const currentRatio=currentLiabilities>0?currentAssets/currentLiabilities:null;
 const quickRatio=currentLiabilities>0?(cashTotal+receivables)/currentLiabilities:null;
 const debtEquity=equity>0?liabilities/equity:null;
 const grossMargin=sales>0?gross/sales*100:null,netMargin=sales>0?net/sales*100:null;
 const monthAgo=new Date();monthAgo.setDate(monthAgo.getDate()-30);
 const recentExpenses=transactions.filter(t=>dateOf(t.effectiveDate)>=monthAgo).reduce((s,t)=>s+(t.lines||[]).reduce((v,l)=>v+(String(l.account).startsWith("expense_")&&l.account!=="expense_cogs"?num(l.debit):0),0),0);
 const dailyBurn=recentExpenses/30, cashCover=dailyBurn>0?cashTotal/dailyBurn:null;
 const recentCogs=transactions.filter(t=>dateOf(t.effectiveDate)>=monthAgo).reduce((sum,t)=>sum+(t.lines||[]).reduce((v,l)=>v+(l.account==="expense_cogs"?num(l.debit)-num(l.credit):0),0),0);
 const stockCover=recentCogs>0?stock/(recentCogs/30):null;
 const now=new Date(),monthStart=new Date(now.getFullYear(),now.getMonth(),1),cashCodes=new Set(Object.keys(CASH));
 const cashFlow=transactions.filter(t=>{const d=dateOf(t.effectiveDate);return t.type!=="transfer"&&d&&d>=monthStart;}).reduce((a,t)=>{(t.lines||[]).forEach(l=>{if(cashCodes.has(l.account)){a.in+=num(l.debit);a.out+=num(l.credit);}});return a;},{in:0,out:0});
 const ageBuckets=()=>({current:0,days31:0,days61:0});
 const customerAging=ageBuckets();orders.filter(approved).forEach(o=>{const bal=o.paymentBalance==null?Math.max(0,num(o.total)-num(o.paymentTotal)):Math.max(0,num(o.paymentBalance)),d=dateOf(o.createdAt);if(!bal)return;const age=d?Math.max(0,Math.floor((Date.now()-d.getTime())/86400000)):0;customerAging[age<=30?"current":age<=60?"days31":"days61"]+=bal;});
 const supplierAging=ageBuckets();purchases.filter(p=>num(p.balance)>0).forEach(p=>{const d=dateOf(p.dueDate||p.createdAt),age=d?Math.max(0,Math.floor((Date.now()-d.getTime())/86400000)):0;supplierAging[age<=30?"current":age<=60?"days31":"days61"]+=num(p.balance);});
 return {cash,cashTotal,staffCashCustody,stock,receivables,sales,cogs,expenses,interest,otherIncome,supplierPayable,loanPayable,otherPayable,taxPayable,customerDeposits,customerRefundPayable,liabilities,fixedAssets,otherAssets,assets,equity,gross,net,currentLiabilities,currentAssets,working,currentRatio,quickRatio,debtEquity,grossMargin,netMargin,cashCover,cashFlow,customerAging,supplierAging,expenseBreakdown,warehouseStockValue,salespersonStockValue,internalTransitStockValue,supplierTransitStockValue,supplierAdvanceAsset,ownerCapital,ownerDrawings,retainedEquity,stockCover,operationalStock,stockVariance};
}
function render(){
 const panel=$("fn");if(!panel)return;
 if(loadError){panel.innerHTML='<div class="card err">'+esc(loadError)+'</div>';return;}
 if(Object.values(loaded).some(v=>!v)){panel.innerHTML='<div class="card mut">Loading financial and operational records…</div>';return;}
 if(panel.contains(document.activeElement)&&document.activeElement.closest("#fnTxn,#fnOpening")){renderPending=true;return;}
 renderPending=false;
 const m=metrics(),hasOpening=!!opening;
 const cashRows=Object.entries(CASH).map(([k,v])=>'<div class="mq"><strong>'+v+'</strong><span>'+money(m.cash[k])+'</span></div>').join("");
 const expenseItems=Object.entries(m.expenseBreakdown).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]);
 const historyItems=transactions.slice(0,50);
 const warnings=[];
 const allApprovedSales=orders.filter(approved).reduce((sum,o)=>sum+num(o.total),0);
 const uncostedStock=[...inventory.values()].filter(v=>num(v.quantityOnHand)>0&&num(v.costPrice)<=0).length;
 const uncostedSales=transactions.filter(t=>t.type==="order_sale"&&num(t.amount)>0&&num(t.costOfGoods)<=0).length;
 if(!hasOpening)warnings.push("Enter opening cash and liability balances to establish a reliable starting point.");
 if(m.working<0)warnings.push("Negative working capital: short-term liabilities exceed current assets.");
 if(m.equity<0)warnings.push("Negative equity: recorded liabilities exceed recorded assets.");
 if(m.cashTotal<=0)warnings.push("No positive cash balance is recorded.");
 Object.entries(m.cash).filter(([,v])=>v<0).forEach(([k,v])=>warnings.push(CASH[k]+" is overdrawn in the finance ledger by "+money(-v)+"."));
 if(Math.abs(m.stockVariance)>1)warnings.push("Inventory ledger and current quantity-at-latest-cost valuation differ by "+money(m.stockVariance)+". Review stock costs and adjustment movements.");
 if(m.receivables>allApprovedSales*.5&&allApprovedSales>0)warnings.push("A large share of approved sales remains unpaid.");
 if(uncostedStock>0)warnings.push(uncostedStock+" stocked product record(s) have no cost price; inventory value may be understated.");
 if(uncostedSales>0)warnings.push(uncostedSales+" approved sale(s) had no recorded stock cost; gross profit is overstated until those costs are corrected.");
 const warningHtml=warnings.length?'<div class="card err"><strong>Items to review</strong><ul>'+warnings.map(x=>'<li>'+esc(x)+'</li>').join("")+'</ul></div>':'<div class="card"><strong>Control checks</strong><p class="mut">No immediate balance-sheet warning from the figures currently recorded. Continue reconciling cash, stock and debts.</p></div>';
 panel.innerHTML=
 '<div class="card"><h2 style="margin-top:0">Finance &amp; business control</h2><p class="mut">Accrual-oriented management view. Sales and cost of goods sold post when orders are approved; receivables are derived from approved orders and recorded payments. Inventory follows the stock ledger, with a separate live quantity-at-average-cost reconciliation. Cash and manual financial movements come from the finance journal.</p><div class="acts"><button type="button" class="sec" id="fnRefresh">Refresh figures</button><button type="button" class="sec" id="fnCsv">Export financial snapshot CSV</button><button type="button" class="sec" id="fnPdf">Preview / save financial report PDF</button></div></div>'+
 (!hasOpening?'<div class="card"><h2 style="margin-top:0">Set opening financial position</h2><p class="mut">Enter actual balances as at today. Inventory and customer receivables are calculated from the live stock and approved orders, so do not enter them again here. Enter only the money, debts and other assets listed below. This creates the starting point for tracking future movements.</p><form id="fnOpening"><label>Opening date</label><input id="fnOpenDate" type="date" value="'+isoToday()+'" required><div class="two"><div><label>Cash on hand (₦)</label><input id="fnOpenCash" type="number" min="0" step=".01" value="" required></div><div><label>Bank balances (₦)</label><input id="fnOpenBank" type="number" min="0" step=".01" value="" required></div><div><label>POS / card balances (₦)</label><input id="fnOpenPos" type="number" min="0" step=".01" value="" required></div><div><label>Other cash balances (₦)</label><input id="fnOpenOther" type="number" min="0" step=".01" value="" required></div><div><label>Supplier / trade debts owed (₦)</label><input id="fnOpenSupplier" type="number" min="0" step=".01" value="" required></div><div><label>Outstanding loans (₦)</label><input id="fnOpenLoan" type="number" min="0" step=".01" value="" required></div><div><label>Other liabilities (₦)</label><input id="fnOpenLiability" type="number" min="0" step=".01" value="" required></div><div><label>Tax liabilities (₦)</label><input id="fnOpenTax" type="number" min="0" step=".01" value="" required></div><div><label>Supplier advances / prepayments (₦)</label><input id="fnOpenSupplierAdvances" type="number" min="0" step=".01" value="" required></div><div><label>Customer deposits / advances (₦)</label><input id="fnOpenDeposits" type="number" min="0" step=".01" value="" required></div><div><label>Customer refunds owed (₦)</label><input id="fnOpenRefunds" type="number" min="0" step=".01" value="" required></div><div><label>Equipment / fixed assets (₦)</label><input id="fnOpenFixed" type="number" min="0" step=".01" value="" required></div><div><label>Other business assets (₦)</label><input id="fnOpenAssets" type="number" min="0" step=".01" value="" required></div></div><p class="mut">Owner equity will be calculated from assets less liabilities. The opening position can only be set once; later corrections should be entered as adjustments so the audit trail is preserved.</p><button type="submit">Save opening position</button></form></div>':'<div class="card"><strong>Opening position established</strong><p class="mut">As at '+esc(opening.asOfDate||"date not recorded")+'. Opening values are retained as the baseline; later changes are recorded in the transaction ledger.</p></div>')+
 '<h2>Business health</h2><div class="two"><div class="card"><div class="mut">Total assets</div><h2>'+money(m.assets)+'</h2></div><div class="card"><div class="mut">Total liabilities</div><h2>'+money(m.liabilities)+'</h2></div><div class="card"><div class="mut">Owner equity (calculated)</div><h2>'+money(m.equity)+'</h2></div><div class="card"><div class="mut">Working capital</div><h2>'+money(m.working)+'</h2></div><div class="card"><div class="mut">Current ratio (conservative)</div><h2>'+(m.currentRatio==null?"—":m.currentRatio.toFixed(2)+"×")+'</h2></div><div class="card"><div class="mut">Quick ratio</div><h2>'+(m.quickRatio==null?"—":m.quickRatio.toFixed(2)+"×")+'</h2></div><div class="card"><div class="mut">Debt / equity</div><h2>'+(m.debtEquity==null?"—":m.debtEquity.toFixed(2)+"×")+'</h2></div><div class="card"><div class="mut">Cash coverage at recent expense rate</div><h2>'+(m.cashCover==null?"—":m.cashCover.toFixed(1)+" days")+'</h2></div><div class="card"><div class="mut">Stock cover at recent sales rate</div><h2>'+(m.stockCover==null?"—":m.stockCover.toFixed(1)+" days")+'</h2></div><div class="card"><div class="mut">Capital introduced since opening</div><h2>'+money(m.ownerCapital)+'</h2></div><div class="card"><div class="mut">Owner drawings since opening</div><h2>'+money(m.ownerDrawings)+'</h2></div></div>'+
 warningHtml+
 '<h2>Cash flow this month</h2><div class="two"><div class="card"><div class="mut">Cash received</div><h2>'+money(m.cashFlow.in)+'</h2></div><div class="card"><div class="mut">Cash paid</div><h2>'+money(m.cashFlow.out)+'</h2></div><div class="card"><div class="mut">Net cash movement</div><h2>'+money(m.cashFlow.in-m.cashFlow.out)+'</h2></div></div>'+
 '<h2>Trade debt ageing by order / purchase age</h2><div class="two"><div class="card"><h3>Customer receivables</h3><div class="mq"><span>0–30 days</span><strong>'+money(m.customerAging.current)+'</strong></div><div class="mq"><span>31–60 days</span><strong>'+money(m.customerAging.days31)+'</strong></div><div class="mq"><span>61+ days</span><strong>'+money(m.customerAging.days61)+'</strong></div></div><div class="card"><h3>Recorded supplier purchases</h3><div class="mq"><span>0–30 days</span><strong>'+money(m.supplierAging.current)+'</strong></div><div class="mq"><span>31–60 days</span><strong>'+money(m.supplierAging.days31)+'</strong></div><div class="mq"><span>61+ days</span><strong>'+money(m.supplierAging.days61)+'</strong></div><p class="mut">Opening supplier debt is included in total payables but is not age-bucketed until linked to an invoice.</p></div></div>'+
 '<h2>Statement of financial position</h2><div class="two"><div class="card"><h3>Assets</h3>'+cashRows+'<div class="mq"><strong>Verified cash held by salespeople</strong><span>'+money(m.staffCashCustody)+'</span></div><div class="mq"><strong>Inventory at ledger cost</strong><span>'+money(m.stock)+'</span></div><div class="mq"><strong>Current stock at latest cost</strong><span>'+money(m.operationalStock)+'</span></div><div class="mq"><strong>Main warehouse</strong><span>'+money(m.warehouseStockValue)+'</span></div><div class="mq"><strong>Salesperson / van holdings</strong><span>'+money(m.salespersonStockValue)+'</span></div><div class="mq"><strong>Internal transfers in transit</strong><span>'+money(m.internalTransitStockValue)+'</span></div><div class="mq"><strong>Supplier stock in transit (owned)</strong><span>'+money(m.supplierTransitStockValue)+'</span></div><div class="mq"><strong>Supplier advances / prepayments</strong><span>'+money(m.supplierAdvanceAsset)+'</span></div><div class="mq"><strong>Stock valuation difference</strong><span>'+money(m.stockVariance)+'</span></div><div class="mq"><strong>Customer receivables</strong><span>'+money(m.receivables)+'</span></div><div class="mq"><strong>Fixed assets</strong><span>'+money(m.fixedAssets)+'</span></div><div class="mq"><strong>Other assets</strong><span>'+money(m.otherAssets)+'</span></div><div class="mq"><strong>Total assets</strong><strong>'+money(m.assets)+'</strong></div></div><div class="card"><h3>Liabilities &amp; equity</h3><div class="mq"><strong>Supplier / trade payables</strong><span>'+money(m.supplierPayable)+'</span></div><div class="mq"><strong>Loans outstanding</strong><span>'+money(m.loanPayable)+'</span></div><div class="mq"><strong>Other liabilities</strong><span>'+money(m.otherPayable)+'</span></div><div class="mq"><strong>Tax payable</strong><span>'+money(m.taxPayable)+'</span></div><div class="mq"><strong>Customer deposits</strong><span>'+money(m.customerDeposits)+'</span></div><div class="mq"><strong>Customer refunds owed</strong><span>'+money(m.customerRefundPayable)+'</span></div><div class="mq"><strong>Total liabilities</strong><strong>'+money(m.liabilities)+'</strong></div><div class="mq"><strong>Capital introduced since opening</strong><span>'+money(m.ownerCapital)+'</span></div><div class="mq"><strong>Owner drawings since opening</strong><span>'+money(m.ownerDrawings)+'</span></div><div class="mq"><strong>Opening &amp; retained equity (balancing)</strong><span>'+money(m.retainedEquity)+'</span></div><div class="mq"><strong>Total owner equity</strong><strong>'+money(m.equity)+'</strong></div></div></div>'+
 '<h2>Income &amp; expenditure</h2><div class="two"><div class="card"><div class="mut">Net sales since opening date</div><h2>'+money(m.sales)+'</h2></div><div class="card"><div class="mut">Recorded cost of goods sold</div><h2>'+money(m.cogs)+'</h2></div><div class="card"><div class="mut">Gross profit</div><h2>'+money(m.gross)+'</h2><div class="mut">'+(m.grossMargin==null?"—":m.grossMargin.toFixed(1)+"% gross margin")+'</div></div><div class="card"><div class="mut">Recorded operating &amp; finance expenses</div><h2>'+money(m.expenses)+'</h2></div><div class="card"><div class="mut">Other income</div><h2>'+money(m.otherIncome)+'</h2></div><div class="card"><div class="mut">Net result</div><h2>'+money(m.net)+'</h2><div class="mut">'+(m.netMargin==null?"—":m.netMargin.toFixed(1)+"% net margin")+'</div></div></div>'+
 '<div class="card"><h2 style="margin-top:0">Expense breakdown by accounting category</h2>'+(expenseItems.length?expenseItems.map(([k,v])=>'<div class="mq"><strong>'+esc(EXPENSES[k]||k.replace(/_/g," "))+'</strong><span>'+money(v)+'</span></div>').join(""):'<p class="mut">No expenses recorded in this finance period.</p>')+'</div>'+
 '<div class="card"><h2 style="margin-top:0">Record a financial transaction</h2><p class="mut">Every entry is saved as a balanced debit/credit journal. Corrections should be recorded as a reversing or adjusting entry, not by silently changing old transactions.</p><form id="fnTxn"><label>Transaction type</label><select id="fnType"><option value="expense">Business expense</option><option value="other_income">Other business income</option><option value="capital">Owner capital introduced</option><option value="drawing">Owner withdrawal / drawings</option><option value="loan_received">Loan received</option><option value="loan_repayment">Loan repayment (principal + interest)</option><option value="asset_purchase">Equipment / fixed asset purchase</option><option value="liability_increase">Accrued expense / liability incurred</option><option value="liability_payment">Pay down a liability</option><option value="transfer">Transfer between cash accounts</option><option value="cash_adjustment">Cash / bank reconciliation adjustment</option></select><label>Description</label><input id="fnDesc" maxlength="180" required placeholder="e.g. December shop rent"><div id="fnDynamic"></div><label>Transaction date</label><input id="fnDate" type="date" value="'+isoToday()+'" required><label>Reference / receipt (optional)</label><input id="fnRef" maxlength="100" placeholder="Receipt number, transfer reference…"><button type="submit" id="fnSave">Save transaction</button></form></div>'+
 '<div class="card"><h2 style="margin-top:0">Recent financial entries</h2><div id="fnHistory">'+(historyItems.length?historyItems.map(t=>'<div class="card" style="margin:8px 0"><div class="item"><strong>'+esc(t.description||t.type)+'</strong><strong>'+money(t.amount)+'</strong></div><div class="mut">'+esc(t.effectiveDate||"")+' · '+esc(t.type)+(t.reference?" · "+esc(t.reference):"")+'</div><details><summary>Debit / credit journal lines</summary><div class="mut">'+(t.lines||[]).map(l=>esc(l.account)+' · Dr '+money(l.debit)+' / Cr '+money(l.credit)).join(" · ")+'</div></details></div>').join(""):'<p class="mut">No financial entries yet.</p>')+'</div></div>'+
 '<div class="card"><h2 style="margin-top:0">Accounting notes</h2><ul class="mut"><li>Equity is calculated as assets less liabilities; it is not the same as cash available.</li><li>Inventory ledger value starts from the opening stock valuation and follows supplier receipts, approved sales, returns and stock adjustments. Supplier receipts use moving weighted-average cost; the separate latest-cost valuation is shown for reconciliation.</li><li>Sales and cost of goods sold are posted when orders are approved. Cost uses the recorded moving weighted-average unit cost at stock deduction, not batch-level FIFO.</li><li>Customer receivables are based on approved orders less recorded payments. Payments received before approval remain customer advances until the order is approved.</li><li>Supplier balances include the opening supplier debt and post-opening credit purchases. Supplier payments can be linked to individual purchase records.</li><li>Opening balances are the go-live baseline. Auto-posting begins only after the opening position is saved. Reconcile cash figures to actual bank, POS and till balances.</li><li>Liquidity ratios conservatively treat all recorded loans as current until loan maturity schedules are added.</li></ul></div>';
 if($("fnRefresh"))$("fnRefresh").onclick=render;
 if($("fnCsv"))$("fnCsv").onclick=exportCsv;
 if($("fnPdf"))$("fnPdf").onclick=exportPdf;
 if($("fnOpening"))$("fnOpening").onsubmit=saveOpening;
 if($("fnTxn")){$("fnType").onchange=drawDynamic;$("fnTxn").onsubmit=saveTransaction;drawDynamic();}
}
function drawDynamic(){
 const type=$("fnType").value,el=$("fnDynamic");if(!el)return;
 const cash=cashSelect("fnCash");
 if(type==="expense")el.innerHTML='<label>Expense category</label><select id="fnCategory">'+Object.entries(EXPENSES).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join("")+'</select><label>Amount (₦)</label><input id="fnAmount" type="number" min=".01" step=".01" required><label>Payment status</label><select id="fnPaid"><option value="yes">Paid now</option><option value="no">Unpaid / due later</option></select>'+cash+'<label>Payee / supplier (optional)</label><input id="fnPayee" maxlength="120"><label>Due date (if unpaid)</label><input id="fnDue" type="date">';
 else if(type==="loan_repayment")el.innerHTML='<div class="two"><div><label>Principal repaid (₦)</label><input id="fnPrincipal" type="number" min="0" step=".01" value="0" required></div><div><label>Interest / charges (₦)</label><input id="fnInterest" type="number" min="0" step=".01" value="0" required></div></div>'+cash;
 else if(type==="liability_increase")el.innerHTML='<label>Expense category</label><select id="fnCategory">'+Object.entries(EXPENSES).map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join("")+'</select><label>Amount (₦)</label><input id="fnAmount" type="number" min=".01" step=".01" required><label>Liability type</label><select id="fnLiability"><option value="other_payable">Other liability</option><option value="tax_payable">Tax payable</option></select>';
 else if(type==="liability_payment")el.innerHTML='<label>Amount paid (₦)</label><input id="fnAmount" type="number" min=".01" step=".01" required><label>Liability being paid</label><select id="fnLiability"><option value="supplier_payable">Supplier / trade payable</option><option value="loan_payable">Loan principal</option><option value="other_payable">Other liability</option><option value="tax_payable">Tax payable</option><option value="customer_deposits">Customer deposit / advance</option><option value="customer_refund_payable">Customer refunds owed</option></select><div id="fnPurchaseWrap"><label>Supplier purchase (optional; leave blank for opening debt)</label><select id="fnPurchase"><option value="">Opening / unallocated supplier balance</option>'+purchases.filter(p=>num(p.balance)>0).map(p=>'<option value="'+esc(p.id)+'">'+esc(p.supplierName||"Supplier")+' · '+esc(p.productName||"Purchase")+' · due '+money(p.balance)+'</option>').join("")+'</select></div>'+cash;
 else if(type==="cash_adjustment")el.innerHTML='<label>Adjustment amount (₦)</label><input id="fnAmount" type="number" min=".01" step=".01" required><label>Adjustment direction</label><select id="fnDirection"><option value="increase">Increase recorded balance (cash / bank overage)</option><option value="decrease">Decrease recorded balance (cash / bank shortage)</option></select>'+cash;
 else if(type==="transfer")el.innerHTML='<label>Amount (₦)</label><input id="fnAmount" type="number" min=".01" step=".01" required><div class="two"><div>'+cashSelect("fnFrom","Transfer from")+'</div><div>'+cashSelect("fnTo","Transfer to")+'</div></div>';
 else el.innerHTML='<label>Amount (₦)</label><input id="fnAmount" type="number" min=".01" step=".01" required>'+cash;
 if(type==="liability_payment"&&$("fnLiability")){const sync=()=>{const w=$("fnPurchaseWrap");if(w)w.hidden=$("fnLiability").value!=="supplier_payable";};$("fnLiability").onchange=sync;sync();}
}
async function saveOpening(e){
 e.preventDefault();if(Object.values(loaded).some(v=>!v)){alertDialog("Wait for all orders, finance, supplier, warehouse and salesperson stock records to finish loading before setting opening balances.");return;}if(opening){alertDialog("Opening balances have already been established. Use an adjustment transaction for corrections.");return;}
 const data={asOfDate:$("fnOpenDate").value,cash_on_hand:num($("fnOpenCash").value),bank:num($("fnOpenBank").value),pos_clearing:num($("fnOpenPos").value),other_cash:num($("fnOpenOther").value),supplierPayable:num($("fnOpenSupplier").value),loanPayable:num($("fnOpenLoan").value),otherPayable:num($("fnOpenLiability").value),taxPayable:num($("fnOpenTax").value),supplierAdvances:num($("fnOpenSupplierAdvances").value),customerDeposits:num($("fnOpenDeposits").value),customerRefundPayable:num($("fnOpenRefunds").value),fixedAssets:num($("fnOpenFixed").value),otherAssets:num($("fnOpenAssets").value),inventoryValue:metrics().operationalStock,createdAt:serverTimestamp(),createdByUid:auth.currentUser.uid};
 const total=Object.values(data).filter(x=>typeof x==="number").reduce((s,x)=>s+x,0);
 if(!data.asOfDate){alertDialog("Choose the opening date.");return;}
 if(data.asOfDate!==isoToday()){alertDialog("Set the opening position using actual balances for today so live stock and customer receivables are not mixed with an earlier date.");return;}
 if(!await confirmDialog({title:"Establish opening balances?",text:"These figures become the baseline for all future finance reports. Check them against actual cash, bank, POS, stock and debt records first.",ok:"Save opening balances"}))return;
 try{await setDoc(doc(db,"financeSettings","openingBalances"),data);alertDialog("Opening position saved. Future financial movements will be tracked from this baseline.");}
 catch(err){alertDialog("Could not save opening balances: "+err.message);}
}
async function saveTransaction(e){
 e.preventDefault();const type=$("fnType").value,description=$("fnDesc").value.trim(),date=$("fnDate").value,reference=$("fnRef").value.trim();
 if(!description||!date){alertDialog("Enter a description and transaction date.");return;}
 if(!opening){alertDialog("Set the opening financial position before recording transactions.");return;}
 if(opening.asOfDate&&date<opening.asOfDate){alertDialog("Transaction date cannot be earlier than the finance opening date. Use an opening balance adjustment if this is a historical item.");return;}
 const d={amount:num($("fnAmount")?.value),cashAccount:$("fnCash")?.value||"cash_on_hand"};
 if(type==="expense"){d.category=$("fnCategory").value;d.paid=$("fnPaid").value==="yes";d.dueDate=$("fnDue").value;d.payee=$("fnPayee").value.trim();}
 if(type==="loan_repayment"){d.principal=num($("fnPrincipal").value);d.interest=num($("fnInterest").value);d.amount=d.principal+d.interest;}
 if(type==="liability_increase"||type==="liability_payment")d.liabilityAccount=$("fnLiability").value;
 if(type==="liability_increase")d.category=$("fnCategory").value;
 if(type==="liability_payment"&&d.liabilityAccount==="supplier_payable")d.purchaseId=$("fnPurchase")?.value||"";
 if(type==="transfer"){d.fromAccount=$("fnFrom").value;d.toAccount=$("fnTo").value;if(d.fromAccount===d.toAccount){alertDialog("Choose two different accounts.");return;}}
 if(type==="cash_adjustment")d.direction=$("fnDirection").value;
 if(!d.amount&&type!=="loan_repayment"){alertDialog("Enter an amount greater than zero.");return;}
 if(type==="loan_repayment"&&d.amount<=0){alertDialog("Enter principal and/or interest greater than zero.");return;}
 const lines=linesFor(type,d);if(!balanced(lines)){alertDialog("This entry does not balance. Nothing was saved.");return;}
 if(type!=="cash_adjustment"){const balances=metrics().cash,delta={};lines.forEach(l=>{if(CASH[l.account])delta[l.account]=(delta[l.account]||0)+num(l.debit)-num(l.credit);});for(const [account,change] of Object.entries(delta)){if(change<0&&-change>num(balances[account])+.01){alertDialog("Insufficient recorded "+CASH[account]+" balance. Available: "+money(balances[account])+".");return;}}}
 if(type==="liability_payment"&&d.liabilityAccount==="loan_payable"&&d.amount>metrics().loanPayable){alertDialog("The payment exceeds the recorded loan balance.");return;}
 if(type==="liability_payment"&&d.liabilityAccount==="supplier_payable"&&d.amount>metrics().supplierPayable){alertDialog("The payment exceeds the recorded supplier balance.");return;}
 if(type==="loan_repayment"&&d.principal>metrics().loanPayable){alertDialog("The principal repayment exceeds the recorded outstanding loan balance.");return;}
 if(type==="liability_payment"&&d.liabilityAccount==="other_payable"&&d.amount>metrics().otherPayable){alertDialog("The payment exceeds the recorded other-liability balance.");return;}
 if(type==="liability_payment"&&d.liabilityAccount==="tax_payable"&&d.amount>metrics().taxPayable){alertDialog("The payment exceeds the recorded tax liability.");return;}
 if(type==="liability_payment"&&d.liabilityAccount==="customer_deposits"&&d.amount>metrics().customerDeposits){alertDialog("The refund exceeds recorded customer deposits.");return;}
 if(type==="liability_payment"&&d.liabilityAccount==="customer_refund_payable"&&d.amount>metrics().customerRefundPayable){alertDialog("The refund exceeds recorded customer refunds owed.");return;}
 const btn=$("fnSave");btn.disabled=true;btn.textContent="Saving…";
 try{
  const ref=doc(collection(db,"financeTransactions"));
  await runTransaction(db,async tx=>{
   if(type==="liability_payment"&&d.liabilityAccount==="supplier_payable"&&d.purchaseId){
    const purchaseRef=doc(db,"purchases",d.purchaseId),snap=await tx.get(purchaseRef);
    if(!snap.exists())throw new Error("Selected supplier purchase no longer exists.");
    const p=snap.data(),due=num(p.balance);if(d.amount>due)throw new Error("Payment exceeds this purchase outstanding balance of "+money(due)+".");
    if(p.purchaseType==="supplier_order"){const payablePaidAmount=num(p.payablePaidAmount)+d.amount,balance=Math.max(0,num(p.payableAmount)-payablePaidAmount);tx.update(purchaseRef,{payablePaidAmount,balance,paymentStatus:balance<=0?"paid":"partial",lastPaidAt:serverTimestamp(),lastPaidByUid:auth.currentUser.uid});}
    else{const paid=num(p.paidAmount)+d.amount,balance=Math.max(0,num(p.totalCost)-paid);tx.update(purchaseRef,{paidAmount:paid,balance,paymentStatus:balance<=0?"paid":"partial",lastPaidAt:serverTimestamp(),lastPaidByUid:auth.currentUser.uid});}
   }
   tx.set(ref,{type,description,reference,effectiveDate:date,amount:d.amount,category:d.category||"",payee:d.payee||"",dueDate:d.dueDate||"",cashAccount:d.cashAccount,liabilityAccount:d.liabilityAccount||"",purchaseId:d.purchaseId||"",direction:d.direction||"",lines,createdAt:serverTimestamp(),createdByUid:auth.currentUser.uid});
  });
  e.target.reset();$("fnDate").value=isoToday();drawDynamic();alertDialog("Financial transaction saved.");
 }catch(err){alertDialog("Could not save transaction: "+err.message);}
 finally{if($("fnSave")){$("fnSave").disabled=false;$("fnSave").textContent="Save transaction";}}
}
function exportPdf(){
 const m=metrics(),cash=n=>"NGN "+Number(n||0).toLocaleString("en-NG",{maximumFractionDigits:2});
 const rows=[["Cash and cash equivalents",m.cashTotal],["Verified cash held by salespeople",m.staffCashCustody],["Inventory at ledger cost",m.stock],["Current stock at latest cost",m.operationalStock],["Main warehouse stock",m.warehouseStockValue],["Salesperson / van stock",m.salespersonStockValue],["Internal stock in transit",m.internalTransitStockValue],["Supplier stock in transit",m.supplierTransitStockValue],["Supplier advances / prepayments",m.supplierAdvanceAsset],["Stock valuation difference",m.stockVariance],["Customer receivables",m.receivables],["Fixed and other assets",m.fixedAssets+m.otherAssets],["TOTAL ASSETS",m.assets],["Supplier / trade payables",m.supplierPayable],["Loans outstanding",m.loanPayable],["Other and tax liabilities",m.otherPayable+m.taxPayable],["Customer deposits",m.customerDeposits],["Customer refunds owed",m.customerRefundPayable],["TOTAL LIABILITIES",m.liabilities],["Owner capital introduced",m.ownerCapital],["Owner drawings",m.ownerDrawings],["Opening / retained equity",m.retainedEquity],["CALCULATED OWNER EQUITY",m.equity],["Net sales",m.sales],["Recorded cost of goods sold",m.cogs],["Gross profit",m.gross],["Recorded expenses incl. finance costs",m.expenses],["Other income",m.otherIncome],["NET RESULT",m.net]];
 const table=rows.map(r=>"<tr><td>"+esc(r[0])+"</td><td>"+cash(r[1])+"</td></tr>").join("");
 const expenseTable=Object.entries(m.expenseBreakdown).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).map(([k,v])=>"<tr><td>"+esc(EXPENSES[k]||k)+"</td><td>"+cash(v)+"</td></tr>").join("");
 const html="<!doctype html><html><head><meta charset=\"utf-8\"><title>Buliamix Contech financial report</title><style>body{font:12px/1.5 Poppins,system-ui;color:#07100E;margin:24px}h1,h2{color:#03241F}h1{margin:0}h2{margin:22px 0 8px;font-size:16px}table{width:100%;border-collapse:collapse}td{padding:8px;border-bottom:1px solid #D9EAE5}td:last-child{text-align:right;font-weight:bold}.note{font-size:10px;color:#68766b;margin-top:20px}@page{size:A4;margin:14mm}</style></head><body><h1>Buliamix Contech</h1><p>FINANCIAL POSITION &amp; BUSINESS HEALTH · "+new Date().toLocaleString("en-NG")+"</p><h2>Management financial summary</h2><table>"+table+"</table><h2>Expense breakdown</h2><table>"+(expenseTable||"<tr><td>No expenses recorded</td><td>NGN 0</td></tr>")+"</table><h2>Cash flow this month</h2><table><tr><td>Cash received</td><td>"+cash(m.cashFlow.in)+"</td></tr><tr><td>Cash paid</td><td>"+cash(m.cashFlow.out)+"</td></tr><tr><td>Net cash movement</td><td>"+cash(m.cashFlow.in-m.cashFlow.out)+"</td></tr></table><h2>Business health indicators</h2><table><tr><td>Working capital</td><td>"+cash(m.working)+"</td></tr><tr><td>Current ratio</td><td>"+(m.currentRatio==null?"—":m.currentRatio.toFixed(2)+"x")+"</td></tr><tr><td>Quick ratio</td><td>"+(m.quickRatio==null?"—":m.quickRatio.toFixed(2)+"x")+"</td></tr><tr><td>Debt / equity</td><td>"+(m.debtEquity==null?"—":m.debtEquity.toFixed(2)+"x")+"</td></tr><tr><td>Cash coverage</td><td>"+(m.cashCover==null?"—":m.cashCover.toFixed(1)+" days")+"</td></tr><tr><td>Stock cover</td><td>"+(m.stockCover==null?"—":m.stockCover.toFixed(1)+" days")+"</td></tr></table><p class=\"note\">Inventory ledger value starts from the opening stock valuation and follows purchases, sales, returns and stock adjustments. Supplier receipts update inventory using moving weighted-average cost. The separate operational valuation uses current quantity multiplied by the recorded average unit cost; differences are flagged for reconciliation. For orders approved after Finance launch, cost of goods sold is captured from the recorded unit cost at the time stock is deducted; the system uses moving weighted-average cost rather than batch-level FIFO. older activity before the opening date is not included in this period. Missing product costs can understate cost of goods sold. Receivables use approved orders and recorded payments. Supplier opening balances are entered manually. This is a management report, not a statutory financial statement.</p></body></html>";
 previewDialog({title:"Buliamix Contech financial report",html,printLabel:"Print / Save PDF"});
}
function exportCsv(){
 const m=metrics(),rows=[["Section","Account","Amount NGN"],["Assets","Cash and cash equivalents",m.cashTotal],["Assets","Verified cash held by salespeople",m.staffCashCustody],["Assets","Inventory at ledger cost",m.stock],["Assets","Current stock at latest cost",m.operationalStock],["Stock by location","Main warehouse",m.warehouseStockValue],["Stock by location","Salesperson / van stock",m.salespersonStockValue],["Stock by location","Internal transfers in transit",m.internalTransitStockValue],["Stock by location","Supplier stock in transit",m.supplierTransitStockValue],["Assets","Supplier advances / prepayments",m.supplierAdvanceAsset],["Reconciliation","Stock valuation difference",m.stockVariance],["Assets","Customer receivables",m.receivables],["Assets","Fixed assets",m.fixedAssets],["Assets","Other assets",m.otherAssets],["Assets","Total assets",m.assets],["Liabilities","Supplier payables",m.supplierPayable],["Liabilities","Loans payable",m.loanPayable],["Liabilities","Other liabilities",m.otherPayable],["Liabilities","Tax payable",m.taxPayable],["Liabilities","Customer deposits",m.customerDeposits],["Liabilities","Customer refunds owed",m.customerRefundPayable],["Liabilities","Total liabilities",m.liabilities],["Equity","Capital introduced",m.ownerCapital],["Equity","Owner drawings",m.ownerDrawings],["Equity","Opening / retained equity",m.retainedEquity],["Equity","Calculated owner equity",m.equity],["Cash flow","Cash received this month",m.cashFlow.in],["Cash flow","Cash paid this month",m.cashFlow.out],["Cash flow","Net cash movement",m.cashFlow.in-m.cashFlow.out],["Business health","Working capital",m.working],["Business health","Current ratio",m.currentRatio??""],["Business health","Quick ratio",m.quickRatio??""],["Business health","Debt / equity",m.debtEquity??""],["Business health","Cash coverage days",m.cashCover??""],["Business health","Stock cover days",m.stockCover??""],["Performance","Net sales",m.sales],["Performance","Recorded cost of goods sold",m.cogs],["Performance","Gross profit",m.gross],["Performance","Recorded expenses",m.expenses],["Performance","Other income",m.otherIncome],["Performance","Net result",m.net]];
 Object.entries(m.expenseBreakdown).forEach(([category,amount])=>rows.push(["Expense breakdown",EXPENSES[category]||category,amount]));
 const csv=rows.map(r=>r.map(v=>'"'+String(v??"").replace(/"/g,'""')+'"').join(",")).join("\r\n");
 const blob=new Blob(["\uFEFF"+csv],{type:"text/csv;charset=utf-8"}),url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="buliamix-financial-position-"+isoToday()+".csv";a.click();URL.revokeObjectURL(url);
}
function stop(){stops.forEach(f=>f());stops=[];started=false;orders=[];inventory=new Map();transactions=[];purchases=[];suppliers=[];opening=null;loaded={orders:false,inventory:false,locations:false,transfers:false,transactions:false,opening:false,purchases:false,suppliers:false};loadError="";locationInventory=new Map();stockTransfers=[];renderPending=false;}
onAuthStateChanged(auth,user=>{if(!user)stop();});
export function initFinance(){
 if(started)return;started=true;
 const panel=$("fn");if(panel&&!focusHandlerBound){panel.addEventListener("focusout",e=>{const from=e.target.closest&&e.target.closest("#fnTxn,#fnOpening"),to=e.relatedTarget;if(from&&(!to||!panel.contains(to))&&renderPending)queueMicrotask(()=>render());},true);focusHandlerBound=true;}
 const watch=(ref,fn,label,key)=>stops.push(onSnapshot(ref,s=>{fn(s);loaded[key]=true;render();},e=>{loadError="Could not load "+label+": "+e.message;const p=$("fn");if(p)p.innerHTML='<div class="card err">'+esc(loadError)+'</div>';}));
 watch(query(collection(db,"orders"),orderBy("createdAt","desc")),s=>{orders=s.docs.map(d=>({id:d.id,...d.data()}));},"orders","orders");
 watch(collection(db,"inventory"),s=>{inventory=new Map(s.docs.map(d=>[d.id,d.data()]));},"inventory","inventory");
 watch(collection(db,"locationInventory"),s=>{locationInventory=new Map(s.docs.map(d=>[d.id,d.data()]));},"salesperson stock","locations");
 watch(collection(db,"stockTransfers"),s=>{stockTransfers=s.docs.map(d=>({id:d.id,...d.data()}));},"stock transfers","transfers");
 watch(query(collection(db,"financeTransactions"),orderBy("effectiveDate","desc")),s=>{transactions=s.docs.map(d=>({id:d.id,...d.data()}));},"financial ledger","transactions");
 watch(doc(db,"financeSettings","openingBalances"),s=>{opening=s.exists()?s.data():null;},"opening balances","opening");
 watch(query(collection(db,"purchases"),orderBy("createdAt","desc")),s=>{purchases=s.docs.map(d=>({id:d.id,...d.data()}));},"purchases","purchases");
 watch(query(collection(db,"suppliers"),orderBy("name")),s=>{suppliers=s.docs.map(d=>({id:d.id,...d.data()}));},"suppliers","suppliers");
}
export function stopFinance(){stop();}
