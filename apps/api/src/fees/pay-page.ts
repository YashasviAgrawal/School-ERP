import { randomBytes } from "node:crypto";
import { rupees } from "@erp/contracts";

/**
 * The page a parent pays on. The app opens it in the browser; it shows what
 * is being paid for, then either the school's Razorpay checkout or, on
 * development servers, the test gateway's two buttons. Plain HTML with one
 * small script, so it loads fast on any phone.
 */

export type PayPageData = {
  school: { name: string; color: string; logoUrl: string | null };
  student: { name: string; section: string | null };
  payer: { name: string; phone: string | null };
  amount: number;
  lines: { instalment: string; head: string; amount: number }[];
  provider: "test" | "razorpay";
  status: "created" | "paid" | "failed" | "expired";
  error: string | null;
  receipt: string | null;
  keyId: string | null;
  providerOrderId: string | null;
  /** this page, the confirm and test addresses (same origin) */
  self: string;
  confirm: string;
  test: string;
  /** where "Back to the app" goes, when the app said */
  back: string | null;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const json = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c");
const HEX = /^#[0-9a-f]{6}$/i;

const STYLE = `
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,"Noto Sans",sans-serif;background:#f4f5f8;color:#111827;line-height:1.45}
.wrap{max-width:440px;margin:0 auto;padding:20px 16px 40px}
.brand{display:flex;align-items:center;gap:12px;margin:4px 4px 18px}
.brand img{width:44px;height:44px;border-radius:12px;object-fit:contain;background:#fff;border:1px solid #e5e7eb}
.mark{width:44px;height:44px;border-radius:12px;display:grid;place-items:center;color:#fff;font-weight:700;font-size:18px}
.brand b{display:block;font-size:16px}.brand span{font-size:13px;color:#6b7280}
.card{background:#fff;border-radius:20px;box-shadow:0 1px 2px rgba(16,24,40,.06),0 8px 24px rgba(16,24,40,.06);padding:20px}
.who{font-size:13px;color:#6b7280}.who b{color:#111827;font-size:15px;display:block}
.amount{font-size:34px;font-weight:700;letter-spacing:-.02em;margin:14px 0 4px}
.lines{margin:14px 0 0;padding:12px 0 0;border-top:1px dashed #e5e7eb;font-size:14px}
.line{display:flex;justify-content:space-between;gap:12px;padding:4px 0}.line span:first-child{color:#4b5563}
.btn{display:block;width:100%;border:0;border-radius:14px;padding:15px 18px;font-size:16px;font-weight:600;color:#fff;cursor:pointer;margin-top:18px;text-align:center;text-decoration:none}
.btn.ghost{background:#fff;color:#374151;border:1px solid #d1d5db;margin-top:10px;font-weight:500}
.btn[disabled]{opacity:.6}
.note{font-size:12.5px;color:#6b7280;margin-top:14px;text-align:center}
.test{background:#fef3c7;color:#92400e;border-radius:12px;padding:10px 12px;font-size:13px;margin-bottom:14px}
.state{text-align:center;padding:8px 4px}.state h1{font-size:21px;margin:12px 0 6px}.state p{margin:0;color:#4b5563;font-size:14.5px}
.icon{width:64px;height:64px;border-radius:50%;display:grid;place-items:center;margin:4px auto 0;font-size:30px;font-weight:700}
.ok{background:#dcfce7;color:#15803d}.bad{background:#fee2e2;color:#b91c1c}.wait{background:#e5e7eb;color:#374151}
.nb{white-space:nowrap}
.msg{display:none;margin-top:12px;font-size:14px;color:#b91c1c;text-align:center}
`;

function shell(d: Pick<PayPageData, "school">, body: string, nonce: string, script = "") {
  const color = HEX.test(d.school.color) ? d.school.color : "#4338ca";
  const initial = esc(d.school.name.trim().charAt(0).toUpperCase() || "S");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Fee payment · ${esc(d.school.name)}</title>
<style nonce="${nonce}">${STYLE}.btn{background:${color}}.mark{background:${color}}</style></head><body><div class="wrap">
<div class="brand">${d.school.logoUrl ? `<img src="${esc(d.school.logoUrl)}" alt="">` : `<div class="mark">${initial}</div>`}<div><b>${esc(d.school.name)}</b><span>Fee payment</span></div></div>
${body}</div>${script}</body></html>`;
}

/** The Content-Security-Policy for a page: only its own script (by nonce) and Razorpay's checkout. */
export function payCsp(nonce: string) {
  return [
    "default-src 'none'",
    "img-src 'self' data: https:",
    // no nonce here: with one, browsers ignore 'unsafe-inline', which Razorpay's checkout needs
    "style-src 'self' 'unsafe-inline'",
    `script-src 'nonce-${nonce}' https://checkout.razorpay.com`,
    "frame-src https://api.razorpay.com https://checkout.razorpay.com",
    "connect-src 'self' https://api.razorpay.com https://lumberjack.razorpay.com",
    "form-action 'self'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export const newNonce = () => randomBytes(16).toString("base64");

function backButton(back: string | null) {
  return back ? `<a class="btn" href="${esc(back)}">Back to the app</a>` : `<p class="note">You can close this page and go back to the app.</p>`;
}

/** A page with only a message (an expired or broken link). */
export function messagePage(school: PayPageData["school"] | null, title: string, text: string, nonce: string) {
  return shell(
    { school: school ?? { name: "School fees", color: "#4338ca", logoUrl: null } },
    `<div class="card state"><div class="icon wait">!</div><h1>${esc(title)}</h1><p>${esc(text)}</p></div>`,
    nonce,
  );
}

export function payPage(d: PayPageData, nonce: string) {
  const who = `<div class="who">Fees for<b>${esc(d.student.name)}</b>${d.student.section ? esc(d.student.section) : ""}</div>`;
  const lines = `<div class="lines">${d.lines.map((l) => `<div class="line"><span>${esc(l.instalment)} · ${esc(l.head)}</span><span>${esc(rupees(l.amount))}</span></div>`).join("")}</div>`;

  if (d.status === "paid")
    return shell(
      d,
      `<div class="card state"><div class="icon ok">&#10003;</div><h1>Payment received</h1><p>${esc(rupees(d.amount))} for ${esc(d.student.name)}.${d.receipt ? ` Receipt <span class="nb">${esc(d.receipt)}</span>.` : ""}</p><p style="margin-top:6px">The receipt is in the app under Fees.</p>${backButton(d.back)}</div>`,
      nonce,
    );
  if (d.status === "expired")
    return shell(
      d,
      `<div class="card state"><div class="icon wait">!</div><h1>This payment has expired</h1><p>No money was taken. Start again from Fees in the app.</p>${backButton(d.back)}</div>`,
      nonce,
    );
  if (d.status === "failed" && d.provider === "test")
    return shell(
      d,
      `<div class="card state"><div class="icon bad">&#10005;</div><h1>The payment didn&#39;t go through</h1><p>${esc(d.error ?? "No money was taken.")} Start again from Fees in the app.</p>${backButton(d.back)}</div>`,
      nonce,
    );

  const pay = `Pay ${esc(rupees(d.amount))}`;
  if (d.provider === "test")
    return shell(
      d,
      `<div class="card"><div class="test">Test payment: no real money moves. The school hasn&#39;t set up its gateway yet.</div>${who}<div class="amount">${esc(rupees(d.amount))}</div>${lines}
<form method="post" action="${esc(d.test)}"><input type="hidden" name="outcome" value="success"><button class="btn" type="submit">${pay}</button></form>
<form method="post" action="${esc(d.test)}"><input type="hidden" name="outcome" value="fail"><button class="btn ghost" type="submit">Decline (test)</button></form></div>`,
      nonce,
    );

  const data = {
    key: d.keyId,
    orderId: d.providerOrderId,
    amount: d.amount * 100,
    school: d.school.name,
    description: `Fees for ${d.student.name}`,
    payer: d.payer.name,
    phone: d.payer.phone,
    color: HEX.test(d.school.color) ? d.school.color : "#4338ca",
    confirm: d.confirm,
    self: d.self,
  };
  const script = `<script type="application/json" id="pay-data">${json(data)}</script>
<script nonce="${nonce}" src="https://checkout.razorpay.com/v1/checkout.js"></script>
<script nonce="${nonce}">(function(){var d=JSON.parse(document.getElementById('pay-data').textContent);var b=document.getElementById('pay');var m=document.getElementById('msg');
function say(t){m.textContent=t;m.style.display='block'}
b.addEventListener('click',function(){if(!window.Razorpay){say('The payment window could not load. Check the internet connection and try again.');return}
var r=new Razorpay({key:d.key,order_id:d.orderId,amount:d.amount,currency:'INR',name:d.school,description:d.description,prefill:{name:d.payer,contact:d.phone||''},theme:{color:d.color},
handler:function(x){b.disabled=true;b.textContent='Confirming…';fetch(d.confirm,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(x)}).then(function(){location.replace(d.self)},function(){location.replace(d.self)})}});
r.on('payment.failed',function(x){say((x&&x.error&&x.error.description)||'The payment did not go through. No money was taken.')});r.open()})})();</script>`;
  return shell(
    d,
    `<div class="card">${who}<div class="amount">${esc(rupees(d.amount))}</div>${lines}
<button class="btn" id="pay" type="button">${pay}</button><div class="msg" id="msg"></div>
<p class="note">Paid straight to ${esc(d.school.name)} through Razorpay: UPI, cards and net banking.</p></div>`,
    nonce,
    script,
  );
}
