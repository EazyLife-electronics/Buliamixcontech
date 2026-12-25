/* ÀtẹMart business catalogue exports.
 * Browser-side exports use public selling prices only. Never export inventory/cost/payment data.
 */
const money = n => Number(n || 0).toLocaleString("en-NG", {maximumFractionDigits:2});
const tiersOf = p => (Array.isArray(p.tiers) ? p.tiers : []).slice().sort((a,b)=>Number(a.min)-Number(b.min));
const imageOf = p => (Array.isArray(p.images) && p.images[0]) || p.imageUrl || "";
const plainText = s => String(s ?? "").replace(/\p{Extended_Pictographic}/gu,"").replace(/[\uFE0E\uFE0F\u200D]/g,"").trim();

export function catalogueRows(products) {
  const rows=[];
  for (const p of products || []) {
    for (const t of tiersOf(p)) rows.push({
      Product: plainText(p.name),
      Category: plainText(p.category),
      Unit: plainText(p.unit),
      "Minimum quantity": Number(t.min)||1,
      "Selling price (NGN)": Number(t.price)||0,
      "Pricing basis": p.pricingMode === "pack" ? "Pack price" : "Unit price",
      Availability: p.inStock === false ? "Currently unavailable" : "Available"
    });
  }
  return rows;
}
export async function exportCatalogueExcel(products) {
  const XLSX=await import("https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs");
  const rows=catalogueRows(products);
  const ws=XLSX.utils.json_to_sheet(rows, {header:["Product","Category","Unit","Minimum quantity","Selling price (NGN)","Pricing basis","Availability"]});
  ws["!cols"]=[{wch:34},{wch:22},{wch:16},{wch:18},{wch:23},{wch:18},{wch:24}];
  const wb=XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb,ws,"Price List");
  XLSX.writeFile(wb,"atemart-business-price-list.xlsx");
}
function loadImage(url) {
  return new Promise(resolve=>{
    if(!url || !/^https:\/\//i.test(url)) return resolve(null);
    const img=new Image(); img.crossOrigin="anonymous";
    img.onload=()=>{
      try {
        const c=document.createElement("canvas"); c.width=160; c.height=160;
        const ctx=c.getContext("2d"); ctx.fillStyle="#ffffff";ctx.fillRect(0,0,160,160);
        const scale=Math.min(144/img.width,144/img.height),w=img.width*scale,h=img.height*scale;
        ctx.drawImage(img,(160-w)/2,(160-h)/2,w,h);
        resolve(c.toDataURL("image/jpeg",0.82));
      } catch (_) { resolve(null); }
    };
    img.onerror=()=>resolve(null); img.src=url;
  });
}
function emojiImage(emoji) {
  try {
    const c=document.createElement("canvas");c.width=160;c.height=160;
    const x=c.getContext("2d");x.fillStyle="#f0f5ed";x.fillRect(0,0,160,160);
    x.textAlign="center";x.textBaseline="middle";x.font="88px sans-serif";x.fillStyle="#064b29";
    x.fillText(String(emoji||"🛒"),80,84);
    return c.toDataURL("image/png");
  } catch (_) { return null; }
}
export async function exportCataloguePdf(products) {
  const {jsPDF}=await import("https://cdn.jsdelivr.net/npm/jspdf@2.5.2/+esm");
  const pdf=new jsPDF({orientation:"portrait",unit:"mm",format:"a4"});
  const W=210,left=12,right=198,content=186;
  const now=new Date().toLocaleDateString("en-NG",{year:"numeric",month:"long",day:"numeric"});
  const brandCanvas=document.createElement("canvas");brandCanvas.width=520;brandCanvas.height=100;
  const brandCtx=brandCanvas.getContext("2d");brandCtx.fillStyle="#ffffff";brandCtx.font="bold 72px sans-serif";brandCtx.textBaseline="middle";brandCtx.fillText("ÀtẹMart",4,52);
  let y=0;
  const pageHeader=()=>{
    pdf.setFillColor(6,75,41);pdf.rect(0,0,W,33,"F");
    pdf.addImage(brandCanvas.toDataURL("image/png"),"PNG",left,5,43,9);
    pdf.setTextColor(255,255,255);pdf.setFont("helvetica","bold");pdf.setFontSize(10);pdf.text("WHOLESALE BUSINESS PRICE LIST",left,23);
    pdf.setFont("helvetica","normal");pdf.setFontSize(8);pdf.text("Prepared "+now,right,23,{align:"right"});
    pdf.setTextColor(65,78,68);pdf.setFontSize(8);pdf.text("Wholesale supply for retailers, restaurants, institutions and bulk buyers.",left,41);
    y=48;
    pdf.setFillColor(235,242,233);pdf.roundedRect(left,y,content,9,1,1,"F");
    pdf.setTextColor(6,75,41);pdf.setFont("helvetica","bold");pdf.setFontSize(7.5);
    pdf.text("PRODUCT",left+29,y+6);pdf.text("WHOLESALE PRICING",110,y+6);pdf.text("STATUS",right-1,y+6,{align:"right"});
    y+=12;
  };
  const sorted=(products||[]).slice().sort((a,b)=>String(a.category||"").localeCompare(String(b.category||""))||String(a.name||"").localeCompare(String(b.name||"")));
  pageHeader();
  for(const p of sorted){
    const name=String(p.name||"Unnamed product");
    const meta=[p.category,p.unit].filter(Boolean).join(" · ")||"";
    const prices=tiersOf(p).map(t=>String(Number(t.min)||1)+"+   NGN "+money(t.price)).join("\n")||"Contact for price";
    pdf.setFont("helvetica","bold");pdf.setFontSize(9);
    const nameLines=pdf.splitTextToSize(plainText(name),64);
    pdf.setFont("helvetica","normal");pdf.setFontSize(7.2);
    const metaLines=pdf.splitTextToSize(plainText(meta),64);
    pdf.setFont("helvetica","normal");pdf.setFontSize(8);
    const priceLines=pdf.splitTextToSize(prices,57);
    const status=p.inStock===false?"Check availability":"Available";
    const h=Math.max(29,Math.max(nameLines.length*4.4+metaLines.length*3.4+9,priceLines.length*4.2+9));
    if(y+h>281){pdf.addPage();pageHeader();}
    pdf.setDrawColor(224,231,222);pdf.setLineWidth(.25);pdf.line(left,y+h,right,y+h);
    const img=await loadImage(imageOf(p))||emojiImage(p.emoji||"🛒");
    if(img)pdf.addImage(img,img.startsWith("data:image/png")?"PNG":"JPEG",left+1,y+2,23,23,undefined,"FAST");
    pdf.setTextColor(27,40,30);pdf.setFont("helvetica","bold");pdf.setFontSize(9);pdf.text(nameLines,40,y+7);
    pdf.setTextColor(100,112,102);pdf.setFont("helvetica","normal");pdf.setFontSize(7.2);
    if(metaLines.length)pdf.text(metaLines,40,y+7+nameLines.length*4.2);
    pdf.setTextColor(30,45,34);pdf.setFont("helvetica","normal");pdf.setFontSize(8);
    pdf.text(priceLines,110,y+7);
    pdf.setFont("helvetica","bold");pdf.setFontSize(7);
    if(p.inStock===false)pdf.setTextColor(154,74,0);else pdf.setTextColor(6,105,48);
    const statusLines=pdf.splitTextToSize(status,25);pdf.text(statusLines,right-1,y+7,{align:"right"});
    y+=h;
  }
  const pages=pdf.getNumberOfPages();
  for(let i=1;i<=pages;i++){pdf.setPage(i);pdf.setFont("helvetica","normal");pdf.setFontSize(7);pdf.setTextColor(110,120,110);pdf.text("ÀtẹMart · Shop Smart. Live Better.",left,290);pdf.text("Page "+i+" of "+pages,right,290,{align:"right"});}
  pdf.save("atemart-business-catalogue.pdf");
}
export function setupCatalogueExports({products,getProducts,idsPrefix=""}) {
  const pdf=document.getElementById(idsPrefix+"CataloguePdf");
  const excel=document.getElementById(idsPrefix+"CatalogueExcel");
  const status=document.getElementById(idsPrefix+"CatalogueStatus");
  const data=()=>typeof getProducts==="function"?getProducts():(products||[]);
  if(pdf) pdf.onclick=async()=>{
    pdf.disabled=true;if(status)status.textContent="Preparing branded PDF catalogue…";
    try{const list=data();if(!list.length)throw new Error("There are no products to export yet.");await exportCataloguePdf(list);if(status)status.textContent=list.length+" products included in the PDF.";}
    catch(e){if(status)status.textContent=e.message||"PDF export failed. Check your connection and try again.";}
    finally{pdf.disabled=false;}
  };
  if(excel) excel.onclick=async()=>{
    excel.disabled=true;if(status)status.textContent="Preparing clean Excel price list…";
    try{const list=data();if(!list.length)throw new Error("There are no products to export yet.");await exportCatalogueExcel(list);if(status)status.textContent=list.length+" products included in the Excel price list.";}
    catch(e){if(status)status.textContent=e.message||"Excel export failed. Check your connection and try again.";}
    finally{excel.disabled=false;}
  };
}
