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
<div class="sec"><span>Recommended for you</span><button type="button" data-go="shop">View all</button></div>
</section>
<section id="catview"><h3 class="title">Categories</h3><div class="cats"></div></section>`);

  document.querySelector("header .bar").insertAdjacentHTML("beforeend",
    `<button type="button" id="bell" data-go="track" aria-label="Track my order">${icon("bell")}</button>`);

  const nav = document.createElement("nav");
  nav.id = "tabs";
  nav.setAttribute("aria-label", "Main");
  nav.innerHTML = [["home", "Home"], ["cats", "Categories"], ["track", "Orders"], ["cart", "Cart"], ["account", "Account"]]
    .map(([id, label]) => `<button type="button" data-go="${id}">${icon(id)}<span>${label}</span>${id === "cart" ? "<em hidden></em>" : ""}</button>`).join("");
  document.body.appendChild(nav);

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
    if (id === "cart") $("open").click();
    else if (id === "account") $("acct").click();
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
