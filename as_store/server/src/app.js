import express from "express";
import cors from "cors";
import multer from "multer";
import path from "node:path";
import fs from "node:fs";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { query, withTransaction } from "./db.js";
import { login, requireAuth, optionalAuth } from "./auth.js";
import {
  normalizeMobile,
  normalizeEmail,
  signCustomerToken,
  signOrderToken,
  verifyOrderToken,
  requireCustomer,
  optionalCustomer,
} from "./customerAuth.js";
import {
  generateOtp,
  hashOtp,
  otpDevEcho,
  isReviewIdentifier,
  reviewCodeMatches,
  reviewAttemptsExhausted,
  noteReviewFailure,
  clearReviewFailures,
  OTP_TTL_MINUTES,
  OTP_MAX_ATTEMPTS,
  OTP_REQUEST_CAP,
} from "./otp.js";
import {
  sendOrderEmails,
  sendOrderStatusEmail,
  sendContactEmail,
  sendOtpEmail,
} from "./mailer.js";
import {
  sendOtpWhatsApp,
  whatsappOtpEnabled,
  whatsappRouter,
} from "./whatsapp.js";
import { beginGoogleAuth, finishGoogleAuth, googleEnabled } from "./google.js";
import {
  appleEnabled,
  appleWebEnabled,
  appleRefreshToken,
  beginAppleWebAuth,
  finishAppleWebAuth,
  revokeAppleToken,
  verifyAppleIdentityToken,
} from "./apple.js";
import { scraperRouter } from "./scraper.js";
import { christmasJson, christmasValue } from "./christmas.js";
import {
  whishEnabled,
  createPayment as whishCreatePayment,
  getCollectStatus as whishStatus,
} from "./whish.js";
import { notificationsRouter } from "./notifications/router.js";
import { emitEvent } from "./notifications/service.js";
import {
  spinRouter,
  redeemVoucher,
  attachVoucherToOrder,
  releaseVoucher,
  VoucherError,
} from "./spin.js";
import {
  walletRouter,
  syncOrderWalletSafe,
  spendFromWallet,
  attachWalletSpend,
  releaseWalletSpend,
  refundOrderWalletSafe,
  WalletError,
} from "./wallet.js";
import {
  licenseRenewalRouter,
  licenseRenewalEnabled,
  isRenewalCode,
  resolveRenewal,
  renewalRefusal,
  queueLicenseRenewal,
  licenseRenewalJson,
} from "./licenseRenewal.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = path.resolve(
  process.env.UPLOAD_DIR || path.join(__dirname, "..", "uploads"),
);
const PUBLIC_URL = (process.env.PUBLIC_URL || "http://localhost:8081").replace(
  /\/$/,
  "",
);
const STORE_URL = (process.env.STORE_URL || "http://localhost:5180").replace(
  /\/$/,
  "",
);
const PUBLIC_API_URL = (process.env.PUBLIC_API_URL || PUBLIC_URL).replace(
  /\/$/,
  "",
);
const STORE_PUBLIC_URL = (process.env.STORE_PUBLIC_URL || STORE_URL).replace(
  /\/$/,
  "",
);
const APP_RETURN_SCHEMES = (
  process.env.APP_RETURN_SCHEMES || "ascompany"
)
  .split(",")
  .map((s) => s.trim().toLowerCase().replace(/:$/, ""))
  .filter(Boolean);

const isPublicHttpsUrl = (value) => {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !["localhost", "127.0.0.1", "0.0.0.0", "::1"].includes(
        url.hostname.toLowerCase(),
      )
    );
  } catch {
    return false;
  }
};

// Whish rejects non-public callback/redirect URLs. Credentials alone are not
// enough to expose a working payment method to either storefront.
const whishPaymentReady = () =>
  whishEnabled() &&
  isPublicHttpsUrl(PUBLIC_API_URL) &&
  isPublicHttpsUrl(STORE_PUBLIC_URL);

function appReturnUrl(url) {
  if (!url) return "";
  try {
    const u = new URL(String(url));
    const scheme = u.protocol.replace(/:$/, "").toLowerCase();
    return APP_RETURN_SCHEMES.includes(scheme)
      ? u.toString().replace(/\/$/, "")
      : "";
  } catch {
    return "";
  }
}

const MOBILE_AUTH_CODE_TTL_SECONDS = 120;
const mobileAuthCodeHash = (value) =>
  crypto.createHash("sha256").update(String(value)).digest("hex");

async function issueMobileAuthCode(customerId, nextPath) {
  const code = crypto.randomBytes(32).toString("base64url");
  await query(
    `INSERT INTO mobile_auth_codes (code_hash, customer_id, next_path, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4))`,
    [
      mobileAuthCodeHash(code),
      customerId,
      nextPath || "/",
      MOBILE_AUTH_CODE_TTL_SECONDS,
    ],
  );
  // Opportunistic bounded cleanup; no scheduled job is required.
  await query(
    `DELETE FROM mobile_auth_codes
     WHERE expires_at < now() - interval '1 day' OR used_at < now() - interval '1 day'`,
  ).catch(() => {});
  return code;
}

async function consumeMobileAuthCode(code) {
  if (!code || String(code).length > 256) return null;
  return withTransaction(async (client) => {
    const { rows: claimed } = await client.query(
      `UPDATE mobile_auth_codes
       SET used_at = now()
       WHERE code_hash = $1 AND used_at IS NULL AND expires_at > now()
       RETURNING customer_id, next_path`,
      [mobileAuthCodeHash(code)],
    );
    if (!claimed[0]) return null;
    const { rows } = await client.query(
      `SELECT * FROM customers WHERE id = $1`,
      [claimed[0].customer_id],
    );
    return rows[0]
      ? { customer: rows[0], next: claimed[0].next_path || "/" }
      : null;
  });
}
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const app = express();

const origins = (process.env.CORS_ORIGIN || "*")
  .split(",")
  .map((s) => s.trim());
app.use(cors({ origin: origins.includes("*") ? true : origins }));
app.use(
  express.json({
    limit: "2mb",
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  }),
);
app.use("/uploads", express.static(UPLOAD_DIR));

// robots.txt for the API host. Product photos are served from here, so
// Googlebot-Image has to be able to reach /uploads — Merchant Center will not
// accept an offer whose image it is blocked from fetching, and this host
// answering 404 for robots.txt only *happens* to allow that today. Stating it
// makes the permission deliberate and stops a future blanket Disallow from
// silently disqualifying every product in the feed.
//
// Everything else is closed: the JSON API is for the storefront and the app,
// not for search results, and an indexed /api/products would put raw prices in
// front of Google outside the pages that explain them.
app.get("/robots.txt", (_req, res) => {
  res.type("text/plain").send(
    [
      "User-agent: *",
      "Allow: /uploads/",
      "Disallow: /",
      "",
      "User-agent: Googlebot-Image",
      "Allow: /uploads/",
      "Disallow: /",
      "",
    ].join("\n"),
  );
});

const ah = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

const slugify = (s) =>
  String(s)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

const categoryJson = (r) => ({
  id: r.id,
  name: r.name,
  slug: r.slug,
  tagline: r.tagline || "",
  imageUrl: r.image_url || "",
  parentId: r.parent_id ?? null,
  sort: r.sort,
  visible: r.visible,
  showInNav: r.show_in_nav,
  showOnHome: r.show_on_home,
});

const brandJson = (r) => ({
  id: r.id,
  name: r.name,
  slug: r.slug,
  imageUrl: r.image_url || "",
  sort: r.sort,
  visible: r.visible,
});

const salePrice = (base, pct) => Math.round(Number(base) * (100 - pct)) / 100;

// The same number as salePrice(), in SQL, for WHERE clauses that need to filter
// on what the shopper pays rather than the pre-discount price. Only valid where
// SALE_JOIN is in scope.
const EFFECTIVE_PRICE = `ROUND(p.price * (100 - COALESCE(sale.percent, 0)) / 100.0, 2)`;

// The bag's default cap: at most 2 of any product per order, larger quantities
// going through WhatsApp. A product can override it with `products.max_qty` —
// a software licence someone buys 130 of has no reason to obey a rule written
// for phones. Mirrored by MAX_QTY in both cart slices, which is why the API
// resolves every product's real bounds into its JSON rather than leaving the
// clients to apply a default they each hold a copy of.
const MAX_ITEM_QTY = 2;

// A per-product bound, or the fallback when the column is null/nonsense. Never
// zero or negative — a cap of 0 would make a product that exists but can never
// be bought, which is what `visible` is for. Numbers, not integers: a quantity
// can be an amount here (see qty_step in db/exclusive.sql), and pg hands back
// NUMERIC columns as strings.
// pg returns NUMERIC as a string, so a column passed straight through would
// reach the admin editor as "5.00" and be written back as the string it typed.
const numOrNull = (v) => (v == null ? null : Number(v));

const qtyBound = (v, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// Put a requested quantity onto the product's own grid and inside its bounds.
//
// The step is applied FIRST and by flooring, never rounding: flooring is what
// the bag has always done, and it also means a snapped quantity is never more
// than what was asked for — rounding 7.5 up to 8 on a whole-unit product would
// charge for a unit nobody chose. The divide is rounded to six places first
// because 7.5 / 0.01 is 749.9999999999999 in binary floating point, which would
// floor to 749 and quietly turn $7.50 into $7.49.
//
// This is the authority both cart slices and both quantity pickers mirror, and
// the only one a hand-made request or a stale bag has to pass through.
const snapQty = (q, row) => {
  const step = qtyBound(row?.qty_step, 1);
  const min = qtyBound(row?.min_qty, 1);
  const max = qtyBound(row?.max_qty, MAX_ITEM_QTY);
  const n = Number(q);
  const wanted = Number.isFinite(n) && n > 0 ? n : min;
  const snapped = Math.floor(Math.round((wanted / step) * 1e6) / 1e6) * step;
  // Settled at two decimals, which is what the NUMERIC(10,2) column stores and
  // what money is counted in.
  return Math.round(Math.min(max, Math.max(min, snapped)) * 100) / 100;
};

// `admin` opens up the fields the storefront must not see. It defaults to false
// so the safe shape is the one you get by forgetting: a "call for price"
// product's price is stripped from every public response, which is the whole
// point of the flag — hiding it in the UI while still serving it in the JSON
// (and therefore to scrapers and to Google) would not be hiding it at all.
const productJson = (r, admin = false) => {
  const pct = Number(r.sale_percent) || 0;
  const hidePrice = Boolean(r.call_for_price) && !admin;
  return {
    id: r.id,
    name: r.name,
    slug: r.slug,
    tagline: r.tagline || "",
    description: r.description || "",
    specs: Array.isArray(r.specs) ? r.specs : [],
    callForPrice: Boolean(r.call_for_price),
    // Sold on its own terms: no VAT, no delivery, Whish only, no wallet, no
    // vouchers, and bought on its own. See db/exclusive.sql.
    exclusive: Boolean(r.exclusive),
    // Resolved to real numbers for everyone but the admin, so no client has to
    // carry its own copy of the default cap — and so raising it is a change
    // here, not a release of the web store and the app.
    //
    // The admin gets the raw columns (null = "follow the default"), the same
    // split as the price above: the editor writes back what it is shown, so
    // handing it a resolved 2 would pin every product it touches to today's
    // default and quietly opt it out of tomorrow's.
    minQty: admin ? numOrNull(r.min_qty) : qtyBound(r.min_qty, 1),
    maxQty: admin ? numOrNull(r.max_qty) : qtyBound(r.max_qty, MAX_ITEM_QTY),
    // 1 = whole units. Anything smaller makes the quantity an amount: at $1 a
    // licence, a step of 0.01 is what lets someone settling $7.50 type 7.5.
    qtyStep: admin ? numOrNull(r.qty_step) : qtyBound(r.qty_step, 1),
    price: hidePrice ? null : pct ? salePrice(r.price, pct) : r.price,
    oldPrice: hidePrice ? null : pct ? Number(r.price) : r.old_price,
    salePercent: hidePrice ? null : pct || null,
    categoryId: r.category_id,
    category: r.category_name || "",
    categorySlug: r.category_slug || "",
    brandId: r.brand_id,
    brand: r.brand_name || "",
    // Manufacturer identifiers, public by nature: a barcode and a part number
    // are printed on the box. Google's product matching (and the Product
    // JSON-LD on the page) is the whole reason they are stored, so unlike the
    // price these are not gated on `admin` — an empty string means "we have
    // not been told", never "hidden".
    gtin: r.gtin || "",
    mpn: r.mpn || "",
    sourceUrl: r.source_url || "",
    colors: Array.isArray(r.colors) ? r.colors : [],
    stock: r.stock,
    isNew: r.is_new,
    featured: r.featured,
    visible: r.visible,
    // Set only when the catalog sync hid this product because the source shop
    // stopped listing it — so the admin can tell that apart from a hide someone
    // chose. Always null on a visible product.
    delistedAt: r.delisted_at || null,
    sort: r.sort,
    image: r.image || (Array.isArray(r.images) ? r.images[0] : "") || "",
    images: Array.isArray(r.images) ? r.images : [],
  };
};

const LOGIN_BUTTON_WEIGHTS = ["normal", "medium", "semibold"];

const settingsJson = (r) => ({
  storeName: r.store_name || "AS Store",
  announcement: {
    enabled: r.announcement_enabled,
    text: r.announcement_text || "",
  },
  contact: {
    email: r.contact_email || "",
    phone: r.contact_phone || "",
    whatsapp: r.contact_whatsapp || "",
    address: r.contact_address || "",
  },
  // The shop's week: { mon: ["09:00","17:00"] | null, ... sun }. null when no
  // day is set at all, so a client can tell "never configured" from "closed".
  hours: openingHours(r.opening_hours),
  socials: r.socials || {},
  // Copy for price-hidden products. Which products use it is the per-product
  // `callForPrice` flag; this is only what they say.
  callForPrice: {
    label: r.call_for_price_label ?? "Call for price",
    button: r.call_for_price_button ?? "Ask for a price",
    note: r.call_for_price_note || "",
    message: r.call_for_price_message || "",
    url: r.call_for_price_url || "",
  },
  navLinks: Array.isArray(r.nav_links) ? r.nav_links : [],
  footerGroups: Array.isArray(r.footer_groups) ? r.footer_groups : [],
  showcaseBg: r.showcase_bg || "#000000",
  navLogoSize: r.nav_logo_size ?? 20,
  navLogoSizeMobile: r.nav_logo_size_mobile ?? 18,
  homeNew: {
    enabled: r.home_new_enabled ?? true,
    eyebrow: r.home_new_eyebrow ?? "Just landed",
    heading: r.home_new_heading ?? "New in.",
    source: r.home_new_source || "newest",
    categoryId: r.home_new_category_id ?? null,
    count: r.home_new_count ?? 8,
  },
  loginButton: {
    label: r.login_button_label ?? "Continue with email",
    logo: r.login_button_logo || "",
    weight: r.login_button_weight || "medium",
  },
  delivery: {
    fee: Number(r.delivery_fee ?? 0),
    freeOver: Number(r.free_delivery_over ?? 0),
  },
  vat: {
    percent: Number(r.vat_percent ?? 0),
  },
  // Google tags. Public by nature — they are rendered into every page — so they
  // ride along on the public settings response the storefront already fetches.
  tracking: {
    enabled: r.tracking_enabled ?? true,
    ga4Id: r.ga4_id || "",
    adsConversionId: r.ads_conversion_id || "",
    adsPurchaseLabel: r.ads_purchase_label || "",
    adsBeginCheckoutLabel: r.ads_begin_checkout_label || "",
    adsAddToCartLabel: r.ads_add_to_cart_label || "",
  },
  // The Christmas dress-up, with `active` decided here from its date window —
  // see christmas.js. Public: it is what the storefront renders.
  christmas: christmasJson(r.christmas),
  published: r.published ?? false,
  updatedAt: r.updated_at,
});

// Google tag identifiers. These are interpolated into a <script> on the
// storefront, so only the exact shapes Google issues are allowed through —
// an admin typo should bounce back as an error, never reach the page.
// undefined/null = "leave the column alone"; "" = clear it.
const TAG_FORMATS = {
  ga4Id: { re: /^G-[A-Z0-9]{4,20}$/i, hint: "a GA4 measurement ID, e.g. G-XXXXXXXXXX" },
  adsConversionId: { re: /^AW-\d{6,15}$/i, hint: "a Google Ads conversion ID, e.g. AW-123456789" },
  label: { re: /^[A-Za-z0-9_-]{4,40}$/, hint: "a conversion label, e.g. AbC-D_efGhIj" },
};

const tagValue = (v, kind, field) => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (s === "") return "";
  if (!TAG_FORMATS[kind].re.test(s)) {
    const err = new Error(`${field} must be ${TAG_FORMATS[kind].hint}`);
    err.status = 400;
    throw err;
  }
  return s;
};

// ---- Opening hours ----
// The shop's week as stored in settings.opening_hours: one key per day, each
// ["HH:MM","HH:MM"] (open, close) or null for closed. Read leniently — a
// malformed day reads as closed rather than breaking the settings response —
// and written strictly (openingHoursValue), so the admin is told what is wrong.
const HOURS_DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const validSpan = (v) =>
  Array.isArray(v) && v.length === 2 && HHMM.test(v[0]) && HHMM.test(v[1]) && v[0] < v[1];

