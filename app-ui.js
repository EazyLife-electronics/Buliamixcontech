// Buliamix app UI. It drives the page's existing controls; order logic is untouched.
(() => {
  const $ = id => document.getElementById(id);
  const PATHS = {
    home: "M3 11l9-8 9 8M5 10v10h14V10",
    cats: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
    cart: "M3 4h3l2 11h10l2-8H7M9 20h.01M17 20h.01",
    track: "M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6",
    account: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c1-4 4-6 8-6s7 2 8 6",
    bell: "M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4",
    laptop: "M5 5h14v10H5zM2 19h20",
    phone: "M7 2h10v20H7zM11 18h2",
    audio: "M4 14v-2a8 8 0 0 1 16 0v2M4 14h4v6H4zM16 14h4v6h-4z",
    power: "M13 2L4 14h7l-1 8 9-12h-7z",
    tag: "M3 3h8l10 10-8 8L3 11zM7.5 7.5h.01"
  };
  const icon = k => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[k]}"/></svg>`;
  const iconFor = name => {
    const n = name.toLowerCase();
    if (n === "all") return "cats";
    if (/laptop|computer|desktop/.test(n)) return "laptop";
    if (/phone|tablet/.test(n)) return "phone";
    if (/audio|head|ear|speaker/.test(n)) return "audio";
    if (/charg|power|batter|cable/.test(n)) return "power";
    return "tag";
  };

  const main = document.querySelector("main");
  main.insertAdjacentHTML("beforebegin", `<section id="home">
<div class="cats"></div>
<div id="banner"><div><h2>Shop Buliamix</h2><p>We Sell. We Repair. We Swap.</p><button type="button" data-go="cats">Shop now</button></div>${icon("laptop")}</div>
<div id="perks"><div><b>Sales</b>Laptops &amp; phones</div><div><b>Repairs</b>Device support</div><div><b>Swap</b>Ask us</div></div>
<div id="repairCard"><h3>Need a laptop or phone repaired?</h3><p>Tell us what is wrong with your device and request a repair assessment.</p><button type="button" id="repairOpen">Request a repair</button></div>
<div class="sec"><span>Browse products</span><button type="button" data-go="shop">View all</button></div><div id="recommended" class="grid"></div>
</section>
<section id="catview"><h3 class="title">Categories</h3><div class="cats"></div></section>`);

  document.querySelector("header .bar").insertAdjacentHTML("beforeend",
    `<button type="button" id="bell" data-go="track" aria-label="Track my order">${icon("bell")}</button>`);

  const nav = document.createElement("nav");
  nav.id = "tabs";
  nav.setAttribute("aria-label", "Main");
  nav.innerHTML = [["home", "Home"], ["cats", "Categories"], ["track", "Track order"], ["cart", "Cart"], ["account", "Account"]]
    .map(([id, label]) => `<button type="button" data-go="${id}">${icon(id)}<span>${label}</span>${id === "cart" ? "<em hidden></em>" : ""}</button>`).join("");
  document.body.appendChild(nav);

  const repair = document.createElement("dialog");
  repair.id = "repairDlg";
  repair.setAttribute("aria-labelledby","repairTitle");
  repair.innerHTML = `<form id="repairForm"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><h2 id="repairTitle">Request a repair</h2><button type="button" id="repairClose" aria-label="Close" style="border:0;background:none;color:inherit;font-size:24px">×</button></div><p class="mut">Share a few details so our team can understand the issue before you bring in the device.</p><label>Device type<select name="device" required><option value="">Choose device</option><option>Laptop</option><option>Desktop computer</option><option>Phone</option><option>Tablet</option><option>Other device</option></select></label><label>Brand and model<input name="model" maxlength="100" placeholder="e.g. HP EliteBook 840 G5" required></label><label>What is wrong with it?<textarea name="issue" rows="4" maxlength="1000" placeholder="Describe the fault, symptoms or repair needed" required></textarea></label><label>Your name<input name="name" maxlength="100" autocomplete="name" placeholder="Your name"></label><label>Phone number<input name="phone" maxlength="30" inputmode="tel" autocomplete="tel" placeholder="Your phone number"></label><p id="repairMsg" class="mut" role="status"></p><div class="repair-actions"><button type="button" class="cancel" id="repairCancel">Cancel</button><button type="submit">Continue on WhatsApp</button></div></form>`;
  document.body.appendChild(repair);
  const closeRepair=()=>repair.close();
  $("repairOpen").addEventListener("click",()=>{repair.showModal();});
  $("repairClose").addEventListener("click",closeRepair); $("repairCancel").addEventListener("click",closeRepair);
  $("repairForm").addEventListener("submit",e=>{
    e.preventDefault(); const f=new FormData(e.currentTarget), number=(document.documentElement.dataset.whatsapp||"").replace(/\D/g,"");
    if(!number || number.length<10){$("repairMsg").textContent="Repair enquiries are not connected yet. Please contact Buliamix Contech through the business contact details once they are published.";return;}
    const message=["Hello Buliamix Contech, I would like to request a repair assessment.","Device: "+f.get("device"),"Brand/model: "+f.get("model"),"Issue: "+f.get("issue"),"Name: "+(f.get("name")||"Not provided"),"Phone: "+(f.get("phone")||"Not provided")].join("\n");
    window.open("https://wa.me/"+number+"?text="+encodeURIComponent(message),"_blank","noopener"); closeRepair();
  });

  const recommended = $("recommended");
  const syncRecommended = () => { if (!recommended) return; recommended.replaceChildren(...[...$("grid").querySelectorAll("article.p")].slice(0,4).map(card=>card.cloneNode(true))); };
  new MutationObserver(syncRecommended).observe($("grid"),{childList:true,subtree:true});
  syncRecommended();

  const show = view => {
    if (document.body.dataset.view === view) return;
    document.body.dataset.view = view;
    nav.querySelectorAll("button").forEach(b =>
      b.dataset.go === view ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"));
    scrollTo(0, 0);
  };
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-go]");
    if (!b) return;
    const id = b.dataset.go;
    if (id === "cart") document.dispatchEvent(new CustomEvent("buliamix:open-cart"));
    else if (id === "account") document.dispatchEvent(new CustomEvent("buliamix:open-account"));
    else show(id);
  });
  $("q").addEventListener("focus", () => show("shop"));

  const chips = $("chips");
  const buildCats = () => document.querySelectorAll(".cats").forEach(box => {
    box.textContent = "";
    chips.querySelectorAll(".chip").forEach(chip => {
      const name = chip.dataset.c;
      const b = document.createElement("button");
      b.type = "button";
      b.innerHTML = icon(iconFor(name)) + "<span></span>";
      b.querySelector("span").textContent = name;
      b.onclick = () => {
        [...chips.querySelectorAll(".chip")].find(c => c.dataset.c === name)?.click();
        show("shop");
      };
      box.appendChild(b);
    });
  });
  new MutationObserver(buildCats).observe(chips, { childList: true });
  buildCats();

  const badge = nav.querySelector("em");
  const sync = () => { const n = $("n").textContent.trim(); badge.textContent = n; badge.hidden = n === "0" || !n; };
  new MutationObserver(sync).observe($("n"), { childList: true, characterData: true, subtree: true });
  sync();

  new MutationObserver(() => show("track")).observe($("tr"), { childList: true });
  const fromHash = () => { if (location.hash === "#track") show("track"); if (location.hash === "#shop") show("shop"); };
  addEventListener("hashchange", fromHash);
  show("home");
  fromHash();
})();
