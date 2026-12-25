import { db } from "./auth.js";
import { doc, getDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { initTheme, mountSwitch } from "./theme.js?v=20261221e";
const ref=doc(db,"siteSettings","theme");
const readTheme=async()=>{const s=await getDoc(ref);return s.exists()?s.data():null;};
const path=location.pathname.toLowerCase();
const surface=path.includes("admin")?"admin":path.includes("staff")?"staff":"shop";
const ctl=initTheme({
  surface,
  getSettings:readTheme,
  onActiveChange:eventId=>{
    try { window.BuliamixLauncher?.setSeasonalIcon?.(eventId || ""); } catch (_) {}
  }
});

// Keep only the appearance control at the end of its existing action group.
// Leave the page header, storefront search field, and other controls at their
// native responsive sizing and wrapping behaviour.
const style=document.createElement("style");
style.textContent=`
#buliamixThemeSwitch{order:999!important;flex:0 0 auto!important;margin-left:4px!important}
`;
document.head.appendChild(style);

const host=document.createElement("div");host.id="buliamixThemeSwitch";
host.style.cssText="position:relative;z-index:40;flex:0 0 auto;display:flex;align-items:center;margin-left:4px;order:999";
const target=surface==="shop"?(document.querySelector("header .bar")||document.querySelector("header")):surface==="staff"?(document.querySelector(".top .acts")||document.querySelector(".top")):(document.querySelector(".top > div")||document.querySelector(".top"));
if(target){target.appendChild(host);mountSwitch(host);}else{document.body.prepend(host);mountSwitch(host);}
let first=true;onSnapshot(ref,s=>{if(!first)ctl?.refresh(s.exists()?s.data():null);first=false;},()=>{});