function openingHours(raw) {
  if (!raw || typeof raw !== "object") return null;
  const out = {};
  let any = false;
  for (const d of HOURS_DAYS) {
    out[d] = validSpan(raw[d]) ? [raw[d][0], raw[d][1]] : null;
    if (out[d]) any = true;
  }
  return any ? out : null;
}

// Settings input: undefined leaves the column alone; anything else must be a
// complete, valid week or the save is refused with the day that is wrong.
const openingHoursValue = (v) => {
  if (v === undefined) return null;
  const fail = (msg) => {
    const err = new Error(msg);
    err.status = 400;
    throw err;
  };
  if (!v || typeof v !== "object") fail("Opening hours must list every day of the week.");
  const out = {};
  for (const d of HOURS_DAYS) {
    const span = v[d];
    if (span === null || span === undefined) {
      out[d] = null;
      continue;
    }
    if (!validSpan(span)) {
      fail(`Opening hours for ${d}: use HH:MM times with the closing time after the opening time.`);
    }
    out[d] = [span[0], span[1]];
  }
  return JSON.stringify(out);
};

// Settings money input: undefined/blank leaves the column alone (COALESCE), a
// number is clamped to >= 0 and 2dp.
const nonNegativeMoney = (v) => {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
};

// Settings percentage input: same contract as nonNegativeMoney, clamped to a
// sane 0–100 so a stray "1100" can never triple an order.
const percentValue = (v) => {
  if (v === undefined || v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(Math.min(n, 100) * 100) / 100;
};

// The one place the delivery charge is decided. A zero fee means delivery is
// always free; a zero threshold means the fee always applies. Rounded to cents
// so it can never introduce a fractional amount Whish would reject.
export function deliveryFeeFor(subtotal, settings) {
  const fee = Number(settings?.delivery_fee ?? 0);
  const freeOver = Number(settings?.free_delivery_over ?? 0);
  if (!Number.isFinite(fee) || fee <= 0) return 0;
  if (freeOver > 0 && Number(subtotal) >= freeOver) return 0;
  return Math.round(fee * 100) / 100;
}

// The one place VAT is decided. `base` is the taxable amount — items plus the
// delivery charge, since the delivery service is taxable too. A rate of 0 (the
// default) means no VAT line at all. Rounded to cents for the same reason as
// the delivery fee.
export function vatAmountFor(base, settings) {
  const percent = Number(settings?.vat_percent ?? 0);
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  const amount = (Number(base) || 0) * (Math.min(percent, 100) / 100);
  return Math.round(amount * 100) / 100;
}

const pageJson = (r) => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  body: r.body || "",
  visible: r.visible,
  sort: r.sort,
  updatedAt: r.updated_at,
});

const customerJson = (r) => ({
  id: r.id,
  name: r.name || "",
  mobile: r.mobile || "",
  email: r.email || "",
  phone: r.phone || "",
  address: r.address || "",
  addresses: Array.isArray(r.addresses) ? r.addresses : [],
  createdAt: r.created_at,
});

// Sanitize a saved-address book: trim/limit fields, drop empty rows, cap the
// count, and guarantee exactly one default.
const genAddrId = () =>
  "a" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
function normalizeAddresses(input) {
  const cleaned = (Array.isArray(input) ? input : [])
    .slice(0, 20)
    .map((a) => ({
      id: (String(a?.id || "").trim() || genAddrId()).slice(0, 40),
      title: String(a?.title || "")
        .trim()
        .slice(0, 60),
      fullName: String(a?.fullName || "")
        .trim()
        .slice(0, 120),
      phone: String(a?.phone || "")
        .trim()
        .slice(0, 40),
      address: String(a?.address || "")
        .trim()
        .slice(0, 300),
      city: String(a?.city || "")
        .trim()
        .slice(0, 120),
      isDefault: Boolean(a?.isDefault),
    }))
    .filter((a) => a.address);
  if (cleaned.length) {
    let d = cleaned.findIndex((a) => a.isDefault);
    if (d < 0) d = 0;
    cleaned.forEach((a, i) => (a.isDefault = i === d));
  }
  return cleaned;
}

const ORDER_STATUSES = [
  "pending",
  "confirmed",
  "shipped",
  "delivered",
  "cancelled",
];

const orderItemJson = (r) => ({
  id: r.id,
  productId: r.product_id,
  name: r.name || "",
  price: r.price,
  // NUMERIC since quantities can be amounts, and pg hands those back as
  // strings — "7.50" would concatenate rather than add in every client that
  // totals a bag, and print as "× 7.50" on the invoice.
  qty: Number(r.qty),
  image: r.image || "",
  // Only where the query joined products (loadOrderDetail); '' otherwise.
  slug: r.product_slug || "",
});

const orderJson = (r) => ({
  id: r.id,
  status: r.status,
  fullName: r.full_name || "",
  phone: r.phone || "",
  email: r.email || "",
  address: r.address || "",
  city: r.city || "",
  notes: r.notes || "",
  subtotal: r.subtotal,
  deliveryFee: Number(r.delivery_fee ?? 0),
  vatPercent: Number(r.vat_percent ?? 0), // the rate at the time of the order
  vatAmount: Number(r.vat_amount ?? 0),
  // What a Daily Spin voucher took off, snapshotted like the fee and the VAT.
  discountAmount: Number(r.discount_amount ?? 0),
  voucherCode: r.voucher_code || "",
  // What the wallet paid towards it. A payment rather than a discount, so it
  // comes off after VAT — see wallet.js.
  walletAmount: Number(r.wallet_amount ?? 0),
  // What the customer actually pays / paid.
  total:
    Number(r.subtotal ?? 0) +
    Number(r.delivery_fee ?? 0) +
    Number(r.vat_amount ?? 0) -
    Number(r.discount_amount ?? 0) -
    Number(r.wallet_amount ?? 0),
  paymentMethod: r.payment_method || "cod",
  paymentStatus: r.payment_status || "unpaid",
  currency: r.currency || "USD",
  collectUrl: r.whish_collect_url || "", // hosted Whish page, for resuming an unpaid payment
  // A licence, not a parcel (db/exclusive.sql): nothing ships, so the clients
  // show a payment result instead of a delivery to track.
  exclusive: Boolean(r.exclusive),
  // An AS-Punch licence renewal and where it stands — null on every other order.
  licenseRenewal: licenseRenewalJson(r),
  customerId: r.customer_id,
  customerEmail: r.customer_email, // present on admin queries
  itemCount: r.item_count, // present on list queries
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

async function loadOrderDetail(id) {
  const { rows } = await query(
    `SELECT o.*, c.email AS customer_email
     FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
     WHERE o.id = $1`,
    [id],
  );
  if (!rows[0]) return null;
  // The product's slug rides along so the admin can link each line to its page
  // (the order's WhatsApp summary). LEFT JOIN: a deleted product keeps its line.
  const { rows: items } = await query(
    `SELECT oi.*, p.slug AS product_slug
       FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
      WHERE oi.order_id = $1 ORDER BY oi.id`,
    [id],
  );
  return { ...orderJson(rows[0]), items: items.map(orderItemJson) };
}

const sectionJson = (r) => ({
  id: r.id,
  type: r.type,
  eyebrow: r.eyebrow || "",
  heading: r.heading || "",
  subheading: r.subheading || "",
  body: r.body || "",
  imageUrl: r.image_url || "",
  bg: r.bg || "",
  textTheme: r.text_theme || "auto",
  settings: r.settings && typeof r.settings === "object" ? r.settings : {},
  visible: r.visible,
  sort: r.sort,
});

const SECTION_COLS = {
  type: "type",
  eyebrow: "eyebrow",
  heading: "heading",
  subheading: "subheading",
  body: "body",
  imageUrl: "image_url",
  bg: "bg",
  textTheme: "text_theme",
  settings: "settings",
  visible: "visible",
  sort: "sort",
};

const SALE_JOIN = `
  LEFT JOIN LATERAL (
    SELECT s.percent FROM sales s
    WHERE s.active
      AND (s.starts_at IS NULL OR s.starts_at <= now())
      AND (s.ends_at   IS NULL OR s.ends_at   >  now())
      AND (s.scope = 'all'
        OR (s.scope = 'category' AND s.category_id = p.category_id)
        OR (s.scope = 'brand'    AND s.brand_id    = p.brand_id)
        OR (s.scope = 'products' AND s.product_ids @> to_jsonb(p.id)))
    ORDER BY s.percent DESC LIMIT 1
  ) sale ON true`;

// Shared SELECT fragments.
const LIST_SELECT = `
  SELECT p.*, c.name AS category_name, c.slug AS category_slug, b.name AS brand_name,
    sale.percent AS sale_percent,
    (SELECT pi.url FROM product_images pi WHERE pi.product_id = p.id
       ORDER BY pi.sort, pi.id LIMIT 1) AS image
  FROM products p
  LEFT JOIN categories c ON c.id = p.category_id
  LEFT JOIN brands b ON b.id = p.brand_id
  ${SALE_JOIN}`;

// LIST_SELECT plus the full gallery. Only the Merchant feed asks for this
// (GET /api/products?images=all): Shopping ads carry additional images, and the
// plain list deliberately returns one photo per product because the grids and
// rails that drive the storefront would otherwise pay for galleries they never
// render — on a 1,700-product catalogue that is megabytes per request.
const LIST_SELECT_GALLERY = `
  SELECT p.*, c.name AS category_name, c.slug AS category_slug, b.name AS brand_name,
    sale.percent AS sale_percent,
    (SELECT pi.url FROM product_images pi WHERE pi.product_id = p.id
       ORDER BY pi.sort, pi.id LIMIT 1) AS image,
    COALESCE((SELECT json_agg(pi.url ORDER BY pi.sort, pi.id)
              FROM product_images pi WHERE pi.product_id = p.id), '[]') AS images
  FROM products p
  LEFT JOIN categories c ON c.id = p.category_id
  LEFT JOIN brands b ON b.id = p.brand_id
  ${SALE_JOIN}`;

const DETAIL_SELECT = `
  SELECT p.*, c.name AS category_name, c.slug AS category_slug, b.name AS brand_name,
    sale.percent AS sale_percent,
    COALESCE((SELECT json_agg(pi.url ORDER BY pi.sort, pi.id)
              FROM product_images pi WHERE pi.product_id = p.id), '[]') AS images
  FROM products p
  LEFT JOIN categories c ON c.id = p.category_id
  LEFT JOIN brands b ON b.id = p.brand_id
  ${SALE_JOIN}`;

/* ---- Search ------------------------------------------------------------ */

// The catalogue is small enough that ILIKE beats bringing in tsvector/pg_trgm,
// but a single `%phrase%` only ever matched a contiguous phrase — "gaming
// wheel" missed "Mars Gaming Racing Force Feedback Racing Wheel". So the query
// is tokenised (every token must appear somewhere in the product's searchable
// text) and the rows are ranked, instead of coming back in whatever order
// `sort` happened to be.
const SEARCH_HAYSTACK = `concat_ws(' ', p.name, b.name, c.name, p.tagline)`;

// A `%` or `_` typed by a shopper is a literal, not a wildcard.
const likeEscape = (s) => String(s).replace(/[\\%_]/g, "\\$&");

const searchTokens = (raw) =>
  String(raw || "")
    .split(/\s+/)
    .map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean)
    .slice(0, 6);

// Pushes one `haystack ILIKE $n` clause per token onto `where`/`params`, and
// returns the tokens so the caller can build a matching rank expression.
function pushSearchWhere(raw, where, params) {
  const tokens = searchTokens(raw);
  // Punctuation-only query ("???"): match nothing rather than everything.
  if (!tokens.length) {
    if (String(raw || "").trim()) where.push("false");
    return tokens;
  }
  for (const token of tokens) {
    params.push(`%${likeEscape(token)}%`);
    where.push(`${SEARCH_HAYSTACK} ILIKE $${params.length}`);
  }
  return tokens;
}

// Relevance buckets: an exact product name first, then a name that starts with
// the query, then a name/brand/category that merely contains it.
function pushSearchRank(tokens, params) {
  const phrase = tokens.join(" ");
  params.push(phrase);
  const exact = params.length;
  params.push(`${likeEscape(phrase)}%`);
  const prefix = params.length;
  params.push(`%${likeEscape(phrase)}%`);
  const anywhere = params.length;
  return `CASE
      WHEN lower(p.name) = lower($${exact}) THEN 0
      WHEN p.name ILIKE $${prefix} THEN 1
      WHEN p.name ILIKE $${anywhere} THEN 2
      WHEN b.name ILIKE $${anywhere} THEN 3
      WHEN c.name ILIKE $${anywhere} THEN 4
      ELSE 5
    END`;
}

// Ties broken by in-stock, then the admin's manual order.
const SEARCH_TIEBREAK = `(COALESCE(p.stock, 0) > 0) DESC, p.sort, p.id`;

/* ---- Manufacturer identifiers ------------------------------------------ */

// A GTIN is digits only; shops and spreadsheets write them with spaces, dashes
// or a leading apostrophe, so normalise before judging.
const gtinDigits = (raw) => String(raw ?? "").replace(/\D/g, "");

// GTIN-8 / UPC-12 / EAN-13 / GTIN-14, verified against the standard mod-10 check
// digit. The checksum is the point: it is what separates a real barcode from a
// SKU that happens to be thirteen digits long, and a wrong identifier is worse
// for Google's product matching than no identifier at all.
export function isValidGtin(raw) {
  const d = gtinDigits(raw);
  if (![8, 12, 13, 14].includes(d.length)) return false;
  if (/^0+$/.test(d)) return false;
  const body = d.slice(0, -1).split("").reverse();
  const sum = body.reduce(
    (t, c, i) => t + Number(c) * (i % 2 === 0 ? 3 : 1),
    0,
  );
  return (10 - (sum % 10)) % 10 === Number(d.slice(-1));
}

// Normalises a submitted GTIN, or throws so the route answers 400 rather than
// storing something Google will reject months later. '' clears the field.
export function normalizeGtin(raw) {
  const d = gtinDigits(raw);
  if (!d) return "";
  if (!isValidGtin(d)) {
    const err = new Error(
      "gtin must be a valid GTIN-8, UPC-12, EAN-13 or GTIN-14 (check digit failed)",
    );
    err.status = 400;
    throw err;
  }
  return d;
}

// Columns that admin create/update accept, mapped from camelCase body keys.
const PRODUCT_COLS = {
  name: "name",
  slug: "slug",
  tagline: "tagline",
  description: "description",
  specs: "specs",
  price: "price",
  oldPrice: "old_price",
  categoryId: "category_id",
  brandId: "brand_id",
  colors: "colors",
  stock: "stock",
  isNew: "is_new",
  featured: "featured",
  visible: "visible",
  sort: "sort",
  // Was declared on SECTION_COLS (homepage sections) by mistake, where nothing
  // ever sent it — so the per-product "Call for price" toggle saved on create
  // but silently did nothing on edit, and only the bulk endpoint actually
  // worked. It belongs here: this flag decides whether a product is sellable
  // and whether it may be offered to Google at all.
  callForPrice: "call_for_price",
  // Sold on its own terms — see db/exclusive.sql for everything it switches
  // off. Like callForPrice this decides whether and how a product may be sold
  // at all, so it belongs on the product, not in Settings.
  exclusive: "exclusive",
  minQty: "min_qty",
  maxQty: "max_qty",
  qtyStep: "qty_step",
  gtin: "gtin",
  mpn: "mpn",
};

// ========================= Health =========================
app.get("/api/health", (req, res) => res.json({ ok: true }));

app.post(
  "/api/contact",
  ah(async (req, res) => {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim();
    const phone = String(req.body?.phone || "").trim();
    const message = String(req.body?.message || "").trim();

    if (!name || !message)
      return res
        .status(400)
        .json({ error: "Please add your name and a message." });
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return res
        .status(400)
        .json({ error: "Please enter a valid email address." });
    if (!email && !phone)
      return res
        .status(400)
        .json({ error: "Add an email or phone number so we can reply." });
    if (message.length > 4000)
      return res.status(400).json({ error: "Message is too long." });

    try {
      const { delivered } = await sendContactEmail({
        name,
        email,
        phone,
        message,
      });
      res.json({ ok: true, delivered });
    } catch (e) {
      console.error("[contact] send failed:", e?.message || e);
      res.status(502).json({
        error: "We couldn't send your message. Please try WhatsApp instead.",
      });
    }
  }),
);

// ========================= Auth =========================
app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body || {};
  const token = login(email || "", password || "");
  if (!token)
    return res.status(401).json({ error: "Invalid email or password" });
  res.json({ token, admin: { email } });
});
app.get("/api/auth/me", requireAuth, (req, res) =>
  res.json({ email: req.admin.email }),
);

const otpChannels = () => [
  "email",
  ...(whatsappOtpEnabled() ? ["whatsapp"] : []),
];

function otpTarget(body) {
  const channel = String(body?.channel || "email").toLowerCase();
  if (channel === "whatsapp") {
    const mobile = normalizeMobile(body?.mobile ?? body?.identifier);
    return mobile ? { channel, identifier: mobile } : null;
  }
  const email = normalizeEmail(body?.email ?? body?.identifier);
  return email ? { channel: "email", identifier: email } : null;
}

const badTargetMessage = (body) =>
  String(body?.channel || "").toLowerCase() === "whatsapp"
    ? "Enter a valid mobile number"
    : "Enter a valid email address";

