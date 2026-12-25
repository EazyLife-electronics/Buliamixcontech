// Shared customer and staff order messages. Keep WhatsApp expressive and SMS GSM-friendly.
const money = n => "NGN " + Number(n || 0).toLocaleString("en-NG", {maximumFractionDigits:2});
const moneyWa = n => "₦" + Number(n || 0).toLocaleString("en-NG", {maximumFractionDigits:2});
const LABEL = { new:"Received", confirmed:"Confirmed", dispatched:"Out for delivery", delivered:"Delivered", returned:"Returned", cancelled:"Cancelled" };
const UPDATE = {
  new:"We have received your order and will confirm it shortly.",
  confirmed:"Your order has been confirmed and is being prepared.",
  dispatched:"Your order is out for delivery.",
  delivered:"Your order has been marked as delivered. Thank you for shopping with us.",
  returned:"Your order has been marked as returned. Please contact us if you need assistance.",
  cancelled:"Your order has been cancelled. Please contact us if you need help."
};

export const siteBase = () => location.origin + location.pathname.replace(/(index|admin|staff)\.html$/, "");
export const trackLink = code => siteBase() + "?track=" + encodeURIComponent(code);

// 08031234567 / +2348031234567 / 8031234567 -> 2348031234567
export function intlPhone(p) {
  let d = String(p || "").replace(/\D/g, "");
  if (d.startsWith("0")) d = "234" + d.slice(1);
  else if (d.length === 10) d = "234" + d;
  return d;
}

const itemLine = i => {
  const qty = Number(i.qty || 0);
  const total = i.lineTotal == null ? qty * (Number(i.price) || 0) : Number(i.lineTotal) || 0;
  const detail = i.breakdown ? " (" + i.breakdown + ")" : (i.unit ? " " + i.unit : "");
  return "• " + qty + " × " + (i.name || "Item") + detail + " — " + moneyWa(total);
};

// WhatsApp supports bold labels, line breaks and a full itemized order summary.
export function whatsappText(o = {}) {
  const code = o.trackingCode || o.id || "Order";
  const status = LABEL[o.status] || "Update";
  const lines = (o.items || []).map(itemLine);
  const paidKnown = o.paymentTotal != null;
  const paid = Math.max(0, Number(o.paymentTotal) || 0);
  const balance = o.paymentBalance == null ? Math.max(0, Number(o.total || 0) - paid) : Math.max(0, Number(o.paymentBalance) || 0);
  const payment = paidKnown ? "\n*Payment received:* " + moneyWa(paid) + "\n*Balance:* " + moneyWa(balance) : "";
  const shop = o.clientShopName ? "\n*Shop:* " + o.clientShopName : "";
  const seller = o.salesmanName ? "\n*Attended by:* " + o.salesmanName : "";
  const delivery = o.deliveryName ? "\n*Delivery:* " + o.deliveryName : "";
  const note = o.deliveryNote ? "\n*Delivery note:* " + o.deliveryNote : "";
  const itemBlock = lines.length ? "\n\n*Items*\n" + lines.join("\n") : "";
  return "*Buliamix Contech | " + status + "*\nHello " + (o.name || "there") + ",\n" +
    (UPDATE[o.status] || "Here is an update on your order.") +
    "\n\n*Order:* " + code + "\n*Status:* " + status +
    itemBlock + "\n\n*Order total:* " + moneyWa(o.total) + payment +
    shop + seller + delivery + note +
    "\n\nTrack your order: " + trackLink(code) +
    "\n\nThank you for choosing Buliamix Contech.";
}

// SMS uses GSM-safe ASCII and compact wording. It is allowed to span multiple SMS
// segments when the tracking URL or essential details make a single segment impractical.
export function smsText(o = {}) {
  const code = o.trackingCode || o.id || "order";
  const status = ({new:"NEW",confirmed:"CONFIRMED",dispatched:"ON WAY",delivered:"DELIVERED",returned:"RETURNED",cancelled:"CANCELLED"}[o.status] || "UPDATE");
  const count = (o.items || []).length;
  const paidKnown = o.paymentTotal != null;
  const paid = Math.max(0, Number(o.paymentTotal) || 0);
  const balance = o.paymentBalance == null ? Math.max(0, Number(o.total || 0) - paid) : Math.max(0, Number(o.paymentBalance) || 0);
  const payment = paidKnown ? (paid > 0 ? "; paid " + Math.round(paid).toLocaleString("en-NG") : "") + (balance > 0 ? "; due " + Math.round(balance).toLocaleString("en-NG") : "") : "";
  const raw = "BULIAMIX " + code + " " + status + "; " + count + " item" + (count === 1 ? "" : "s") +
    "; NGN" + Math.round(Number(o.total) || 0).toLocaleString("en-NG") + payment +
    ". Track " + trackLink(code);
  return raw.normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[’‘]/g, "'").replace(/[–—]/g, "-").replace(/[^\x20-\x7E]/g, "");
}

export const whatsappUrl = (phone, text) => "https://wa.me/" + intlPhone(phone) + "?text=" + encodeURIComponent(text);
export function smsUrl(phone, text) {
  const sep = /iPhone|iPad|iPod/i.test(navigator.userAgent) ? "&" : "?";
  return "sms:+" + intlPhone(phone) + sep + "body=" + encodeURIComponent(text);
}