async function issueOtp(target) {
  const code = generateOtp();
  await query(
    `INSERT INTO otp_codes (mobile, code_hash, expires_at)
     VALUES ($1,$2, now() + make_interval(mins => $3))`,
    [target.identifier, hashOtp(target.identifier, code), OTP_TTL_MINUTES],
  );
  if (target.channel === "whatsapp")
    await sendOtpWhatsApp(target.identifier, code);
  else await sendOtpEmail(target.identifier, code);
  return code;
}

async function otpRateLimited(identifier) {
  const { rows } = await query(
    `SELECT count(*)::int AS n FROM otp_codes
     WHERE mobile = $1 AND created_at > now() - interval '15 minutes'`,
    [identifier],
  );
  return rows[0].n >= OTP_REQUEST_CAP;
}

async function consumeOtp(target, code) {
  const { rows } = await query(
    `SELECT * FROM otp_codes
     WHERE mobile = $1 AND consumed = false AND expires_at > now()
     ORDER BY id DESC LIMIT 1`,
    [target.identifier],
  );
  const otp = rows[0];
  if (!otp || otp.attempts >= OTP_MAX_ATTEMPTS)
    return "Code expired — request a new one";
  if (otp.code_hash !== hashOtp(target.identifier, code)) {
    await query(`UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1`, [
      otp.id,
    ]);
    return "Incorrect code";
  }
  await query(`UPDATE otp_codes SET consumed = true WHERE id = $1`, [otp.id]);
  return "";
}

const missingChannel = (c) =>
  !c.email ? "email" : !c.mobile ? "whatsapp" : null;

// How a customer reached us. 'unknown' is reserved for accounts that predate
// this tracking — it is never assigned to a new row.
const SIGNUP_METHODS = [
  "google",
  "apple",
  "whatsapp",
  "email",
  "checkout",
  "unknown",
];
const signupMethodOf = (v) =>
  SIGNUP_METHODS.includes(v) ? v : /* unrecognized */ "unknown";

// Record one sign-in. Analytics must never break a login, so failures are
// logged and swallowed; callers do not await the result.
// The caller's address, behind nginx. One definition, because the sign-in
// attempt cap and the login log must agree on who "the same caller" is.
const clientIp = (req) =>
  String(
    req?.headers?.["x-forwarded-for"]?.split(",")[0]?.trim() || req?.ip || "",
  ).slice(0, 60);

async function recordLogin(customerId, method, req, { isSignup = false } = {}) {
  try {
    const ip = clientIp(req);
    const agent = String(req?.headers?.["user-agent"] || "").slice(0, 300);
    await query(
      `INSERT INTO customer_logins (customer_id, method, is_signup, ip, user_agent)
       VALUES ($1,$2,$3,$4,$5)`,
      [customerId, signupMethodOf(method), isSignup, ip, agent],
    );
    await query(
      `UPDATE customers SET last_login_at = now(), last_login_method = $2
       WHERE id = $1`,
      [customerId, signupMethodOf(method)],
    );
  } catch (e) {
    console.error("[account] recordLogin failed:", e?.message || e);
  }
}

async function findOrCreateCustomerByMobile(mobile, seed = {}, method) {
  const { rows } = await query(`SELECT * FROM customers WHERE mobile = $1`, [
    mobile,
  ]);
  if (rows[0]) return { customer: rows[0], created: false };
  const { rows: made } = await query(
    `INSERT INTO customers (name, mobile, email, phone, address, signup_method)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [
      (seed.name || "").trim(),
      mobile,
      seed.email || null,
      seed.phone || mobile,
      seed.address || "",
      signupMethodOf(method),
    ],
  );
  return { customer: made[0], created: true };
}

async function findOrCreateCustomerByEmail(email, seed = {}, method) {
  const { rows } = await query(
    `SELECT * FROM customers WHERE lower(email) = $1 ORDER BY id DESC LIMIT 1`,
    [email],
  );
  if (rows[0]) return { customer: rows[0], created: false };
  const { rows: made } = await query(
    `INSERT INTO customers (name, email, phone, address, signup_method)
     VALUES ($1,$2,$3,$4,$5) RETURNING *`,
    [
      (seed.name || "").trim(),
      email,
      seed.phone || "",
      seed.address || "",
      signupMethodOf(method),
    ],
  );
  return { customer: made[0], created: true };
}

async function fillProfile(customer, profile) {
  const name = String(profile?.name || "")
    .trim()
    .slice(0, 120);
  const address = String(profile?.address || "")
    .trim()
    .slice(0, 400);
  const mobile = normalizeMobile(profile?.mobile);
  const phone = String(profile?.mobile || profile?.phone || "")
    .trim()
    .slice(0, 40);
  if (!name && !address && !phone && !mobile) return customer;

  const { rows } = await query(
    `UPDATE customers SET
       name    = COALESCE(NULLIF(name, ''), $2),
       phone   = COALESCE(NULLIF(phone, ''), $3),
       address = COALESCE(NULLIF(address, ''), $4)
     WHERE id = $1 RETURNING *`,
    [customer.id, name, phone, address],
  );
  let row = rows[0] || customer;

  if (mobile && !row.mobile) {
    try {
      const { rows: claimed } = await query(
        `UPDATE customers SET mobile = $2 WHERE id = $1 AND mobile IS NULL RETURNING *`,
        [row.id, mobile],
      );
      if (claimed[0]) row = claimed[0];
    } catch (e) {
      if (e?.code !== "23505") throw e;
      console.warn(
        `[account] mobile ${mobile} is already on another account — kept as phone only`,
      );
    }
  }
  return row;
}

app.get("/api/account/auth/methods", (_req, res) =>
  res.json({
    google: googleEnabled(),
    // The app's native sign-in, and the website's redirect — separate because
    // the website's needs a Services ID the app has no use for.
    apple: appleEnabled(),
    appleWeb: appleWebEnabled(),
    otpChannels: otpChannels(),
  }),
);

app.get(
  "/api/account/google/start",
  ah(async (req, res) => {
    if (!googleEnabled())
      return res.redirect(`${STORE_URL}/login?error=google`);
    res.redirect(
      beginGoogleAuth(res, req.query.next, appReturnUrl(req.query.appReturn)),
    );
  }),
);

app.get(
  "/api/account/google/callback",
  ah(async (req, res) => {
    let profile;
    try {
      profile = await finishGoogleAuth(req, res);
    } catch (e) {
      console.error("[google] sign-in failed:", e?.message || e);
      const to = appReturnUrl(e.appReturn);
      if (to) return res.redirect(`${to}?error=google`);
      return res.redirect(`${STORE_URL}/login?error=google`);
    }

    const { customer, created } = await findOrCreateCustomerByEmail(
      profile.email,
      {},
      "google",
    );
    const row = await fillProfile(customer, { name: profile.name });
    recordLogin(row.id, "google", req, { isSignup: created });
    const to = appReturnUrl(profile.appReturn);
    if (to) {
      const code = await issueMobileAuthCode(row.id, profile.next);
      return res.redirect(
        `${to}?${new URLSearchParams({ code, next: profile.next })}`,
      );
    }
    const token = signCustomerToken(row);
    const params = new URLSearchParams({ token, next: profile.next });
    res.redirect(`${STORE_URL}/auth/google#${params}`);
  }),
);

app.post(
  "/api/account/google/mobile-exchange",
  ah(async (req, res) => {
    const result = await consumeMobileAuthCode(req.body?.code);
    if (!result)
      return res
        .status(400)
        .json({ error: "Sign-in link expired or was already used" });
    res.json({
      token: signCustomerToken(result.customer),
      next: result.next,
    });
  }),
);

// --- Sign in with Apple ------------------------------------------------------
// Unlike Google's, this flow is native: the phone gets the identity token from
// iOS and posts it here, so there is no browser round-trip and no one-time code
// to exchange. `apple.js` is what makes that safe.
//
// Recognition is by `apple_sub`, never by email: Apple sends the email on the
// first authorization only, and a customer using Hide My Email gives us a relay
// address that was never theirs anywhere else. The email is still used the one
// time we get it, so that an Apple sign-in lands on the account the customer
// already had here instead of quietly starting a second one.
async function claimAppleSub(customer, sub) {
  if (customer.apple_sub === sub) return customer;
  try {
    const { rows } = await query(
      `UPDATE customers SET apple_sub = $2
        WHERE id = $1 AND (apple_sub IS NULL OR apple_sub = '')
        RETURNING *`,
      [customer.id, sub],
    );
    return rows[0] || customer;
  } catch (e) {
    if (e?.code !== "23505") throw e;
    // Another row already holds this Apple account. Leave both alone rather
    // than merge on a guess — the customer is signed in either way.
    console.warn(
      `[apple] identifier already on another account — customer #${customer.id} left unlinked`,
    );
    return customer;
  }
}

async function findOrCreateCustomerByApple(sub, { email, name } = {}) {
  const { rows: bySub } = await query(
    `SELECT * FROM customers WHERE apple_sub = $1`,
    [sub],
  );
  if (bySub[0]) return { customer: bySub[0], created: false };

  if (email) {
    const { customer, created } = await findOrCreateCustomerByEmail(
      email,
      { name },
      "apple",
    );
    return { customer: await claimAppleSub(customer, sub), created };
  }

  // No email to match on: a returning customer whose first authorization we
  // never saw, or one who revoked and re-granted. A fresh account is the only
  // honest option — inventing a match would hand someone else's orders over.
  const { rows: made } = await query(
    `INSERT INTO customers (name, apple_sub, signup_method)
     VALUES ($1,$2,'apple') RETURNING *`,
    [String(name || "").trim(), sub],
  );
  return { customer: made[0], created: true };
}

// Both front doors — the app's native sheet and the website's redirect — end
// here, so an Apple account is recognised the same way whichever it came
// through. `exchange` is the one-time authorization code plus the client it was
// issued to: it only arrives at sign-in, so this is the one chance to obtain
// the refresh token that account deletion revokes. A failure there is logged
// inside apple.js and costs the customer nothing.
async function completeAppleSignIn(identity, { name = "", exchange = {} }, req) {
  const { customer, created } = await findOrCreateCustomerByApple(
    identity.sub,
    { email: identity.emailVerified ? identity.email : "", name },
  );
  const row = name ? await fillProfile(customer, { name }) : customer;

  const refresh = await appleRefreshToken(exchange.code, exchange);
  if (refresh) {
    await query(
      `UPDATE customers SET apple_refresh_token = $2, apple_refresh_client = $3
        WHERE id = $1`,
      [row.id, refresh, exchange.clientId || null],
    );
  }

  recordLogin(row.id, "apple", req, { isSignup: created });
  return row;
}

app.post(
  "/api/account/apple",
  ah(async (req, res) => {
    if (!appleEnabled())
      return res
        .status(503)
        .json({ error: "Apple sign-in is not available right now" });

    let identity;
    try {
      identity = await verifyAppleIdentityToken(
        req.body?.identityToken,
        req.body?.nonce,
      );
    } catch (e) {
      console.error("[apple] sign-in failed:", e?.message || e);
      return res.status(401).json({
        error: e?.message || "Apple sign-in could not be verified",
      });
    }

    const row = await completeAppleSignIn(
      identity,
      {
        name: String(req.body?.name || "").trim(),
        exchange: { code: req.body?.code },
      },
      req,
    );
    res.json({
      token: signCustomerToken(row),
      customer: customerJson(row),
      linkChannel: otpChannels().includes(missingChannel(row))
        ? missingChannel(row)
        : null,
    });
  }),
);

// The website's Apple sign-in: a full-page trip like Google's (browser → here →
// Apple → back here → the storefront's /auth/apple), with the session handed
// over in the URL fragment the same way. Apple returns with a form POST rather
// than a GET, which is why the callback parses a urlencoded body and why every
// redirect out of it is a 303 — that is the status that turns the POST into a
// GET, where a plain 302 is allowed to repeat it.
app.get("/api/account/apple/start", (req, res) => {
  if (!appleWebEnabled())
    return res.redirect(`${STORE_URL}/login?error=apple`);
  res.redirect(beginAppleWebAuth(res, req.query.next));
});

app.post(
  "/api/account/apple/callback",
  express.urlencoded({ extended: false, limit: "64kb" }),
  ah(async (req, res) => {
    let result;
    try {
      result = await finishAppleWebAuth(req, res);
    } catch (e) {
      // Closing Apple's page goes back to the sign-in choice as it was, with
      // no error: the shopper changed their mind, nothing failed.
      if (!e.cancelled)
        console.error("[apple] web sign-in failed:", e?.message || e);
      const back = new URLSearchParams();
      if (!e.cancelled) back.set("error", "apple");
      if (e.next && e.next !== "/") back.set("next", e.next);
      const qs = back.toString();
      return res.redirect(303, `${STORE_URL}/login${qs ? `?${qs}` : ""}`);
    }

    const row = await completeAppleSignIn(
      result,
      { name: result.name, exchange: result.exchange },
      req,
    );
    const params = new URLSearchParams({
      token: signCustomerToken(row),
      next: result.next,
    });
    res.redirect(303, `${STORE_URL}/auth/apple#${params}`);
  }),
);

async function linkIdentifier(customerId, target) {
  const col = target.channel === "whatsapp" ? "mobile" : "email";
  const label = col === "mobile" ? "mobile number" : "email address";
  return withTransaction(async (client) => {
    const { rows: mine } = await client.query(
      `SELECT * FROM customers WHERE id = $1`,
      [customerId],
    );
    const me = mine[0];
    if (!me) return { error: "Account not found" };
    const current = String(me[col] || "").toLowerCase();
    if (current && current !== target.identifier) {
      return { error: `This account already uses a different ${label}.` };
    }

    const { rows: others } = await client.query(
      col === "mobile"
        ? `SELECT * FROM customers WHERE mobile = $1 AND id <> $2 ORDER BY id ASC`
        : `SELECT * FROM customers WHERE lower(email) = $1 AND id <> $2 ORDER BY id ASC`,
      [target.identifier, customerId],
    );
    const other = others[0];

    // Nobody else holds this identifier — just claim it.
    if (!other) {
      const { rows } = await client.query(
        `UPDATE customers SET ${col} = $1 WHERE id = $2 RETURNING *`,
        [target.identifier, customerId],
      );
      return { customer: rows[0] };
    }

    const [keep, drop] = me.id < other.id ? [me, other] : [other, me];
    await client.query(
      `UPDATE orders SET customer_id = $1 WHERE customer_id = $2`,
      [keep.id, drop.id],
    );
    await client.query(`DELETE FROM customers WHERE id = $1`, [drop.id]);
    // The Apple link moves with the survivor — otherwise the next Apple sign-in
    // would not recognise the merged account. The token and the client that
    // issued it travel as a pair, and only onto a row with no Apple link of its
    // own (every right-hand side here reads the row as it was before the SET).
    const { rows } = await client.query(
      `UPDATE customers SET
         name      = COALESCE(NULLIF(name, ''), $2),
         mobile    = COALESCE(mobile, $3),
         email     = COALESCE(email, $4),
         phone     = COALESCE(NULLIF(phone, ''), $5),
         address   = COALESCE(NULLIF(address, ''), $6),
         addresses = COALESCE(NULLIF(addresses, '[]'::jsonb), $7::jsonb),
         apple_refresh_token  = CASE WHEN NULLIF(apple_sub, '') IS NULL
                                     THEN $9 ELSE apple_refresh_token END,
         apple_refresh_client = CASE WHEN NULLIF(apple_sub, '') IS NULL
                                     THEN $10 ELSE apple_refresh_client END,
         apple_sub = COALESCE(NULLIF(apple_sub, ''), $8)
       WHERE id = $1 RETURNING *`,
      [
        keep.id,
        drop.name || "",
        drop.mobile,
        drop.email,
        drop.phone || "",
        drop.address || "",
        JSON.stringify(drop.addresses || []),
        drop.apple_sub || null,
        drop.apple_refresh_token || null,
        drop.apple_refresh_client || null,
      ],
    );
    return { customer: rows[0] };
  });
}

app.post(
  "/api/account/otp/request",
  ah(async (req, res) => {
    const target = otpTarget(req.body);
    if (!target)
      return res.status(400).json({ error: badTargetMessage(req.body) });
    if (!otpChannels().includes(target.channel)) {
      return res
        .status(400)
        .json({ error: "WhatsApp sign-in isn’t available right now" });
    }

    // The App Review account: nothing is generated and nothing is sent — the
    // code is the fixed one in the environment. Answered before the rate limit
    // so a reviewer retrying cannot lock themselves out of their own demo
    // account. See `reviewAccountEnabled` in otp.js for how narrow this is.
    if (isReviewIdentifier(target.channel, target.identifier)) {
      console.log("[review] sign-in code requested for the review account");
      return res.json({
        ok: true,
        channel: target.channel,
        identifier: target.identifier,
      });
    }

    if (await otpRateLimited(target.identifier)) {
      return res.status(429).json({
        error: "Too many codes requested — try again in a few minutes",
      });
    }

    let code;
    try {
      code = await issueOtp(target);
    } catch (e) {
      console.error(`[otp] ${target.channel} send failed:`, e?.message || e);
      return res
        .status(502)
        .json({ error: "We couldn't send your code. Please try again." });
    }
    res.json({
      ok: true,
      channel: target.channel,
      identifier: target.identifier,
      ...(otpDevEcho() ? { devCode: code } : {}),
    });
  }),
);

app.post(
  "/api/account/otp/verify",
  ah(async (req, res) => {
    const target = otpTarget(req.body);
    const code = String(req.body?.code || "").trim();
    if (!target || !code)
      return res
        .status(400)
        .json({ error: "Identifier and code are required" });

    // The review account's code never entered the database, so it is checked
    // against the environment instead — and carries its own attempt cap, since
    // skipping consumeOtp skips that one. Everyone else goes through consumeOtp,
    // attempt cap and all.
    if (isReviewIdentifier(target.channel, target.identifier)) {
      const ip = clientIp(req);
      if (reviewAttemptsExhausted(ip)) {
        return res
          .status(429)
          .json({ error: "Too many attempts — try again in a few minutes" });
      }
      if (!reviewCodeMatches(code)) {
        noteReviewFailure(ip);
        return res.status(400).json({ error: "Incorrect code" });
      }
      clearReviewFailures(ip);
    } else {
      const error = await consumeOtp(target, code);
      if (error) return res.status(400).json({ error });
    }

    const { customer, created } =
      target.channel === "whatsapp"
        ? await findOrCreateCustomerByMobile(
            target.identifier,
            {},
            target.channel,
          )
        : await findOrCreateCustomerByEmail(
            target.identifier,
            {},
            target.channel,
          );
    const row = req.body?.profile
      ? await fillProfile(customer, req.body.profile)
      : customer;
    recordLogin(row.id, target.channel, req, { isSignup: created });

    res.json({
      token: signCustomerToken(row),
      customer: customerJson(row),
      linkChannel: otpChannels().includes(missingChannel(row))
        ? missingChannel(row)
        : null,
    });
  }),
);

app.post(
  "/api/account/link/request",
  requireCustomer,
  ah(async (req, res) => {
    const target = otpTarget(req.body);
    if (!target)
      return res.status(400).json({ error: badTargetMessage(req.body) });
    if (!otpChannels().includes(target.channel)) {
      return res
        .status(400)
        .json({ error: "That sign-in method isn’t available right now" });
    }
    if (await otpRateLimited(target.identifier)) {
      return res.status(429).json({
        error: "Too many codes requested — try again in a few minutes",
      });
    }

    let code;
    try {
      code = await issueOtp(target);
    } catch (e) {
      console.error(`[link] ${target.channel} send failed:`, e?.message || e);
      return res
        .status(502)
        .json({ error: "We couldn't send your code. Please try again." });
    }
    res.json({
      ok: true,
      channel: target.channel,
      ...(otpDevEcho() ? { devCode: code } : {}),
    });
  }),
);

app.post(
  "/api/account/link/verify",
  requireCustomer,
  ah(async (req, res) => {
    const target = otpTarget(req.body);
    const code = String(req.body?.code || "").trim();
    if (!target || !code)
      return res
        .status(400)
        .json({ error: "Identifier and code are required" });

    const error = await consumeOtp(target, code);
    if (error) return res.status(400).json({ error });

    const { customer, error: linkError } = await linkIdentifier(
      req.customerId,
      target,
    );
    if (linkError) return res.status(400).json({ error: linkError });
    res.json({
      token: signCustomerToken(customer),
      customer: customerJson(customer),
    });
  }),
);

app.get(
  "/api/account/me",
  requireCustomer,
  ah(async (req, res) => {
    const { rows } = await query(`SELECT * FROM customers WHERE id = $1`, [
      req.customerId,
    ]);
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    res.json(customerJson(rows[0]));
  }),
);

app.put(
  "/api/account",
  requireCustomer,
  ah(async (req, res) => {
    const b = req.body || {};
    const { rows } = await query(
      `UPDATE customers SET
         name = COALESCE($2, name), phone = COALESCE($3, phone),
         address = COALESCE($4, address), email = COALESCE($5, email)
       WHERE id = $1 RETURNING *`,
      [
        req.customerId,
        b.name ?? null,
        b.phone ?? null,
        b.address ?? null,
        b.email ?? null,
      ],
    );
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    res.json(customerJson(rows[0]));
  }),
);

// Saved address book. GET returns the list; PUT replaces it wholesale (the
// client edits the array and saves it) and returns the updated customer.
app.get(
  "/api/account/addresses",
  requireCustomer,
  ah(async (req, res) => {
    const { rows } = await query(
      `SELECT addresses FROM customers WHERE id = $1`,
      [req.customerId],
    );
    res.json(Array.isArray(rows[0]?.addresses) ? rows[0].addresses : []);
  }),
);

app.put(
  "/api/account/addresses",
  requireCustomer,
  ah(async (req, res) => {
    const addresses = normalizeAddresses(req.body?.addresses);
    const { rows } = await query(
      `UPDATE customers SET addresses = $2::jsonb WHERE id = $1 RETURNING *`,
      [req.customerId, JSON.stringify(addresses)],
    );
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    res.json(customerJson(rows[0]));
  }),
);

// --- Account deletion -------------------------------------------------------
// Required by both app stores for any app that creates accounts, and the only
// honest answer to "delete my data". Deleting the customers row cascades to
// everything personal (notifications, device tokens + prefs, login history,
// survey answers, spins, vouchers, the AS Wallet ledger and its balance,
// pending OAuth codes), so pushes stop and the account cannot be signed back
// into.
//
// Orders are the exception: `orders.customer_id` is ON DELETE SET NULL, so the
// financial record survives the account — Lebanese bookkeeping needs the sale,
// and a refund six months from now still has to find its order. What we do
// remove is the personal data *on* those rows, since that is the part the
// deletion request is actually about. Items and money are untouched.
//
// An order still in flight blocks the delete: we'd be throwing away the name
// and address of a parcel that is on its way, and a paid-but-undelivered order
// with no contact details is a dispute nobody can settle.
const IN_FLIGHT_ORDER_STATUSES = ["pending", "confirmed", "shipped"];

app.delete(
  "/api/account",
  requireCustomer,
  ah(async (req, res) => {
    const { rows: inFlight } = await query(
      `SELECT id FROM orders
        WHERE customer_id = $1 AND status = ANY($2::text[])
        ORDER BY id`,
      [req.customerId, IN_FLIGHT_ORDER_STATUSES],
    );
    if (inFlight.length) {
      return res.status(409).json({
        error:
          inFlight.length === 1
            ? `Order #${inFlight[0].id} is still on its way. We can delete your account once it has been delivered or cancelled.`
            : `You have ${inFlight.length} orders still on their way. We can delete your account once they have been delivered or cancelled.`,
        code: "orders_in_flight",
        orderIds: inFlight.map((o) => o.id),
      });
    }

    // Tell Apple before we delete the row that holds the token. Apple requires
    // an app that deletes accounts to revoke the Sign in with Apple grant too,
    // so the customer stops seeing us under their Apple ID. Best effort: the
    // deletion is the promise we made, and it goes ahead either way.
    const { rows: appleRows } = await query(
      `SELECT apple_refresh_token, apple_refresh_client FROM customers WHERE id = $1`,
      [req.customerId],
    );
    if (appleRows[0]?.apple_refresh_token) {
      await revokeAppleToken(
        appleRows[0].apple_refresh_token,
        appleRows[0].apple_refresh_client,
      );
    }

    const deleted = await withTransaction(async (client) => {
      // Scrub first: once the customer row is gone, customer_id is NULL and
      // these orders can no longer be found by owner.
      await client.query(
        `UPDATE orders SET
           full_name = 'Deleted account', phone = '', email = '',
           address = '', city = '', notes = ''
         WHERE customer_id = $1`,
        [req.customerId],
      );
      const { rowCount } = await client.query(
        `DELETE FROM customers WHERE id = $1`,
        [req.customerId],
      );
      return rowCount;
    });
    if (!deleted) return res.status(404).json({ error: "Not found" });

    console.log(`[account] customer #${req.customerId} deleted their account`);
    res.status(204).end();
  }),
);

app.get("/api/payment/methods", (_req, res) =>
  res.json({ cod: true, whish: whishPaymentReady() }),
);

app.post(
  "/api/orders",
  optionalCustomer,
  ah(async (req, res) => {
    const b = req.body || {};
    // Quantities are passed through as sent. Every rule about them — the floor,
    // the ceiling, and whether halves are even allowed — is the product's own
    // (`min_qty` / `max_qty` / `qty_step`) and cannot be applied until the rows
    // are read below. Rounding here is what would silently turn an order for
    // 130 licences into an order for 2, or $7.50 into $7.
    const cleaned = (Array.isArray(b.items) ? b.items : [])
      .map((i) => ({
        productId: Number(i.productId),
        qty: Number(i.qty),
      }))
      .filter((i) => i.productId);
    if (!cleaned.length)
      return res.status(400).json({ error: "Your bag is empty" });

    const fullName = (b.fullName || "").trim();
    const phone = (b.phone || "").trim();
    const address = (b.address || "").trim();
    const email = (b.email || "").trim();
    // The address is checked further down instead, once the bag is known: an
    // exclusive order is a licence, not a parcel, and there is nowhere for it
    // to be delivered to. The mobile number is never optional — see below.
    if (!fullName || !phone) {
      return res
        .status(400)
        .json({ error: "Name and mobile number are required" });
    }

    // A real, reachable mobile number is required on every order — signed in or
    // not, and whatever the sign-in was. Someone who came in through Google or
    // an email code has no number on their account, and an order nobody can be
    // called about is an order that cannot be delivered. Validated here rather
    // than only in the two checkout forms, because this is the only place both
    // of them (and the app) pass through.
    const mobile = normalizeMobile(phone);
    if (!mobile)
      return res
        .status(400)
        .json({ error: "Enter a valid mobile number", code: "mobile" });

    // Resolve the account: a signed-in customer, else find-or-create by mobile.
    let customerId = req.customerId;
    if (!customerId) {
      const { customer, created } = await findOrCreateCustomerByMobile(
        mobile,
        { name: fullName, email, phone, address },
        "checkout",
      );
      customerId = customer.id;
      // Only a brand-new account is an entry point worth recording. A returning
      // guest did not authenticate, so it would not be a sign-in.
      if (created) recordLogin(customerId, "checkout", req, { isSignup: true });
    } else {
      // An account that signed in without a number (Google, email code) gets the
      // one it just gave us, so it never has to be typed twice and support can
      // reach them. Conditional on it being empty: the number on file is the one
      // that signs them in, and a delivery contact must not silently rewrite it.
      // ON CONFLICT DO NOTHING covers the case where another account already
      // owns that mobile — the order still carries it either way.
      await query(
        `UPDATE customers SET mobile = $2
          WHERE id = $1 AND COALESCE(mobile, '') = ''
            AND NOT EXISTS (SELECT 1 FROM customers o WHERE o.mobile = $2)`,
        [customerId, mobile],
      ).catch((e) =>
        console.error("[checkout] backfill mobile:", e?.message || e),
      );
    }

    const ids = cleaned.map((i) => i.productId);
    const { rows: prods } = await query(
      `SELECT p.id, p.name, p.price, p.call_for_price,
        p.exclusive, p.min_qty, p.max_qty, p.qty_step, sale.percent AS sale_percent,
        (SELECT pi.url FROM product_images pi WHERE pi.product_id = p.id ORDER BY pi.sort, pi.id LIMIT 1) AS image
       FROM products p ${SALE_JOIN} WHERE p.id = ANY($1)`,
      [ids],
    );
    const byId = new Map(prods.map((p) => [p.id, p]));

    // A "call for price" product has no advertised price, so it cannot be sold
    // here at any figure — least of all the hidden one in the database. This is
    // the guard that makes the flag mean something: the storefront hides Add to
    // Bag, but a stale bag from before the flag was set, or a hand-made request,
    // both arrive here. Naming the item is what lets the shopper fix it.
    const quoteOnly = cleaned
      .map((i) => byId.get(i.productId))
      .filter((p) => p?.call_for_price);
    if (quoteOnly.length) {
      return res.status(400).json({
        error:
          quoteOnly.length === 1
            ? `${quoteOnly[0].name} is available by enquiry only — please remove it and message us for a price.`
            : `${quoteOnly.length} items in your bag are available by enquiry only — please remove them and message us for a price.`,
        code: "call_for_price",
        productIds: quoteOnly.map((p) => p.id),
      });
    }
    // An exclusive product is bought on its own — see db/exclusive.sql. Every
    // rule it opts out of is an order-level one (VAT on the subtotal, a
    // delivery fee for the bag, credit earned on what was spent), so a mixed
    // bag would mean pro-rating each of them across the lines and giving every
    // figure on screen a second way to disagree with what is charged. Refusing
    // the mix is both simpler and the only version we can state honestly.
    // Compared against the rows that actually resolved, not against what was
    // sent: an id for a product that no longer exists is dropped further down
    // anyway, and counting it here would report a licence bought on its own as
    // a mixed bag.
    const resolvedRows = cleaned
      .map((i) => byId.get(i.productId))
      .filter(Boolean);
    const exclusiveRows = resolvedRows.filter((p) => p.exclusive);
    const exclusiveOrder = exclusiveRows.length > 0;
    if (exclusiveOrder && exclusiveRows.length !== resolvedRows.length) {
      return res.status(400).json({
        error:
          `${exclusiveRows[0].name} is bought on its own. Please check out ` +
          `the rest of your bag separately.`,
        code: "exclusive_alone",
        productIds: exclusiveRows.map((p) => p.id),
      });
    }

    // An AS-Punch licence renewal (see licenseRenewal.js). What it costs is the
    // licence server's answer for this code, resolved here and now — the
    // quantity the browser sent for the line is ignored, so an edited request
    // cannot change the amount. Only an exclusive product can carry one, which
    // is what keeps VAT, delivery, cash and the wallet off it.
    const renewalCode = b.licenseRenewal ? String(b.licenseRenewal) : "";
    let renewal = null;
    if (renewalCode) {
      if (!isRenewalCode(renewalCode)) {
        return res.status(400).json({ error: "This renewal link is not valid.", code: "renewal_invalid" });
      }
      if (!licenseRenewalEnabled()) {
        return res.status(503).json({ error: "Online licence renewal is unavailable right now.", code: "renewal_unavailable" });
      }
      if (resolvedRows.length !== 1 || !resolvedRows[0].exclusive) {
        return res.status(400).json({ error: "A licence renewal is paid on its own.", code: "renewal_item" });
      }
      try {
        renewal = await resolveRenewal(renewalCode);
      } catch (e) {
        console.error("[license-renewal] resolve at checkout failed:", e?.message || e);
        return res.status(502).json({
          error: "Could not reach the licensing server. Please try again in a moment.",
          code: "renewal_unreachable",
        });
      }
      const refusal = renewalRefusal(renewal);
      if (refusal) {
        return res.status(400).json({ error: refusal, code: `renewal_${renewal?.status || "invalid"}` });
      }
    }

    // Nothing is being carried anywhere on an exclusive order, so demanding a
    // street address for one would be asking for a detail with no use. Every
    // other order still needs somewhere to go.
    if (!address && !exclusiveOrder) {
      return res
        .status(400)
        .json({ error: "A delivery address is required", code: "address" });
    }

    const items = [];
    let subtotal = 0;
    if (renewal) {
      // One line at the licence server's price, not quantity × unit price: the
      // product's own bounds and step describe typed amounts, and this amount
      // is not typed by anyone.
      const p = resolvedRows[0];
      items.push({
        productId: p.id,
        name: `${p.name} — licence renewal: ${renewal.companyName || "AS-Punch"} (${renewal.periodMonths || 1} month)`,
        price: Number(renewal.amount),
        qty: 1,
        image: p.image || "",
        step: 1,
      });
      subtotal = Number(renewal.amount);
    }
    for (const it of renewal ? [] : cleaned) {
      const p = byId.get(it.productId);
      if (!p) continue;
      const pct = Number(p.sale_percent) || 0;
      const price = pct ? salePrice(p.price, pct) : Number(p.price) || 0;
      // The product's own bounds and step, applied at last — see snapQty.
      const qty = snapQty(it.qty, p);
      subtotal += price * qty;
      items.push({
        productId: p.id,
        name: p.name,
        price,
        qty,
        image: p.image || "",
        // Not stored — it only decides whether this line counts as "7.5 items"
        // or as one, below.
        step: qtyBound(p.qty_step, 1),
      });
    }
    if (!items.length)
      return res
        .status(400)
        .json({ error: "None of those items are available" });
    // A fractional quantity can put a line total a fraction of a cent out
    // (3.33 × 7.5), and every figure derived from the subtotal — VAT, the
    // wallet basis, what Whish is asked to collect — has to agree with the
    // NUMERIC(10,2) the order stores.
    subtotal = Math.round(subtotal * 100) / 100;

    // Whish Pay only on an exclusive order: nothing is being carried to a door,
    // so there is nobody to hand cash to. Forced rather than refused — both
    // checkouts offer only Whish for these, so a 'cod' reaching here is a stale
    // client, and the payment page is what it was trying to get to anyway.
    const paymentMethod =
      exclusiveOrder || b.paymentMethod === "whish" ? "whish" : "cod";
    if (paymentMethod === "whish" && !whishPaymentReady()) {
      return res
        .status(400)
        .json({ error: "Online payment is unavailable right now" });
    }

    // Delivery and VAT are priced from the live settings row, never from the
    // client, and snapshotted onto the order so changing the fee or the rate
    // later cannot rewrite what this customer was charged.
    const { rows: setRows } = await query(
      `SELECT delivery_fee, free_delivery_over, vat_percent FROM settings WHERE id = 1`,
    );
    // An exclusive order is priced against a settings row with the fee and the
    // rate zeroed, rather than against a branch at each use. Both helpers and
    // the VAT line further down read this one object, so there is no second
    // place to forget: turn the exemption on here and it is on everywhere.
    const pricing = exclusiveOrder
      ? { delivery_fee: 0, free_delivery_over: 0, vat_percent: 0 }
      : setRows[0];
    const deliveryFee = deliveryFeeFor(subtotal, pricing);
    const vatPercent = Number(pricing?.vat_percent ?? 0);

    // A Daily Spin reward. Claimed here — before the order exists — because the
    // atomic status flip inside redeemVoucher() is what stops the same code
    // being spent twice; anything that throws below must give it back.
    // Nothing a voucher or the wallet can touch on an exclusive order: neither
    // is claimed, so neither has to be given back. Ignored rather than refused,
    // because no money has moved and refusing would turn a stale client into a
    // sale that cannot be completed at all.
    let voucher = null;
    if (b.voucherCode && exclusiveOrder) {
      console.log(
        `[orders] voucher ${b.voucherCode} ignored — exclusive items carry no discount`,
      );
    } else if (b.voucherCode) {
      try {
        voucher = await redeemVoucher({
          code: b.voucherCode,
          customerId,
          subtotal,
          deliveryFee,
        });
      } catch (e) {
        if (e instanceof VoucherError)
          return res.status(400).json({ error: e.message });
        throw e;
      }
    }
    // The delivery fee stays on the order at its real price; a free-delivery
    // voucher shows up as a discount instead, so the customer sees what they
    // saved. VAT is charged on what is actually payable, hence the same
    // subtraction on both sides.
    const itemsDiscount = voucher?.itemsDiscount || 0;
    const deliveryWaived = voucher?.deliveryWaived || 0;
    const discountAmount =
      Math.round((itemsDiscount + deliveryWaived) * 100) / 100;
    const vatAmount = vatAmountFor(
      subtotal - itemsDiscount + (deliveryFee - deliveryWaived),
      pricing,
    );
    const payable = subtotal + deliveryFee + vatAmount - discountAmount;

    // AS Wallet. Store credit is a *payment*, so it comes off what is left after
    // the voucher and after VAT — the tax is on the goods regardless of whose
    // money buys them. Claimed here, before the order exists, because the debit
    // written under a per-customer lock is what stops the same balance being
    // spent twice from two devices; anything that throws below gives it back.
    // `useWallet` asks for as much as the rules allow, `walletAmount` for a
    // specific figure — and what the server grants is what prices the order,
    // never the number the client asked for.
    let walletSpend = null;
    const wantsWallet =
      !exclusiveOrder && (b.useWallet === true || Number(b.walletAmount) > 0);
    if (wantsWallet && customerId) {
      try {
        walletSpend = await spendFromWallet({
          customerId,
          amount: Number(b.walletAmount) > 0 ? Number(b.walletAmount) : payable,
          total: payable,
        });
      } catch (e) {
        if (voucher) await releaseVoucher(voucher.id).catch(() => {});
        if (e instanceof WalletError)
          return res.status(400).json({ error: e.message, code: "wallet" });
        throw e;
      }
    }
    const walletAmount = walletSpend?.amount || 0;
    const total = Math.round((payable - walletAmount) * 100) / 100;

    // The wallet can cover an order outright, and then there is nothing left to
    // collect: Whish has no $0 payment page, and there is no cash to take at the
    // door either. So the credit *is* the payment — the order is recorded as
    // paid with `payment_method = 'wallet'` and skips the Whish leg entirely.
    // Saying 'whish' here instead would have every screen claim they paid online
    // for something they never opened a payment page for.
    const settledByWallet = walletAmount > 0 && total <= 0;
    const storedMethod = settledByWallet ? "wallet" : paymentMethod;

    let orderId;
    try {
      const { rows } = await query(
        `INSERT INTO orders (customer_id, status, full_name, phone, email, address, city, notes, subtotal, delivery_fee, vat_percent, vat_amount, discount_amount, voucher_code, voucher_id, wallet_amount, payment_method, payment_status, exclusive, currency,
                             license_renewal_code, license_renewal_status, license_renewal_result)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,'USD',$20,$21,$22) RETURNING id`,
        [
          customerId,
          settledByWallet ? "confirmed" : "pending",
          fullName,
          phone,
          email,
          address,
          b.city || "",
          b.notes || "",
          subtotal,
          deliveryFee,
          vatPercent,
          vatAmount,
          discountAmount,
          voucher?.code || null,
          voucher?.id || null,
          walletAmount,
          storedMethod,
          settledByWallet ? "paid" : "unpaid",
          // Snapshotted, not re-read later: the wallet reconciles an order's
          // earnings on every status change, and looking the product's flag up
          // then would rewrite this order's history the day someone clears it.
          exclusiveOrder,
          renewal ? renewalCode : null,
          renewal ? "awaiting_payment" : null,
          renewal
            ? JSON.stringify({
                companyName: renewal.companyName || null,
                periodMonths: renewal.periodMonths || 1,
                licenseExpiresAt: renewal.licenseExpiresAt || null,
              })
            : null,
        ],
      );
      orderId = rows[0].id;
    } catch (e) {
      if (voucher) await releaseVoucher(voucher.id).catch(() => {});
      if (walletSpend)
        await releaseWalletSpend(walletSpend.entryId).catch(() => {});
      throw e;
    }
    if (voucher) await attachVoucherToOrder(voucher.id, orderId);
    if (walletSpend) await attachWalletSpend(walletSpend.entryId, orderId);
    for (const it of items) {
      await query(
        `INSERT INTO order_items (order_id, product_id, name, price, qty, image)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [orderId, it.productId, it.name, it.price, it.qty, it.image],
      );
    }
    if (b.saveAddress) {
      await query(
        `UPDATE customers SET name = COALESCE(NULLIF($2,''), name), phone = $3, address = $4,
           email = COALESCE(NULLIF($5,''), email)
         WHERE id = $1`,
        [customerId, fullName, phone, address, email],
      );
    }
    // AS Wallet. A no-op unless the programme credits on 'created' — under the
    // default rule this order earns nothing until it is delivered.
    await syncOrderWalletSafe(orderId);
    // Transactional outbox: the notification worker turns this into the
    // "order received" message. Never blocks or fails the order.
    await emitEvent(
      "order_created",
      {
        orderId,
        customerId,
        name: fullName,
        // A quantity that is really an amount ($7.50 of licence) is one thing
        // in the bag, not seven and a half things.
        itemCount: items.reduce((n, it) => n + (it.step < 1 ? 1 : it.qty), 0),
        total,
      },
      `order:${orderId}:created`,
    ).catch((e) => console.error("[notify] emit order_created:", e?.message || e));

    const trackToken = signOrderToken(orderId);
    if (paymentMethod === "whish" && !settledByWallet) {
      console.log(
        `[whish] order #${orderId} created (unpaid), starting payment: ` +
          `subtotal=${subtotal} + delivery=${deliveryFee} + vat=${vatAmount} = ${total} USD`,
      );
      const appReturn = appReturnUrl(b.returnUrl);
      const bridge = (result) =>
        `${PUBLIC_API_URL}/api/orders/whish/return?ext=${orderId}&result=${result}` +
        `&t=${encodeURIComponent(trackToken)}&to=${encodeURIComponent(appReturn)}`;
      if (appReturn)
        console.log(
          `[whish] order #${orderId} is an app payment → returning to ${appReturn}`,
        );
      try {
        const { collectUrl } = await whishCreatePayment({
          amount: total,
          currency: "USD",
          externalId: orderId,
          invoice: `AS Store order #${orderId}`,
          successCallbackUrl: `${PUBLIC_API_URL}/api/orders/whish/callback?ext=${orderId}`,
          failureCallbackUrl: `${PUBLIC_API_URL}/api/orders/whish/callback?ext=${orderId}`,
          successRedirectUrl: appReturn
            ? bridge("success")
            : `${STORE_PUBLIC_URL}/account/orders/${orderId}?placed=1&t=${encodeURIComponent(trackToken)}`,
          failureRedirectUrl: appReturn
            ? bridge("failure")
            : `${STORE_PUBLIC_URL}/account/orders/${orderId}?failed=1&t=${encodeURIComponent(trackToken)}`,
        });
        await query(
          `UPDATE orders SET whish_external_id = $2, whish_collect_url = $3 WHERE id = $1`,
          [orderId, String(orderId), collectUrl],
        );
        console.log(
          `[whish] order #${orderId} → redirecting customer to ${collectUrl}`,
        );
        const detail = await loadOrderDetail(orderId);
        return res.status(201).json({ ...detail, trackToken, collectUrl });
      } catch (e) {
        console.error("[whish] create failed:", e?.message || e);
        await query(
          `UPDATE orders SET status = 'cancelled', discount_amount = 0, voucher_id = NULL, voucher_code = NULL, wallet_amount = 0 WHERE id = $1`,
          [orderId],
        );
        // The order never reached a payment page, so the reward and the wallet
        // credit go back to the customer rather than being burnt on a cancelled
        // order — and so does anything it had already earned. The release reads
        // the ledger entry, not `wallet_amount`, so zeroing the column first is
        // safe.
        if (voucher) await releaseVoucher(voucher.id).catch(() => {});
        if (walletSpend)
          await releaseWalletSpend(walletSpend.entryId).catch(() => {});
        await syncOrderWalletSafe(orderId);
        return res.status(502).json({
          error: "Could not start the online payment. Please try again.",
        });
      }
    }

    const detail = await loadOrderDetail(orderId);
    sendOrderEmails(detail, trackToken).catch((e) =>
      console.error("[mail]", e?.message || e),
    );
    res.status(201).json({ ...detail, trackToken });
  }),
);

async function markWhishPaid(orderId) {
  const { rows } = await query(
    `UPDATE orders SET payment_status = 'paid', status = 'confirmed'
     WHERE id = $1 AND payment_method = 'whish' AND payment_status <> 'paid'
     RETURNING id`,
    [orderId],
  );
  if (!rows[0]) {
    console.log(
      `[whish] order #${orderId} already settled — skipping (idempotent)`,
    );
    return false;
  }
  console.log(
    `[whish] order #${orderId} → marked PAID + confirmed, sending emails`,
  );
  // Being paid moves the order to 'confirmed' — wallet credit if the programme
  // awards that early, nothing yet under the default 'delivered' rule.
  await syncOrderWalletSafe(orderId);
  // An AS-Punch licence renewal is reported to the licence server now, so the
  // order page the customer is about to land on can already say "renewed".
  // A no-op for every other order; never throws.
  await queueLicenseRenewal(orderId);
  const detail = await loadOrderDetail(orderId);
  sendOrderEmails(detail, signOrderToken(orderId)).catch((e) =>
    console.error("[mail]", e?.message || e),
  );
  await emitEvent(
    "payment_paid",
    { orderId: detail.id, customerId: detail.customerId, total: detail.total },
    `order:${detail.id}:paid`,
  ).catch((e) => console.error("[notify] emit payment_paid:", e?.message || e));
  return true;
}

async function reconcileWhishOrder(order) {
  if (order.paymentMethod !== "whish" || order.paymentStatus === "paid")
    return order;
  console.log(
    `[whish] reconcile order #${order.id} (currently ${order.paymentStatus})`,
  );
  try {
    const { collectStatus } = await whishStatus({
      externalId: order.id,
      currency: order.currency || "USD",
    });
    if (collectStatus === "success") await markWhishPaid(order.id);
    else
      console.log(
        `[whish] order #${order.id} not paid yet (collectStatus=${collectStatus}) — leaving unpaid`,
      );
  } catch (e) {
    console.error("[whish] status check failed:", e?.message || e);
  }
  return loadOrderDetail(order.id);
}

app.get(
  "/api/orders/whish/callback",
  ah(async (req, res) => {
    const ext = Number(req.query.ext);
    console.log(
      `[whish] CALLBACK received: ext=${req.query.ext} query=${JSON.stringify(req.query)}`,
    );
    if (ext) {
      const order = await loadOrderDetail(ext);
      if (order) await reconcileWhishOrder(order);
      else console.log(`[whish] callback: no order found for ext=${ext}`);
    }
    res.json({ ok: true });
  }),
);

app.get(
  "/api/orders/whish/return",
  ah(async (req, res) => {
    const ext = Number(req.query.ext);
    const token = String(req.query.t || "");
    const to = appReturnUrl(req.query.to);
    console.log(
      `[whish] RETURN ext=${req.query.ext} result=${req.query.result} to=${to || "(none)"}`,
    );
    let paid = false;
    if (ext) {
      const order = await loadOrderDetail(ext);
      if (order) {
        const fresh = await reconcileWhishOrder(order);
        paid = fresh?.paymentStatus === "paid";
      }
    }
    const q = `${paid ? "placed=1" : "failed=1"}&t=${encodeURIComponent(token)}`;
    if (!to)
      return res.redirect(`${STORE_PUBLIC_URL}/account/orders/${ext}?${q}`);
    res.redirect(`${to}/${ext}?${q}`);
  }),
);

app.post(
  "/api/orders/:id/reconcile",
  optionalCustomer,
  ah(async (req, res) => {
    const order = await loadOrderDetail(req.params.id);
    if (!order) return res.status(404).json({ error: "Not found" });
    const token = req.query.token || req.body?.token;
    const owner = req.customerId && order.customerId === req.customerId;
    const tokenOk =
      token && String(verifyOrderToken(token)) === String(order.id);
    if (!owner && !tokenOk) return res.status(404).json({ error: "Not found" });
    res.json(await reconcileWhishOrder(order));
  }),
);

app.get(
  "/api/orders/track/:id",
  ah(async (req, res) => {
    const allowedId = verifyOrderToken(req.query.token);
    if (!allowedId || String(allowedId) !== String(req.params.id)) {
      return res.status(404).json({ error: "Not found" });
    }
    const order = await loadOrderDetail(req.params.id);
    if (!order) return res.status(404).json({ error: "Not found" });
    res.json(order);
  }),
);

app.get(
  "/api/orders",
  requireCustomer,
  ah(async (req, res) => {
    const { rows } = await query(
      `SELECT o.*, (SELECT count(*) FROM order_items oi WHERE oi.order_id = o.id)::int AS item_count
       FROM orders o WHERE o.customer_id = $1 ORDER BY o.id DESC`,
      [req.customerId],
    );
    res.json(rows.map(orderJson));
  }),
);

app.get(
  "/api/orders/:id",
  requireCustomer,
  ah(async (req, res) => {
    const order = await loadOrderDetail(req.params.id);
    if (!order || order.customerId !== req.customerId)
      return res.status(404).json({ error: "Not found" });
    res.json(order);
  }),
);

// ---- Admin order management ----
app.get(
  "/api/admin/orders",
  requireAuth,
  ah(async (req, res) => {
    const where = [];
    const params = [];
    if (req.query.status && ORDER_STATUSES.includes(req.query.status)) {
      params.push(req.query.status);
      where.push(`o.status = $${params.length}`);
    }
    const { rows } = await query(
      `SELECT o.*, c.email AS customer_email,
        (SELECT count(*) FROM order_items oi WHERE oi.order_id = o.id)::int AS item_count
       FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
       ${where.length ? "WHERE " + where.join(" AND ") : ""}
       ORDER BY o.id DESC`,
      params,
    );
    res.json(rows.map(orderJson));
  }),
);

app.get(
  "/api/admin/orders/:id",
  requireAuth,
  ah(async (req, res) => {
    const order = await loadOrderDetail(req.params.id);
    if (!order) return res.status(404).json({ error: "Not found" });
    res.json(order);
  }),
);

app.put(
  "/api/admin/orders/:id",
  requireAuth,
  ah(async (req, res) => {
    const status = req.body?.status;
    if (!ORDER_STATUSES.includes(status))
      return res.status(400).json({ error: "Invalid status" });
    // Only a real transition emits a notification event (idempotent anyway via
    // the dedupe key, but this avoids no-op outbox rows).
    const { rows } = await query(
      `UPDATE orders SET status = $2 WHERE id = $1 AND status <> $2
       RETURNING id, customer_id, status, voucher_id, wallet_amount`,
      [req.params.id, status],
    );
    // Cancelling gives the Daily Spin reward back — the customer never got the
    // order it was spent on. It is not re-consumed if the order is reopened, so
    // an admin who reverses a cancellation should check the voucher.
    if (rows[0] && status === "cancelled" && rows[0].voucher_id) {
      await releaseVoucher(rows[0].voucher_id).catch((e) =>
        console.error("[spin] release voucher:", e?.message || e),
      );
    }
    // Cancelling also gives back whatever the wallet paid towards the order —
    // the customer never received it. Idempotent, and deliberately one-way: an
    // admin who reverses a cancellation collects the difference like any other
    // payment rather than having it silently taken again.
    if (rows[0] && status === "cancelled" && Number(rows[0].wallet_amount) > 0) {
      await refundOrderWalletSafe(rows[0].id);
    }
    // AS Wallet. Reconciled rather than awarded, so this is safe on any
    // transition — reaching 'delivered' credits the order, leaving it (a
    // cancellation, a correction back to 'shipped') takes the credit back.
    if (rows[0]) await syncOrderWalletSafe(rows[0].id);
    if (rows[0]) {
      await emitEvent(
        "order_status_changed",
        { orderId: rows[0].id, customerId: rows[0].customer_id, status },
        `order:${rows[0].id}:status:${status}`,
      ).catch((e) =>
        console.error("[notify] emit order_status_changed:", e?.message || e),
      );
    }
    const detail = await loadOrderDetail(req.params.id);
    if (!detail) return res.status(404).json({ error: "Not found" });

    // Email the customer about the new status. Guarded by the same real-
    // transition check as the push, so re-saving the same status never re-sends,
    // and fire-and-forget so a mail outage can never fail the admin's update.
    if (rows[0]) {
      sendOrderStatusEmail(detail, signOrderToken(detail.id))
        .then((r) =>
          console.log(
            r.sent
              ? `[mail] order #${detail.id} → '${status}' email sent to ${detail.email}`
              : `[mail] order #${detail.id} → '${status}' email skipped (${r.reason})`,
          ),
        )
        .catch((e) => console.error("[mail] status email:", e?.message || e));
    }
    res.json(detail);
  }),
);

app.delete(
  "/api/admin/orders/:id",
  requireAuth,
  ah(async (req, res) => {
    const { rows } = await query(
      `DELETE FROM orders WHERE id = $1 RETURNING id`,
      [req.params.id],
    );
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    res.status(204).end();
  }),
);

// ---- Admin customer directory ----
// Sorting and filtering run in SQL rather than the browser: the customer list
// only grows, and a client-side sort would silently order just the page it has.
const CUSTOMER_SORTS = {
  created: "c.created_at",
  name: "lower(NULLIF(c.name, ''))",
  lastLogin: "c.last_login_at",
  logins: "login_count",
  orders: "order_count",
  spent: "total_spent",
  wallet: "wallet_balance",
};

const customerRowJson = (r) => ({
  id: r.id,
  name: r.name || "",
  mobile: r.mobile || "",
  email: r.email || "",
  phone: r.phone || "",
  address: r.address || "",
  createdAt: r.created_at,
  signupMethod: r.signup_method || "unknown",
  lastLoginAt: r.last_login_at,
  lastLoginMethod: r.last_login_method || "",
  loginCount: Number(r.login_count || 0),
  methodsUsed: r.methods_used || [],
  orderCount: Number(r.order_count || 0),
  totalSpent: Number(r.total_spent || 0),
  lastOrderAt: r.last_order_at,
  walletBalance: Number(r.wallet_balance || 0),
});

const loginRowJson = (r) => ({
  id: Number(r.id),
  customerId: r.customer_id,
  method: r.method,
  isSignup: r.is_signup === true,
  ip: r.ip || "",
  userAgent: r.user_agent || "",
  createdAt: r.created_at,
  name: r.name || "",
  email: r.email || "",
  mobile: r.mobile || "",
});

// Aggregates live in subqueries so a customer with no orders and no logins is
// still returned (a plain JOIN + GROUP BY would multiply rows across the two).
const CUSTOMER_SELECT = `
  SELECT c.*,
    (SELECT count(*) FROM customer_logins l WHERE l.customer_id = c.id)::int AS login_count,
    (SELECT array_agg(DISTINCT l.method) FROM customer_logins l WHERE l.customer_id = c.id) AS methods_used,
    (SELECT count(*) FROM orders o WHERE o.customer_id = c.id)::int AS order_count,
    (SELECT COALESCE(sum(o.subtotal + o.delivery_fee + o.vat_amount), 0) FROM orders o WHERE o.customer_id = c.id) AS total_spent,
    (SELECT max(o.created_at) FROM orders o WHERE o.customer_id = c.id) AS last_order_at,
    (SELECT COALESCE(sum(w.amount), 0) FROM wallet_ledger w WHERE w.customer_id = c.id)::numeric AS wallet_balance
  FROM customers c`;

app.get(
  "/api/admin/customers",
  requireAuth,
  ah(async (req, res) => {
    const where = [];
    const params = [];

    const search = String(req.query.search || "").trim();
    if (search) {
      params.push(`%${search}%`);
      const p = `$${params.length}`;
      const clauses = [
        `c.name ILIKE ${p}`,
        `c.email ILIKE ${p}`,
        `c.mobile ILIKE ${p}`,
        `c.phone ILIKE ${p}`,
      ];
      // A mobile is stored digits-only with the country code (96170123456),
      // but staff type it the way it is written down — "70 123 456", the very
      // format this field's own placeholder suggests. Matching the raw string
      // alone finds nothing for that, so compare the digits too.
      const digits = search.replace(/\D/g, "");
      if (digits.length >= 3) {
        params.push(`%${digits}%`);
        const d = `$${params.length}`;
        clauses.push(`regexp_replace(c.mobile, '[^0-9]', '', 'g') ILIKE ${d}`);
        clauses.push(`regexp_replace(c.phone, '[^0-9]', '', 'g') ILIKE ${d}`);
      }
      where.push(`(${clauses.join(" OR ")})`);
    }

    const method = String(req.query.method || "");
    if (SIGNUP_METHODS.includes(method)) {
      params.push(method);
      where.push(`c.signup_method = $${params.length}`);
    }

    if (req.query.hasOrders === "1")
      where.push(`EXISTS (SELECT 1 FROM orders o WHERE o.customer_id = c.id)`);

    const sort = CUSTOMER_SORTS[req.query.sort] || CUSTOMER_SORTS.created;
    const dir = String(req.query.order).toLowerCase() === "asc" ? "ASC" : "DESC";
    const limit = Math.min(Number(req.query.limit) || 500, 2000);

    const { rows } = await query(
      `${CUSTOMER_SELECT}
       ${where.length ? "WHERE " + where.join(" AND ") : ""}
       ORDER BY ${sort} ${dir} NULLS LAST, c.id DESC
       LIMIT ${limit}`,
      params,
    );
    res.json(rows.map(customerRowJson));
  }),
);

// Headline counts for the directory, computed over every customer rather than
// the filtered page so the tiles stay stable while the admin searches.
app.get(
  "/api/admin/customers/stats",
  requireAuth,
  ah(async (_req, res) => {
    const { rows } = await query(
      `SELECT
         (SELECT count(*) FROM customers)::int AS total,
         (SELECT count(*) FROM customers WHERE created_at > now() - interval '30 days')::int AS new30,
         (SELECT count(*) FROM customers WHERE last_login_at > now() - interval '30 days')::int AS active30,
         (SELECT count(*) FROM customer_logins)::int AS logins,
         (SELECT count(DISTINCT customer_id) FROM orders WHERE customer_id IS NOT NULL)::int AS with_orders`,
    );
    const { rows: byMethod } = await query(
      `SELECT signup_method, count(*)::int AS n FROM customers GROUP BY 1`,
    );
    res.json({
      total: rows[0].total,
      new30: rows[0].new30,
      active30: rows[0].active30,
      logins: rows[0].logins,
      withOrders: rows[0].with_orders,
      byMethod: Object.fromEntries(
        byMethod.map((r) => [r.signup_method || "unknown", r.n]),
      ),
    });
  }),
);

// Recent sign-ins across every customer — the "logins" feed.
app.get(
  "/api/admin/customers/logins",
  requireAuth,
  ah(async (req, res) => {
    const where = [];
    const params = [];

    const search = String(req.query.search || "").trim();
    if (search) {
      params.push(`%${search}%`);
      const p = `$${params.length}`;
      where.push(
        `(c.name ILIKE ${p} OR c.email ILIKE ${p} OR c.mobile ILIKE ${p})`,
      );
    }
    const method = String(req.query.method || "");
    if (SIGNUP_METHODS.includes(method)) {
      params.push(method);
      where.push(`l.method = $${params.length}`);
    }
    const limit = Math.min(Number(req.query.limit) || 200, 1000);

    const { rows } = await query(
      `SELECT l.*, c.name, c.email, c.mobile
       FROM customer_logins l JOIN customers c ON c.id = l.customer_id
       ${where.length ? "WHERE " + where.join(" AND ") : ""}
       ORDER BY l.created_at DESC LIMIT ${limit}`,
      params,
    );
    res.json(rows.map(loginRowJson));
  }),
);

app.get(
  "/api/admin/customers/:id",
  requireAuth,
  ah(async (req, res) => {
    const { rows } = await query(`${CUSTOMER_SELECT} WHERE c.id = $1`, [
      req.params.id,
    ]);
    if (!rows[0]) return res.status(404).json({ error: "Not found" });

    const { rows: logins } = await query(
      `SELECT l.*, c.name, c.email, c.mobile
       FROM customer_logins l JOIN customers c ON c.id = l.customer_id
       WHERE l.customer_id = $1 ORDER BY l.created_at DESC LIMIT 50`,
      [req.params.id],
    );
    const { rows: orders } = await query(
      `SELECT id, status, payment_method, payment_status, subtotal, delivery_fee, vat_amount, created_at
       FROM orders WHERE customer_id = $1 ORDER BY id DESC LIMIT 50`,
      [req.params.id],
    );

    res.json({
      ...customerRowJson(rows[0]),
      addresses: Array.isArray(rows[0].addresses) ? rows[0].addresses : [],
      logins: logins.map(loginRowJson),
      orders: orders.map((o) => ({
        id: o.id,
        status: o.status,
        paymentMethod: o.payment_method || "cod",
        paymentStatus: o.payment_status || "unpaid",
        subtotal: Number(o.subtotal || 0),
        deliveryFee: Number(o.delivery_fee || 0),
        vatAmount: Number(o.vat_amount || 0),
        total:
          Number(o.subtotal || 0) +
          Number(o.delivery_fee || 0) +
          Number(o.vat_amount || 0),
        createdAt: o.created_at,
      })),
    });
  }),
);

// Deleting a customer removes the account, not the business record: orders are
// ON DELETE SET NULL, so the sale, its items and the name/address snapshot taken
// at checkout all survive, merely unlinked. Sign-in history, saved
// notifications, device tokens and survey answers cascade away with the row.
app.delete(
  "/api/admin/customers/:id",
  requireAuth,
  ah(async (req, res) => {
    const id = req.params.id;
    // Counted before the delete — afterwards the rows are gone or unlinked.
    const { rows: counts } = await query(
      `SELECT
         (SELECT count(*) FROM orders          WHERE customer_id = $1)::int AS orders,
         (SELECT count(*) FROM customer_logins WHERE customer_id = $1)::int AS logins`,
      [id],
    );
    // Same Apple courtesy as a self-service deletion: withdraw the grant so the
    // customer isn't left with an app in their Apple ID that no longer exists.
    const { rows: appleRows } = await query(
      `SELECT apple_refresh_token, apple_refresh_client FROM customers WHERE id = $1`,
      [id],
    );
    if (appleRows[0]?.apple_refresh_token) {
      await revokeAppleToken(
        appleRows[0].apple_refresh_token,
        appleRows[0].apple_refresh_client,
      );
    }
    const { rows } = await query(
      `DELETE FROM customers WHERE id = $1 RETURNING id, name, mobile, email`,
      [id],
    );
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    console.log(
      `[admin] customer #${rows[0].id} (${rows[0].name || "unnamed"}) deleted — ` +
        `${counts[0].orders} order(s) kept, ${counts[0].logins} sign-in(s) removed`,
    );
    res.json({
      id: rows[0].id,
      ordersKept: counts[0].orders,
      loginsRemoved: counts[0].logins,
    });
  }),
);

app.get(
  "/api/categories",
  optionalAuth,
  ah(async (req, res) => {
    const all = req.admin && req.query.all === "1";
    const { rows } = await query(
      `SELECT * FROM categories ${all ? "" : "WHERE visible = true"} ORDER BY sort, id`,
    );
    res.json(rows.map(categoryJson));
  }),
);

app.post(
  "/api/categories",
  requireAuth,
  ah(async (req, res) => {
    const b = req.body || {};
    const name = (b.name || "").trim();
    if (!name) return res.status(400).json({ error: "name is required" });
    const slug = (b.slug || "").trim() || slugify(name);
    const { rows } = await query(
      `INSERT INTO categories (name, slug, tagline, image_url, parent_id, sort, visible, show_in_nav, show_on_home)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [
        name,
        slug,
        b.tagline || "",
        b.imageUrl || "",
        b.parentId ?? null,
        b.sort ?? 0,
        b.visible ?? true,
        b.showInNav ?? false,
        b.showOnHome ?? false,
      ],
    );
    res.status(201).json(categoryJson(rows[0]));
  }),
);

app.put(
  "/api/categories/:id",
  requireAuth,
  ah(async (req, res) => {
    const b = req.body || {};
    if (b.parentId != null && String(b.parentId) === String(req.params.id)) {
      return res
        .status(400)
        .json({ error: "A category cannot be its own parent" });
    }
    const setsParent = Object.prototype.hasOwnProperty.call(b, "parentId");
    const { rows } = await query(
      `UPDATE categories SET
         name        = COALESCE($2, name),
         slug        = COALESCE($3, slug),
         tagline     = COALESCE($4, tagline),
         image_url   = COALESCE($5, image_url),
         sort        = COALESCE($6, sort),
         visible     = COALESCE($7, visible),
         show_in_nav = COALESCE($8, show_in_nav),
         show_on_home = COALESCE($11, show_on_home),
         parent_id   = CASE WHEN $10 THEN $9 ELSE parent_id END
       WHERE id = $1 RETURNING *`,
      [
        req.params.id,
        b.name ?? null,
        b.slug ?? null,
        b.tagline ?? null,
        b.imageUrl ?? null,
        b.sort ?? null,
        b.visible ?? null,
        b.showInNav ?? null,
        b.parentId ?? null,
        setsParent,
        b.showOnHome ?? null,
      ],
    );
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    res.json(categoryJson(rows[0]));
  }),
);

app.delete(
  "/api/categories/:id",
  requireAuth,
  ah(async (req, res) => {
    await query(`DELETE FROM categories WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  }),
);

app.get(
  "/api/products",
  optionalAuth,
  ah(async (req, res) => {
    const where = [];
    const params = [];
    const includeHidden = req.admin && req.query.all === "1";
    if (!includeHidden) where.push("p.visible = true");
    if (req.query.category) {
      params.push(req.query.category);
      const n = params.length;
      where.push(
        `(c.slug = $${n} OR c.parent_id = (SELECT id FROM categories WHERE slug = $${n}))`,
      );
    }
    if (req.query.featured === "1" || req.query.featured === "true") {
      where.push("p.featured = true");
    }
    // Price bounds, for "under $700" style filtering (the shopping assistant
    // leans on this). Filter on the price the shopper actually pays — the SQL
    // mirrors salePrice() above, so a discounted item is matched at its sale
    // price, not its pre-discount one.
    const priceBound = (v) => {
      if (v === undefined || v === "") return null;
      const n = Number(v);
      return Number.isFinite(n) && n >= 0 ? n : null;
    };
    const minPrice = priceBound(req.query.minPrice);
    const maxPrice = priceBound(req.query.maxPrice);
    // A price-hidden product has no price to compare, so it cannot satisfy a
    // range — matching one on its hidden figure would drop an unpriced item
    // into "under $500". Mirrors the same rule in lib/catalogFilters.js.
    if (minPrice !== null || maxPrice !== null) {
      where.push(`p.call_for_price = false`);
    }
    if (minPrice !== null) {
      params.push(minPrice);
      where.push(`${EFFECTIVE_PRICE} >= $${params.length}`);
    }
    if (maxPrice !== null) {
      params.push(maxPrice);
      where.push(`${EFFECTIVE_PRICE} <= $${params.length}`);
    }
    const tokens = req.query.search
      ? pushSearchWhere(req.query.search, where, params)
      : [];
    // Browse order puts "call for price" products last. They carry no price, so
    // wherever a shopper is just looking at what we sell (shop all, a category,
    // the homepage rows, the app) a wall of "Call for price" cards at the top is
    // the worst possible opening — the priced catalog goes first and these
    // follow. A search is ranked by relevance instead: someone who typed
    // "iPad Pro" wants the iPad, priced or not. The admin list keeps its own
    // (sort, id) order — staff sort their catalog by hand and a reshuffle there
    // would just hide products they are looking for.
    const browseOrder = req.admin
      ? "p.sort, p.id"
      : req.query.sort === "newest"
        ? "p.call_for_price, p.id DESC"
        : "p.call_for_price, p.sort, p.id";
    const orderBy = tokens.length
      ? `${pushSearchRank(tokens, params)}, ${SEARCH_TIEBREAK}`
      : browseOrder;
    // ?images=all returns every product photo instead of just the first —
    // what the Google Merchant feed needs for additional_image_link.
    const select = req.query.images === "all" ? LIST_SELECT_GALLERY : LIST_SELECT;
    let sql = `${select} ${where.length ? "WHERE " + where.join(" AND ") : ""} ORDER BY ${orderBy}`;
    if (req.query.limit) {
      params.push(Number(req.query.limit) || 24);
      sql += ` LIMIT $${params.length}`;
    }
    const { rows } = await query(sql, params);
    res.json(rows.map((r) => productJson(r, Boolean(req.admin))));
  }),
);

// ---- Google Merchant Center feed ----
// https://store-api.as.com.lb/api/google-merchant.xml — the URL Merchant Center
// fetches. It used to be served by the storefront on Vercel
// (store.as.com.lb/google-merchant.xml, which now redirects here), and that
// broke the day the catalogue went from ~1,400 to ~11,000 products: the feed
// grew to ~15 MB, a Vercel Function may answer with at most 4.5 MB, every
// hourly rebuild failed, and Vercel kept serving the last copy that fitted —
// so Google never saw the new products and kept stale prices for the old
// ones. Nothing here has a size limit, and the database is in the next room.
//
// The XML itself is still built by the storefront's own code
// (src/lib/merchantFeed.js, via merchant.js), imported from the same clone —
// the store API always runs inside it (see CLAUDE.md, deploy) — so the feed
// and the product pages' JSON-LD keep ONE derivation of price, availability
// and identifiers. Google compares them and calls a mismatch misrepresentation.
//
// Prices go out WITH VAT (settings.vat_percent): Google requires the
// tax-inclusive price for Lebanon, and the website shows it.
const MERCHANT_FEED_TTL_MS = 15 * 60 * 1000;
let merchantFeed = null; // { xml, builtAt, included }
let merchantFeedBuild = null; // the in-flight build, shared by concurrent requests

async function buildGoogleMerchantFeed() {
  const { buildMerchantFeed } = await import("../../src/lib/merchantFeed.js");
  const [products, categories, settings] = await Promise.all([
    query(
      `${LIST_SELECT_GALLERY} WHERE p.visible = true ORDER BY p.call_for_price, p.sort, p.id`,
    ),
    query(`SELECT * FROM categories WHERE visible = true ORDER BY sort, id`),
    query(`SELECT vat_percent FROM settings WHERE id = 1`),
  ]);
  const list = products.rows.map((r) => productJson(r, false));
  // An empty catalogue is never a real answer (the store sells thousands of
  // products), and submitting an empty feed would delist every offer in the
  // account. Refuse, so Google keeps its last good copy.
  if (!list.length) throw new Error("no visible products");
  const byId = new Map(
    categories.rows.map((r) => {
      const c = categoryJson(r);
      return [c.id, { id: c.id, name: c.name, parentId: c.parentId ?? null }];
    }),
  );
  const { xml, included, excluded, errors } = buildMerchantFeed(list, byId, {
    title: "AS Store — product feed",
    link: "https://store.as.com.lb",
    description: "Products available to order from AS Store, delivered across Lebanon.",
    vat: { percent: Number(settings.rows[0]?.vat_percent ?? 0) },
  });
  console.log(
    `[merchant-feed] built: ${included} offers, ${errors} errors, excluded ${JSON.stringify(excluded)}`,
  );
  return { xml, builtAt: Date.now(), included };
}

app.get(
  "/api/google-merchant.xml",
  ah(async (req, res) => {
    const fresh = merchantFeed && Date.now() - merchantFeed.builtAt < MERCHANT_FEED_TTL_MS;
    if (!fresh) {
      merchantFeedBuild ||= buildGoogleMerchantFeed().finally(() => {
        merchantFeedBuild = null;
      });
      try {
        merchantFeed = await merchantFeedBuild;
      } catch (e) {
        console.error("[merchant-feed]", e);
        // A stale feed beats none: it is at most one TTL behind.
        if (!merchantFeed) {
          return res
            .status(503)
            .type("text/plain")
            .set("Cache-Control", "no-store")
            .send("Product feed unavailable");
        }
      }
    }
    res
      .type("application/xml; charset=utf-8")
      .set("Cache-Control", "public, max-age=900")
      .set("Last-Modified", new Date(merchantFeed.builtAt).toUTCString())
      .send(merchantFeed.xml);
  }),
);

// Autocomplete for the storefront search dialog: the top-ranked products plus
// the categories and brands whose names match, in one round-trip so the
// dropdown never has to fan out three requests per keystroke.
app.get(
  "/api/search/suggest",
  ah(async (req, res) => {
    const q = String(req.query.q || "").trim();
    const limit = Math.min(Math.max(Number(req.query.limit) || 6, 1), 12);
    const tokens = searchTokens(q);
    if (!tokens.length) {
      return res.json({
        query: q,
        products: [],
        categories: [],
        brands: [],
        total: 0,
      });
    }

    const patterns = tokens.map((t) => `%${likeEscape(t)}%`);
    const where = [
      "p.visible = true",
      ...tokens.map((_, i) => `${SEARCH_HAYSTACK} ILIKE $${i + 1}`),
    ].join(" AND ");

    const listParams = [...patterns];
    const rank = pushSearchRank(tokens, listParams);
    listParams.push(limit);

    // Facets match on ANY token so "burago f1" still surfaces the Burago brand.
    const facetSql = (table) => `
      SELECT t.*, (SELECT COUNT(*)::int FROM products p
                   WHERE p.${table === "categories" ? "category_id" : "brand_id"} = t.id
                     AND p.visible = true) AS product_count
      FROM ${table} t
      WHERE t.visible = true AND t.name ILIKE ANY($1::text[])
      ORDER BY t.sort, t.id LIMIT 4`;

    const [list, count, cats, brands] = await Promise.all([
      query(
        `${LIST_SELECT} WHERE ${where}
         ORDER BY ${rank}, ${SEARCH_TIEBREAK}
         LIMIT $${listParams.length}`,
        listParams,
      ),
      query(
        `SELECT COUNT(*)::int AS n FROM products p
         LEFT JOIN categories c ON c.id = p.category_id
         LEFT JOIN brands b ON b.id = p.brand_id
         WHERE ${where}`,
        patterns,
      ),
      query(facetSql("categories"), [patterns]),
      query(facetSql("brands"), [patterns]),
    ]);

    res.json({
      query: q,
      total: count.rows[0]?.n || 0,
      products: list.rows.map(productJson),
      categories: cats.rows.map((r) => ({
        ...categoryJson(r),
        productCount: r.product_count,
      })),
      brands: brands.rows.map((r) => ({
        ...brandJson(r),
        productCount: r.product_count,
      })),
    });
  }),
);

app.get(
  "/api/products/id/:id",
  optionalAuth,
  ah(async (req, res) => {
    const { rows } = await query(`${DETAIL_SELECT} WHERE p.id = $1`, [
      req.params.id,
    ]);
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    res.json(productJson(rows[0], Boolean(req.admin)));
  }),
);

app.get(
  "/api/products/:slug",
  optionalAuth,
  ah(async (req, res) => {
    const { rows } = await query(`${DETAIL_SELECT} WHERE p.slug = $1`, [
      req.params.slug,
    ]);
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    res.json(productJson(rows[0], Boolean(req.admin)));
  }),
);

app.post(
  "/api/products",
  requireAuth,
  ah(async (req, res) => {
    const b = req.body || {};
    const name = (b.name || "").trim();
    if (!name) return res.status(400).json({ error: "name is required" });
    const slug = (b.slug || "").trim() || slugify(name);
    const { rows } = await query(
      `INSERT INTO products
         (name, slug, tagline, description, specs, price, old_price, category_id, brand_id,
          colors, stock, is_new, featured, visible, sort, call_for_price, gtin, mpn,
          exclusive, min_qty, max_qty, qty_step)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10::jsonb,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
       RETURNING *`,
      [
        name,
        slug,
        b.tagline || "",
        b.description || "",
        JSON.stringify(Array.isArray(b.specs) ? b.specs : []),
        b.price ?? 0,
        b.oldPrice ?? null,
        b.categoryId ?? null,
        b.brandId ?? null,
        JSON.stringify(Array.isArray(b.colors) ? b.colors : []),
        b.stock ?? 0,
        b.isNew ?? false,
        b.featured ?? false,
        b.visible ?? true,
        b.sort ?? 0,
        b.callForPrice ?? false,
        normalizeGtin(b.gtin),
        String(b.mpn ?? "").trim(),
        b.exclusive ?? false,
        // Null rather than a number, so a product that never asked for its own
        // bounds keeps following the store default wherever that ends up.
        b.minQty ?? null,
        b.maxQty ?? null,
        b.qtyStep ?? null,
      ],
    );
    if (Array.isArray(b.images)) {
      for (let i = 0; i < b.images.length; i++) {
        const url =
          typeof b.images[i] === "string" ? b.images[i] : b.images[i]?.url;
        if (url) {
          await query(
            `INSERT INTO product_images (product_id, url, alt, sort)
             VALUES ($1,$2,$3,$4) ON CONFLICT (product_id, url) DO NOTHING`,
            [rows[0].id, url, name, i],
          );
        }
      }
    }
    const { rows: full } = await query(`${DETAIL_SELECT} WHERE p.id = $1`, [
      rows[0].id,
    ]);
    res.status(201).json(productJson(full[0], true));
  }),
);

app.put(
  "/api/products/:id",
  requireAuth,
  ah(async (req, res) => {
    const b = req.body || {};
    const sets = [];
    const params = [req.params.id];
    for (const [key, col] of Object.entries(PRODUCT_COLS)) {
      if (!(key in b)) continue;
      if (key === "colors" || key === "specs") {
        params.push(JSON.stringify(Array.isArray(b[key]) ? b[key] : []));
        sets.push(`${col} = $${params.length}::jsonb`);
      } else if (key === "gtin") {
        // Throws 400 on a number that isn't a barcode, rather than storing it.
        params.push(normalizeGtin(b[key]));
        sets.push(`${col} = $${params.length}`);
      } else if (key === "mpn") {
        params.push(String(b[key] ?? "").trim());
        sets.push(`${col} = $${params.length}`);
      } else {
        params.push(b[key]);
        sets.push(`${col} = $${params.length}`);
      }
    }
    if (sets.length === 0)
      return res.status(400).json({ error: "No fields to update" });
    const { rows } = await query(
      `UPDATE products SET ${sets.join(", ")} WHERE id = $1 RETURNING id`,
      params,
    );
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    const { rows: full } = await query(`${DETAIL_SELECT} WHERE p.id = $1`, [
      rows[0].id,
    ]);
    res.json(productJson(full[0], true));
  }),
);

// Flip "call for price" on a whole selection at once. Marking every Apple
// laptop one product at a time is the difference between the feature being used
// and not, so this is one statement rather than N requests from the browser.
// The two-segment path keeps it clear of "/api/products/:id", which only ever
// matches a single segment.
app.put(
  "/api/products/bulk/call-for-price",
  requireAuth,
  ah(async (req, res) => {
    const ids = (Array.isArray(req.body?.ids) ? req.body.ids : [])
      .map(Number)
      .filter(Number.isInteger);
    const on = Boolean(req.body?.callForPrice);
    if (!ids.length) return res.status(400).json({ error: "No products selected" });
    const { rows } = await query(
      `UPDATE products SET call_for_price = $2 WHERE id = ANY($1::int[]) RETURNING id`,
      [ids, on],
    );
    res.json({ updated: rows.length, callForPrice: on });
  }),
);

app.delete(
  "/api/products/:id",
  requireAuth,
  ah(async (req, res) => {
    await query(`DELETE FROM products WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  }),
);

// ---- Product images ----
app.get(
  "/api/products/:id/images",
  requireAuth,
  ah(async (req, res) => {
    const { rows } = await query(
      `SELECT id, url, alt, sort FROM product_images WHERE product_id = $1 ORDER BY sort, id`,
      [req.params.id],
    );
    res.json(
      rows.map((r) => ({ id: r.id, url: r.url, alt: r.alt, sort: r.sort })),
    );
  }),
);

app.post(
  "/api/products/:id/images",
  requireAuth,
  ah(async (req, res) => {
    const b = req.body || {};
    if (!b.url) return res.status(400).json({ error: "url is required" });
    const { rows } = await query(
      `INSERT INTO product_images (product_id, url, alt, sort)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (product_id, url) DO UPDATE SET alt = EXCLUDED.alt, sort = EXCLUDED.sort
       RETURNING *`,
      [req.params.id, b.url, b.alt || "", b.sort ?? 0],
    );
    res.status(201).json({
      id: rows[0].id,
      url: rows[0].url,
      alt: rows[0].alt,
      sort: rows[0].sort,
    });
  }),
);

app.delete(
  "/api/products/:id/images/:imageId",
  requireAuth,
  ah(async (req, res) => {
    await query(
      `DELETE FROM product_images WHERE id = $1 AND product_id = $2`,
      [req.params.imageId, req.params.id],
    );
    res.json({ ok: true });
  }),
);

// ========================= Brands =========================
app.get(
  "/api/brands",
  optionalAuth,
  ah(async (req, res) => {
    const all = req.admin && req.query.all === "1";
    const { rows } = await query(
      `SELECT * FROM brands ${all ? "" : "WHERE visible = true"} ORDER BY sort, name`,
    );
    res.json(rows.map(brandJson));
  }),
);

app.post(
  "/api/brands",
  requireAuth,
  ah(async (req, res) => {
    const b = req.body || {};
    const name = (b.name || "").trim();
    if (!name) return res.status(400).json({ error: "name is required" });
    const slug = (b.slug || "").trim() || slugify(name);
    const { rows } = await query(
      `INSERT INTO brands (name, slug, image_url, sort, visible)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [name, slug, b.imageUrl || "", b.sort ?? 0, b.visible ?? true],
    );
    res.status(201).json(brandJson(rows[0]));
  }),
);

app.put(
  "/api/brands/:id",
  requireAuth,
  ah(async (req, res) => {
    const b = req.body || {};
    const { rows } = await query(
      `UPDATE brands SET
         name      = COALESCE($2, name),
         slug      = COALESCE($3, slug),
         image_url = COALESCE($4, image_url),
         sort      = COALESCE($5, sort),
         visible   = COALESCE($6, visible)
       WHERE id = $1 RETURNING *`,
      [
        req.params.id,
        b.name ?? null,
        b.slug ?? null,
        b.imageUrl ?? null,
        b.sort ?? null,
        b.visible ?? null,
      ],
    );
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    res.json(brandJson(rows[0]));
  }),
);

app.delete(
  "/api/brands/:id",
  requireAuth,
  ah(async (req, res) => {
    await query(`DELETE FROM brands WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  }),
);

const SALE_SCOPES = ["all", "category", "brand", "products"];

const saleJson = (r) => ({
  id: r.id,
  name: r.name,
  percent: r.percent,
  scope: r.scope,
  categoryId: r.category_id,
  brandId: r.brand_id,
  productIds: Array.isArray(r.product_ids) ? r.product_ids : [],
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  active: r.active,
  createdAt: r.created_at,
});

// Validate + normalize a sale payload; returns { error } or the clean values.
function cleanSale(b, { partial = false } = {}) {
  const out = {};
  if (!partial || "name" in b) {
    out.name = (b.name || "").trim();
    if (!out.name) return { error: "name is required" };
  }
  if (!partial || "percent" in b) {
    const pct = Math.round(Number(b.percent));
    if (!Number.isFinite(pct) || pct < 1 || pct > 90) {
      return { error: "percent must be between 1 and 90" };
    }
    out.percent = pct;
  }
  if (!partial || "scope" in b) {
    if (!SALE_SCOPES.includes(b.scope)) return { error: "Invalid scope" };
    out.scope = b.scope;
  }
  if ("categoryId" in b) out.categoryId = b.categoryId || null;
  if ("brandId" in b) out.brandId = b.brandId || null;
  if ("productIds" in b) {
    out.productIds = (Array.isArray(b.productIds) ? b.productIds : [])
      .map(Number)
      .filter(Boolean);
  }
  if ("startsAt" in b) out.startsAt = b.startsAt || null;
  if ("endsAt" in b) out.endsAt = b.endsAt || null;
  if ("active" in b) out.active = Boolean(b.active);
  return { values: out };
}

app.get(
  "/api/sales",
  requireAuth,
  ah(async (req, res) => {
    const { rows } = await query(`SELECT * FROM sales ORDER BY id DESC`);
    res.json(rows.map(saleJson));
  }),
);

app.post(
  "/api/sales",
  requireAuth,
  ah(async (req, res) => {
    const { error, values: v } = cleanSale(req.body || {});
    if (error) return res.status(400).json({ error });
    const { rows } = await query(
      `INSERT INTO sales (name, percent, scope, category_id, brand_id, product_ids, starts_at, ends_at, active)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9) RETURNING *`,
      [
        v.name,
        v.percent,
        v.scope,
        v.categoryId ?? null,
        v.brandId ?? null,
        JSON.stringify(v.productIds ?? []),
        v.startsAt ?? null,
        v.endsAt ?? null,
        v.active ?? true,
      ],
    );
    res.status(201).json(saleJson(rows[0]));
  }),
);

app.put(
  "/api/sales/:id",
  requireAuth,
  ah(async (req, res) => {
    const { error, values: v } = cleanSale(req.body || {}, { partial: true });
    if (error) return res.status(400).json({ error });
    const cols = {
      name: "name",
      percent: "percent",
      scope: "scope",
      categoryId: "category_id",
      brandId: "brand_id",
      productIds: "product_ids",
      startsAt: "starts_at",
      endsAt: "ends_at",
      active: "active",
    };
    const sets = [];
    const params = [req.params.id];
    for (const [key, col] of Object.entries(cols)) {
      if (!(key in v)) continue;
      if (key === "productIds") {
        params.push(JSON.stringify(v.productIds));
        sets.push(`${col} = $${params.length}::jsonb`);
      } else {
        params.push(v[key]);
        sets.push(`${col} = $${params.length}`);
      }
    }
    if (sets.length === 0)
      return res.status(400).json({ error: "No fields to update" });
    const { rows } = await query(
      `UPDATE sales SET ${sets.join(", ")} WHERE id = $1 RETURNING *`,
      params,
    );
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    res.json(saleJson(rows[0]));
  }),
);

app.delete(
  "/api/sales/:id",
  requireAuth,
  ah(async (req, res) => {
    await query(`DELETE FROM sales WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  }),
);

// ========================= Settings =========================
app.get(
  "/api/settings",
  ah(async (req, res) => {
    await query(
      `INSERT INTO settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`,
    );
    const { rows } = await query(`SELECT * FROM settings WHERE id = 1`);
    res.json(settingsJson(rows[0]));
  }),
);

app.put(
  "/api/settings",
  requireAuth,
  ah(async (req, res) => {
    const b = req.body || {};
    await query(
      `INSERT INTO settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`,
    );
    const { rows } = await query(
      `UPDATE settings SET
         store_name           = COALESCE($1, store_name),
         announcement_enabled = COALESCE($2, announcement_enabled),
         announcement_text    = COALESCE($3, announcement_text),
         contact_email        = COALESCE($4, contact_email),
         contact_phone        = COALESCE($5, contact_phone),
         contact_whatsapp     = COALESCE($6, contact_whatsapp),
         contact_address      = COALESCE($7, contact_address),
         socials              = COALESCE($8::jsonb, socials),
         nav_links            = COALESCE($9::jsonb, nav_links),
         footer_groups        = COALESCE($10::jsonb, footer_groups),
         showcase_bg          = COALESCE($11, showcase_bg),
         nav_logo_size        = COALESCE($12, nav_logo_size),
         published            = COALESCE($13, published),
         nav_logo_size_mobile = COALESCE($14, nav_logo_size_mobile),
         home_new_enabled     = COALESCE($15, home_new_enabled),
         home_new_eyebrow     = COALESCE($16, home_new_eyebrow),
         home_new_heading     = COALESCE($17, home_new_heading),
         home_new_source      = COALESCE($18, home_new_source),
         home_new_category_id = CASE WHEN $19::boolean THEN $20 ELSE home_new_category_id END,
         home_new_count       = COALESCE($21, home_new_count),
         login_button_label   = COALESCE($22, login_button_label),
         login_button_logo    = COALESCE($23, login_button_logo),
         login_button_weight  = COALESCE($24, login_button_weight),
         delivery_fee         = COALESCE($25, delivery_fee),
         free_delivery_over   = COALESCE($26, free_delivery_over),
         tracking_enabled          = COALESCE($27, tracking_enabled),
         ga4_id                    = COALESCE($28, ga4_id),
         ads_conversion_id         = COALESCE($29, ads_conversion_id),
         ads_purchase_label        = COALESCE($30, ads_purchase_label),
         ads_begin_checkout_label  = COALESCE($31, ads_begin_checkout_label),
         ads_add_to_cart_label     = COALESCE($32, ads_add_to_cart_label),
         vat_percent               = COALESCE($33, vat_percent),
         call_for_price_label      = COALESCE($34, call_for_price_label),
         call_for_price_button     = COALESCE($35, call_for_price_button),
         call_for_price_note       = COALESCE($36, call_for_price_note),
         call_for_price_message    = COALESCE($37, call_for_price_message),
         call_for_price_url        = COALESCE($38, call_for_price_url),
         opening_hours             = COALESCE($39::jsonb, opening_hours),
         christmas                 = COALESCE($40::jsonb, christmas)
       WHERE id = 1 RETURNING *`,
      [
        b.storeName ?? null,
        b.announcement?.enabled ?? null,
        b.announcement?.text ?? null,
        b.contact?.email ?? null,
        b.contact?.phone ?? null,
        b.contact?.whatsapp ?? null,
        b.contact?.address ?? null,
        b.socials ? JSON.stringify(b.socials) : null,
        b.navLinks ? JSON.stringify(b.navLinks) : null,
        b.footerGroups ? JSON.stringify(b.footerGroups) : null,
        b.showcaseBg ?? null,
        b.navLogoSize ?? null,
        b.published ?? null,
        b.navLogoSizeMobile ?? null,
        b.homeNew?.enabled ?? null,
        b.homeNew?.eyebrow ?? null,
        b.homeNew?.heading ?? null,
        b.homeNew?.source ?? null,
        // $19 = whether homeNew.categoryId was provided (so null can clear it);
        // $20 = the value (may be null).
        b.homeNew && "categoryId" in b.homeNew,
        b.homeNew?.categoryId ?? null,
        b.homeNew?.count ?? null,
        b.loginButton?.label ?? null,
        b.loginButton?.logo ?? null,
        // Whitelisted: this class name goes straight into the button's markup.
        LOGIN_BUTTON_WEIGHTS.includes(b.loginButton?.weight)
          ? b.loginButton.weight
          : null,
        // Money: clamp to non-negative so a typo can never credit an order.
        nonNegativeMoney(b.delivery?.fee),
        nonNegativeMoney(b.delivery?.freeOver),
        // Google tags — shape-checked; a bad value throws a 400 (see tagValue).
        b.tracking?.enabled ?? null,
        tagValue(b.tracking?.ga4Id, "ga4Id", "Measurement ID"),
        tagValue(b.tracking?.adsConversionId, "adsConversionId", "Conversion ID"),
        tagValue(b.tracking?.adsPurchaseLabel, "label", "Purchase label"),
        tagValue(b.tracking?.adsBeginCheckoutLabel, "label", "Begin-checkout label"),
        tagValue(b.tracking?.adsAddToCartLabel, "label", "Add-to-cart label"),
        // Rate: clamped to 0–100 for the same reason the money fields are
        // clamped — a typo here multiplies every order.
        percentValue(b.vat?.percent),
        b.callForPrice?.label ?? null,
        b.callForPrice?.button ?? null,
        b.callForPrice?.note ?? null,
        b.callForPrice?.message ?? null,
        b.callForPrice?.url ?? null,
        openingHoursValue(b.hours),
        // Absent = keep it, so an admin tab opened before the field existed
        // cannot switch Christmas off by saving the rest of the settings.
        christmasValue(b.christmas),
      ],
    );
    res.json(settingsJson(rows[0]));
  }),
);

// ========================= Popup =========================
// Promotions / offers / announcements modal, shown by the storefront and the
// mobile app. Content, targeting, schedule, behavior and style are all admin
// controlled; `updated_at` is the version clients store as "seen".

const POPUP_TRIGGERS = ["load", "scroll"];
const POPUP_FREQUENCIES = ["once", "daily", "always"];
// "christmas" draws its own artwork (ornaments on the season's colour) above
// the copy, so it needs no image. Clients that predate it show a text card.
const POPUP_LAYOUTS = ["card", "banner", "text", "christmas"];
const POPUP_THEMES = ["light", "dark"];

const popupJson = (r) => ({
  enabled: Boolean(r.enabled),
  showOnWeb: r.show_on_web ?? true,
  showOnApp: r.show_on_app ?? true,
  eyebrow: r.eyebrow || "",
  title: r.title || "",
  body: r.body || "",
  image: r.image_url || "",
  link: r.link_url || "",
  linkLabel: r.link_label || "",
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  trigger: POPUP_TRIGGERS.includes(r.trigger_type) ? r.trigger_type : "load",
  delaySeconds: r.delay_seconds ?? 2,
  scrollPercent: r.scroll_percent ?? 40,
  frequency: POPUP_FREQUENCIES.includes(r.frequency) ? r.frequency : "once",
  layout: POPUP_LAYOUTS.includes(r.layout) ? r.layout : "card",
  theme: POPUP_THEMES.includes(r.theme) ? r.theme : "light",
  accentColor: r.accent_color || "#A41E22",
  // The version clients remember as "seen" — changes on every admin save.
  version: r.updated_at ? new Date(r.updated_at).toISOString() : "0",
});

// Public: what visitors should (maybe) see. Disabled or out-of-window popups
// return null so no draft content ever leaks; each surface still checks its
// own showOnWeb/showOnApp flag client-side.
app.get(
  "/api/popup",
  ah(async (_req, res) => {
    const { rows } = await query(`SELECT * FROM popup WHERE id = 1`);
    const r = rows[0];
    const now = Date.now();
    const live =
      r &&
      r.enabled &&
      (!r.starts_at || new Date(r.starts_at).getTime() <= now) &&
      (!r.ends_at || new Date(r.ends_at).getTime() > now) &&
      (r.title || r.body || r.image_url);
    res.json(live ? popupJson(r) : null);
  }),
);

// Admin: always the full row, so the editor can work on a disabled draft.
app.get(
  "/api/admin/popup",
  requireAuth,
  ah(async (_req, res) => {
    await query(`INSERT INTO popup (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
    const { rows } = await query(`SELECT * FROM popup WHERE id = 1`);
    res.json(popupJson(rows[0]));
  }),
);

app.put(
  "/api/admin/popup",
  requireAuth,
  ah(async (req, res) => {
    const b = req.body || {};
    const clamp = (v, lo, hi) =>
      Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Math.round(Number(v)))) : null;
    const oneOf = (v, list) => (list.includes(v) ? v : null);
    const ts = (v) => {
      if (v === null || v === "") return null; // explicit clear
      const d = new Date(v);
      return Number.isNaN(d.getTime()) ? null : d.toISOString();
    };
    await query(`INSERT INTO popup (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
    const { rows } = await query(
      `UPDATE popup SET
         enabled        = COALESCE($1, enabled),
         show_on_web    = COALESCE($2, show_on_web),
         show_on_app    = COALESCE($3, show_on_app),
         eyebrow        = COALESCE($4, eyebrow),
         title          = COALESCE($5, title),
         body           = COALESCE($6, body),
         image_url      = COALESCE($7, image_url),
         link_url       = COALESCE($8, link_url),
         link_label     = COALESCE($9, link_label),
         starts_at      = CASE WHEN $10::boolean THEN $11::timestamptz ELSE starts_at END,
         ends_at        = CASE WHEN $12::boolean THEN $13::timestamptz ELSE ends_at END,
         trigger_type   = COALESCE($14, trigger_type),
         delay_seconds  = COALESCE($15, delay_seconds),
         scroll_percent = COALESCE($16, scroll_percent),
         frequency      = COALESCE($17, frequency),
         layout         = COALESCE($18, layout),
         theme          = COALESCE($19, theme),
         accent_color   = COALESCE($20, accent_color),
         updated_at     = now()
       WHERE id = 1 RETURNING *`,
      [
        typeof b.enabled === "boolean" ? b.enabled : null,
        typeof b.showOnWeb === "boolean" ? b.showOnWeb : null,
        typeof b.showOnApp === "boolean" ? b.showOnApp : null,
        typeof b.eyebrow === "string" ? b.eyebrow.slice(0, 60) : null,
        typeof b.title === "string" ? b.title.slice(0, 120) : null,
        typeof b.body === "string" ? b.body.slice(0, 1000) : null,
        typeof b.image === "string" ? b.image : null,
        typeof b.link === "string" ? b.link.slice(0, 500) : null,
        typeof b.linkLabel === "string" ? b.linkLabel.slice(0, 60) : null,
        // $10/$12 = "was the field provided" so an explicit null clears the bound.
        "startsAt" in b,
        "startsAt" in b ? ts(b.startsAt) : null,
        "endsAt" in b,
        "endsAt" in b ? ts(b.endsAt) : null,
        oneOf(b.trigger, POPUP_TRIGGERS),
        clamp(b.delaySeconds, 0, 120),
        clamp(b.scrollPercent, 1, 100),
        oneOf(b.frequency, POPUP_FREQUENCIES),
        oneOf(b.layout, POPUP_LAYOUTS),
        oneOf(b.theme, POPUP_THEMES),
        /^#[0-9a-fA-F]{6}$/.test(b.accentColor || "") ? b.accentColor : null,
      ],
    );
    res.json(popupJson(rows[0]));
  }),
);

// ========================= Pages =========================
app.get(
  "/api/pages",
  optionalAuth,
  ah(async (req, res) => {
    const all = req.admin && req.query.all === "1";
    const { rows } = await query(
      `SELECT * FROM pages ${all ? "" : "WHERE visible = true"} ORDER BY sort, id`,
    );
    res.json(rows.map(pageJson));
  }),
);

app.get(
  "/api/pages/:slug",
  ah(async (req, res) => {
    const { rows } = await query(`SELECT * FROM pages WHERE slug = $1`, [
      req.params.slug,
    ]);
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    res.json(pageJson(rows[0]));
  }),
);

app.post(
  "/api/pages",
  requireAuth,
  ah(async (req, res) => {
    const b = req.body || {};
    const title = (b.title || "").trim();
    if (!title) return res.status(400).json({ error: "title is required" });
    const slug = (b.slug || "").trim() || slugify(title);
    const { rows } = await query(
      `INSERT INTO pages (slug, title, body, visible, sort)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [slug, title, b.body || "", b.visible ?? true, b.sort ?? 0],
    );
    res.status(201).json(pageJson(rows[0]));
  }),
);

app.put(
  "/api/pages/:id",
  requireAuth,
  ah(async (req, res) => {
    const b = req.body || {};
    const { rows } = await query(
      `UPDATE pages SET
         slug    = COALESCE($2, slug),
         title   = COALESCE($3, title),
         body    = COALESCE($4, body),
         visible = COALESCE($5, visible),
         sort    = COALESCE($6, sort)
       WHERE id = $1 RETURNING *`,
      [
        req.params.id,
        b.slug ?? null,
        b.title ?? null,
        b.body ?? null,
        b.visible ?? null,
        b.sort ?? null,
      ],
    );
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    res.json(pageJson(rows[0]));
  }),
);

app.delete(
  "/api/pages/:id",
  requireAuth,
  ah(async (req, res) => {
    await query(`DELETE FROM pages WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  }),
);

// ========================= Homepage sections =========================
// Public: visible blocks in order. Authed + ?all=1 includes hidden ones.
app.get(
  "/api/homepage-sections",
  optionalAuth,
  ah(async (req, res) => {
    const all = req.admin && req.query.all === "1";
    const { rows } = await query(
      `SELECT * FROM homepage_sections ${all ? "" : "WHERE visible = true"} ORDER BY sort, id`,
    );
    res.json(rows.map(sectionJson));
  }),
);

app.post(
  "/api/homepage-sections",
  requireAuth,
  ah(async (req, res) => {
    const b = req.body || {};
    const type = (b.type || "").trim();
    if (!type) return res.status(400).json({ error: "type is required" });
    // New blocks go to the end unless a sort is given.
    const { rows: mx } = await query(
      `SELECT COALESCE(MAX(sort), 0) + 1 AS next FROM homepage_sections`,
    );
    const { rows } = await query(
      `INSERT INTO homepage_sections
         (type, eyebrow, heading, subheading, body, image_url, bg, text_theme, settings, visible, sort)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11) RETURNING *`,
      [
        type,
        b.eyebrow || "",
        b.heading || "",
        b.subheading || "",
        b.body || "",
        b.imageUrl || "",
        b.bg || "",
        b.textTheme || "auto",
        JSON.stringify(
          b.settings && typeof b.settings === "object" ? b.settings : {},
        ),
        b.visible ?? true,
        b.sort ?? mx[0].next,
      ],
    );
    res.status(201).json(sectionJson(rows[0]));
  }),
);

// Reorder: body { ids: [...] } -> sort follows array order. Defined as its own
// path so it never collides with PUT /:id.
app.post(
  "/api/homepage-sections/reorder",
  requireAuth,
  ah(async (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    for (let i = 0; i < ids.length; i++) {
      await query(`UPDATE homepage_sections SET sort = $2 WHERE id = $1`, [
        ids[i],
        i + 1,
      ]);
    }
    const { rows } = await query(
      `SELECT * FROM homepage_sections ORDER BY sort, id`,
    );
    res.json(rows.map(sectionJson));
  }),
);

app.put(
  "/api/homepage-sections/:id",
  requireAuth,
  ah(async (req, res) => {
    const b = req.body || {};
    const sets = [];
    const params = [req.params.id];
    for (const [key, col] of Object.entries(SECTION_COLS)) {
      if (!(key in b)) continue;
      if (key === "settings") {
        params.push(
          JSON.stringify(
            b.settings && typeof b.settings === "object" ? b.settings : {},
          ),
        );
        sets.push(`settings = $${params.length}::jsonb`);
      } else {
        params.push(b[key]);
        sets.push(`${col} = $${params.length}`);
      }
    }
    if (sets.length === 0)
      return res.status(400).json({ error: "No fields to update" });
    const { rows } = await query(
      `UPDATE homepage_sections SET ${sets.join(", ")} WHERE id = $1 RETURNING *`,
      params,
    );
    if (!rows[0]) return res.status(404).json({ error: "Not found" });
    res.json(sectionJson(rows[0]));
  }),
);

app.delete(
  "/api/homepage-sections/:id",
  requireAuth,
  ah(async (req, res) => {
    await query(`DELETE FROM homepage_sections WHERE id = $1`, [req.params.id]);
    res.json({ ok: true });
  }),
);

// ========================= Uploads =========================
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const base = slugify(path.basename(file.originalname, ext)) || "image";
    cb(null, `${Date.now()}-${base}${ext}`);
  },
});
const upload = multer({ storage, limits: { fileSize: 8 * 1024 * 1024 } });

app.post("/api/uploads", requireAuth, upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });
  res.status(201).json({ url: `${PUBLIC_URL}/uploads/${req.file.filename}` });
});

app.use(whatsappRouter);
app.use(scraperRouter);
app.use(notificationsRouter);
app.use(spinRouter);
app.use(walletRouter);
app.use(licenseRenewalRouter);

// ========================= Errors =========================
app.use((err, _req, res, _next) => {
  console.error(err);
  if (err.code === "23505")
    return res.status(409).json({ error: "Duplicate (slug already exists)" });
  // Handlers can opt into a specific reply by setting err.status — and only
  // then is the message shown, so an unexpected crash still says nothing.
  if (err.status >= 400 && err.status < 500)
    return res.status(err.status).json({ error: err.message || "Bad request" });
  res.status(500).json({ error: "Server error" });
});
