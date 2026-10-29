/* Mock DB for sandbox preview when Prisma engine is unavailable (binaries.prisma.sh blocked).
   Provides static seed data matching prisma/seed.js so the storefront renders and admin login works
   with trendings@gmail.com / trendings2026.
*/
import bcrypt from "bcryptjs";

const SETTINGS_DATA: Record<string, any> = {
  store: {
    name: "TRENDING'S",
    tagline: "Season 01 — Made for Dhaka",
    currency: "BDT",
    currencySymbol: "৳",
    email: "support@sinzo.com.bd",
    phone: "+880 1700-000000",
    whatsapp: "+8801700000000",
    address: "Gulshan Avenue, Dhaka 1212, Bangladesh",
    facebook: "https://facebook.com",
    instagram: "https://instagram.com",
    footerText: "Everyday essentials, cut and finished in Dhaka.",
  },
  theme: {
    bg: "#ffffff",
    text: "#14120f",
    accent: "#e4451f",
    headingFont: "'Archivo','Helvetica Neue',Arial,sans-serif",
    bodyFont: "'Archivo','Helvetica Neue',Arial,sans-serif",
    radius: 0,
    containerWidth: 1280,
    productImageRatio: "3:4",
  },
  shipping: {
    insideDhaka: 80,
    outsideDhaka: 140,
    freeShippingThreshold: 5000,
    estimateInside: "1-2 days",
    estimateOutside: "2-4 days",
  },
  homepage: {
    announcement: "CASH ON DELIVERY ACROSS BANGLADESH · DISPATCH IN 24–72H · 7-DAY RETURNS",
    heroTitle: "DRESS\nLIKE YOU\nMEAN IT.",
    heroSubtitle: "Premium essentials cut for Dhaka weather — breathable fabrics, honest pricing, and cash on delivery to every district.",
    heroCta: "Shop the drop",
    heroImage: "/uploads/seed/hero.jpg",
    promoTitle: "The Monsoon Edit",
    promoText: "Light layers, quick-dry fabrics. Up to 30% off selected pieces.",
    promoImage: "/uploads/seed/p-coat.jpg",
    featuredCollection: "new-arrivals",
  },
  integrations: { metaPixelId: "", metaAccessToken: "", metaTestEventCode: "", ga4Id: "", gtmId: "" },
  courier: { provider: "steadfast", apiUrl: "https://portal.packzy.com/api/v1", apiKey: "", secretKey: "", insideDhaka: 80, outsideDhaka: 140 },
  checkout: { codEnabled: true, onlinePaymentEnabled: false, minPhoneDigits: 11 },
  fraud: { enabled: true, maxOrdersPerHourPerPhone: 3, highRiskCancelCount: 3 },
  seo: { metaTitle: "TRENDING'S — Everyday essentials, made for Dhaka", metaDescription: "Breathable shirts, dresses and outerwear with cash on delivery across Bangladesh. Dispatched in 24–72 hours." },
  marketing: { recoveryAutoEnabled: true, recoveryCoupon: "WELCOME10" },
  maintenance: { enabled: false, message: "We'll be back soon." },
};

/* Abandoned-checkout drafts for the preview. The checkout page autosaves the cart through
   /api/checkout/start (POST) and the recovery flow reads it back, so without a store the preview
   always answered "Could not save cart changes" — the mock's findUnique returned null and the
   route 500'd. Global so the API route and the page see the same rows (dev gives each bundle
   its own module instance). Insertion order is preserved for the admin list. */
type Draft = Record<string, any>;
const DRAFTS: Map<number, Draft> = ((globalThis as any).__mockDrafts ||= new Map());
function draftById(id: number) { return DRAFTS.get(Number(id)) || null; }
function draftSave(row: Draft) { DRAFTS.set(Number(row.id), row); return row; }
function draftWhere(where: any, row: Draft): boolean {
  if (!where) return true;
  for (const [k, v] of Object.entries(where)) {
    if (v && typeof v === "object") {
      const f: any = v;
      if (k === "id" && f.in) { if (!f.in.map(Number).includes(Number(row.id))) return false; continue; }
      if (f.not !== undefined) { if (row[k] === f.not) return false; continue; }
      if (f.gte !== undefined && !(row[k] >= f.gte)) return false;
      if (f.lte !== undefined && !(row[k] <= f.lte)) return false;
      if (f.gt !== undefined && !(row[k] > f.gt)) return false;
      if (f.in && !f.in.includes(row[k])) return false;
      continue;
    }
    if (row[k] !== v) return false;
  }
  return true;
}
function abandonedModel() {
  return {
    findUnique: async (args: any) => {
      const w = args?.where || {};
      if (w.id !== undefined) return draftById(w.id);
      if (w.captureKeyHash) return [...DRAFTS.values()].find(r => r.captureKeyHash === w.captureKeyHash) || null;
      return null;
    },
    findUniqueOrThrow: async (args: any) => {
      const r = await abandonedModel().findUnique(args);
      if (!r) throw new Error("abandonedCheckout not found");
      return r;
    },
    findFirst: async (args: any) => [...DRAFTS.values()].find(r => draftWhere(args?.where, r)) || null,
    findMany: async (args: any = {}) => {
      let rows = [...DRAFTS.values()].filter(r => draftWhere(args.where, r));
      if (args.orderBy?.id === "desc") rows = rows.reverse();
      if (args.take) rows = rows.slice(0, args.take);
      return rows;
    },
    upsert: async (args: any) => {
      const w = args.where || {};
      const existing = w.captureKeyHash
        ? [...DRAFTS.values()].find(r => r.captureKeyHash === w.captureKeyHash)
        : draftById(w.id);
      if (existing) {
        if (args.update && Object.keys(args.update).length) {
          const next = { ...existing, ...args.update, updatedAt: new Date() };
          return draftSave(next);
        }
        return existing;
      }
      const id = DRAFTS.size + 1;
      return draftSave({
        id, checkoutStatus: "OPEN", captureRevision: 0, convertedOrderId: null,
        createdAt: new Date(), updatedAt: new Date(),
        ...(args.create || {}),
      });
    },
    update: async (args: any) => {
      const row = args.where?.id !== undefined ? draftById(args.where.id) : null;
      if (!row) throw new Error("abandonedCheckout not found");
      return draftSave({ ...row, ...args.data, updatedAt: new Date() });
    },
    updateMany: async (args: any) => {
      const rows = [...DRAFTS.values()].filter(r => draftWhere(args.where, r));
      for (const r of rows) draftSave({ ...r, ...args.data, updatedAt: new Date() });
      return { count: rows.length };
    },
    count: async (args: any = {}) => [...DRAFTS.values()].filter(r => draftWhere(args.where, r)).length,
    deleteMany: async (args: any = {}) => {
      let n = 0;
      for (const [id, r] of [...DRAFTS.entries()]) if (draftWhere(args.where, r)) { DRAFTS.delete(id); n++; }
      return { count: n };
    },
  };
}

/* Settings written from the admin panel during a preview. The seeded map above is a constant,
   so an upsert used to be a no-op and "Save Homepage Content" silently changed nothing — which
   made it impossible to check an edited hero headline/image without deploying. Writes land here
   for the lifetime of the dev process (the real database is used everywhere else). */
/* On globalThis on purpose: Next dev gives every route/page its own module instance, so a plain
   module-level object here would be a different map in the settings API than in the page render. */
const SETTINGS_OVERRIDES: Record<string, any> =
  ((globalThis as any).__mockSettingsOverrides ||= {});
function settingsValue(key: string): any {
  return Object.prototype.hasOwnProperty.call(SETTINGS_OVERRIDES, key) ? SETTINGS_OVERRIDES[key] : SETTINGS_DATA[key];
}

const CATEGORIES = [
  { id: 1, name: "Shirts", slug: "shirts", description: "Crisp everyday shirting in premium fabrics.", image: null, sizeChart: null },
  { id: 2, name: "Outerwear", slug: "outerwear", description: "Coats and jackets built to last.", image: null, sizeChart: null },
  { id: 3, name: "Dresses", slug: "dresses", description: "Effortless silhouettes for every occasion.", image: null, sizeChart: null },
  { id: 4, name: "Bottoms", slug: "bottoms", description: "Tailored trousers and everyday denim.", image: null, sizeChart: null },
  { id: 5, name: "Knitwear", slug: "knitwear", description: "Soft layers for cooler evenings.", image: null, sizeChart: null },
  { id: 6, name: "Accessories", slug: "accessories", description: "Finishing touches, honestly made.", image: null, sizeChart: null },
  { id: 7, name: "T-Shirts", slug: "t-shirts", description: "Heavyweight cotton essentials.", image: null, sizeChart: null },
];

const COLLECTIONS = [
  { id: 1, title: "New Arrivals", slug: "new-arrivals", subtitle: "Fresh off the atelier floor" },
  { id: 2, title: "Best Sellers", slug: "best-sellers", subtitle: "The pieces you keep coming back to" },
  { id: 3, title: "Winter Sale", slug: "sale", subtitle: "Up to 30% off selected styles" },
];

const PRODUCTS_BASE = [
  { id: 1, title: "Oversized Linen Shirt", slug: "oversized-linen-shirt", price: 1890, comparePrice: 2400, stock: 24, shortDesc: "Breathable European linen", categoryId: 1, featured: true, status: "ACTIVE", isNew: true, isBestSeller: true, badge: null, preorder: false, position: 1, sku: "SNZ-OVE-1001", tags: "linen,oversized,summer", images: [{ url: "/uploads/seed/p-shirt.jpg", position: 0, alt: "Oversized Linen Shirt" }], category: { name: "Shirts" }, variants: [{ size: "M", color: "White", stock: 5 }, { size: "L", color: "Sky", stock: 5 }] },
  { id: 2, title: "Camel Wool Overcoat", slug: "camel-wool-overcoat", price: 6450, comparePrice: 8900, stock: 12, shortDesc: "Tailored double-faced wool", categoryId: 2, featured: true, status: "ACTIVE", isNew: false, isBestSeller: true, badge: null, preorder: false, position: 2, sku: "SNZ-CAM-1002", tags: "wool,winter,coat", images: [{ url: "/uploads/seed/p-coat.jpg", position: 0, alt: "Camel Wool Overcoat" }], category: { name: "Outerwear" }, variants: [{ size: "M", color: "Camel", stock: 5 }] },
  { id: 3, title: "Black Pleated Midi Dress", slug: "black-pleated-midi-dress", price: 3290, comparePrice: null, stock: 18, shortDesc: "Fluid pleats", categoryId: 3, featured: true, status: "ACTIVE", isNew: true, isBestSeller: true, badge: null, preorder: false, position: 3, sku: "SNZ-BLA-1003", tags: "dress,pleated,evening", images: [{ url: "/uploads/seed/p-dress.jpg", position: 0, alt: "Black Pleated Midi Dress" }], category: { name: "Dresses" }, variants: [{ size: "S", color: "Black", stock: 5 }] },
  { id: 4, title: "Wide-Leg Tailored Trousers", slug: "wide-leg-tailored-trousers", price: 2450, comparePrice: 2990, stock: 20, shortDesc: "High-waisted, pleated", categoryId: 4, featured: false, status: "ACTIVE", isNew: false, isBestSeller: false, badge: null, preorder: false, position: 4, sku: "SNZ-WID-1004", tags: "trousers,tailored,formal", images: [{ url: "/uploads/seed/p-trousers.jpg", position: 0, alt: "Wide-Leg Tailored Trousers" }], category: { name: "Bottoms" }, variants: [{ size: "M", color: "Beige", stock: 5 }] },
  { id: 5, title: "Cream Chunky Knit", slug: "cream-chunky-knit", price: 2790, comparePrice: 3400, stock: 15, shortDesc: "Chunky ribbed knit", categoryId: 5, featured: false, status: "ACTIVE", isNew: false, isBestSeller: false, badge: null, preorder: false, position: 5, sku: "SNZ-CRE-1005", tags: "knit,winter,cozy", images: [{ url: "/uploads/seed/p-knit.jpg", position: 0, alt: "Cream Chunky Knit" }], category: { name: "Knitwear" }, variants: [{ size: "M", color: "Cream", stock: 5 }] },
  { id: 6, title: "Tan Leather Tote", slug: "tan-leather-tote", price: 3850, comparePrice: 4500, stock: 10, shortDesc: "Full-grain leather", categoryId: 6, featured: true, status: "ACTIVE", isNew: false, isBestSeller: true, badge: null, preorder: false, position: 6, sku: "SNZ-TAN-1006", tags: "leather,bag,everyday", images: [{ url: "/uploads/seed/p-bag.jpg", position: 0, alt: "Tan Leather Tote" }], category: { name: "Accessories" }, variants: [] },
  { id: 7, title: "Relaxed Heavyweight Tee", slug: "relaxed-heavyweight-tee", price: 890, comparePrice: 1200, stock: 60, shortDesc: "240 GSM combed cotton", categoryId: 7, featured: false, status: "ACTIVE", isNew: false, isBestSeller: false, badge: null, preorder: false, position: 7, sku: "SNZ-REL-1007", tags: "tee,cotton,basic", images: [{ url: "/uploads/seed/p-tee.jpg", position: 0, alt: "Relaxed Heavyweight Tee" }], category: { name: "T-Shirts" }, variants: [{ size: "M", color: "White", stock: 10 }] },
  { id: 8, title: "Classic Denim Jacket", slug: "classic-denim-jacket", price: 2990, comparePrice: null, stock: 14, shortDesc: "Rigid 12oz indigo denim", categoryId: 2, featured: false, status: "ACTIVE", isNew: false, isBestSeller: false, badge: null, preorder: false, position: 8, sku: "SNZ-CLA-1008", tags: "denim,jacket,classic", images: [{ url: "/uploads/seed/p-denim.jpg", position: 0, alt: "Classic Denim Jacket" }], category: { name: "Outerwear" }, variants: [{ size: "M", color: "Indigo", stock: 5 }] },
];

const REVIEWS = [
  { id: 1, name: "Farhan A.", rating: 5, text: "Quality is unbelievable for the price. Fit is exactly as the size chart says.", product: { title: "Camel Wool Overcoat" }, featured: true, status: "APPROVED", createdAt: new Date() },
  { id: 2, name: "Nusrat J.", rating: 5, text: "Warm, elegant, and the stitching is flawless. Delivered in 1 day inside Dhaka.", product: { title: "Camel Wool Overcoat" }, featured: true, status: "APPROVED", createdAt: new Date() },
  { id: 3, name: "Tanvir H.", rating: 4, text: "Beautiful linen. Slightly long on me but tailoring fixed it.", product: { title: "Oversized Linen Shirt" }, featured: false, status: "APPROVED", createdAt: new Date() },
];

let mockUsers: any[] = [];

async function initUsers() {
  if (mockUsers.length) return;
  const hash = await bcrypt.hash("trendings2026", 10);
  mockUsers = [
    { id: 1, email: "trendings@gmail.com", password: hash, name: "Super Admin", role: "SUPER_ADMIN", active: true, twoFactorEnabled: false, twoFactorSecret: null, sessionVersion: 0 },
    { id: 2, email: "orders@sinzo.com.bd", password: hash, name: "Order Manager", role: "ORDER_MANAGER", active: true, twoFactorEnabled: false, twoFactorSecret: null, sessionVersion: 0 },
    // keep old Sinzo for backward compat
    { id: 3, email: "Sinzo.bd@gmail.com", password: hash, name: "Super Admin (legacy)", role: "SUPER_ADMIN", active: true, twoFactorEnabled: false, twoFactorSecret: null, sessionVersion: 0 },
  ];
}
initUsers();

/* Variants are stored in the seed without ids (they are positional), but the cart sends a
   variantId and checkout resolves it against `product.variants[].id`. Both readers now use the
   same derivation: product id * 100 + the variant's position in the seed. */
function decorateProduct(p: any) {
  return { ...p, variants: (p.variants || []).map((v: any, i: number) => ({ ...v, id: p.id * 100 + i, productId: p.id })) };
}

function filterProducts(where: any) {
  if (!where) return PRODUCTS_BASE.map(decorateProduct);
  let out = PRODUCTS_BASE.map(decorateProduct);
  // `{ status: "ACTIVE" }` may arrive as a plain value or as Prisma's `{ in: [...] }` filter
  if (typeof where.status === "string") out = out.filter(p => p.status === where.status);
  else if (Array.isArray(where.status?.in)) out = out.filter(p => where.status.in.includes(p.status));
  if (where.slug) out = out.filter(p => p.slug === where.slug);
  // checkout / cart / promotion engines all look products up by a list of ids:
  // { id: { in: [1, 2, 3] } }. Without this branch the mock answered an empty list and the
  // preview reported "A product in your cart is no longer available" for a full cart.
  if (where.id !== undefined) {
    if (typeof where.id === "object" && Array.isArray(where.id.in)) out = out.filter(p => where.id.in.includes(p.id));
    else if (typeof where.id === "object" && Array.isArray(where.id.notIn)) out = out.filter(p => !where.id.notIn.includes(p.id));
    else out = out.filter(p => p.id === where.id);
  }
  return out;
}

/* Variants for a list of products — cart pricing, checkout and the free-gift engine all ask for
   `productVariant.findMany({ where: { productId: { in: [...] } } })`. The mock used to return []
   for every variant query, so a preview checkout saw a cart with no sizes and no stock. */
function filterVariants(where: any) {
  const all = PRODUCTS_BASE.flatMap(p => decorateProduct(p).variants);
  if (!where) return all;
  let out = all;
  if (typeof where.productId === "number") out = out.filter(v => v.productId === where.productId);
  else if (Array.isArray(where.productId?.in)) out = out.filter(v => where.productId.in.includes(v.productId));
  if (where.stock && typeof where.stock === "object" && typeof where.stock.gt === "number") out = out.filter(v => v.stock > where.stock.gt);
  return out;
}

function createModel(name: string) {
  const base: any = {
    findMany: async (args?: any) => {
      if (name === "setting") {
        const keys = new Set([...Object.keys(SETTINGS_DATA), ...Object.keys(SETTINGS_OVERRIDES)]);
        return Array.from(keys).map((k) => ({ key: k, value: JSON.stringify(settingsValue(k)) }));
      }
      if (name === "category") return CATEGORIES;
      if (name === "collection") return COLLECTIONS;
      if (name === "product") return filterProducts(args?.where);
      if (name === "productVariant") return filterVariants(args?.where);
      if (name === "review") {
        let r = [...REVIEWS];
        if (args?.where?.status) r = r.filter(x => x.status === args.where.status);
        return r;
      }
      if (name === "user") {
        await initUsers();
        if (args?.where?.active !== undefined) return mockUsers.filter(u => u.active === args.where.active);
        if (args?.where?.email) return mockUsers.filter(u => u.email.toLowerCase() === String(args.where.email).toLowerCase());
        return mockUsers;
      }
      if (name === "coupon") {
        return [{ id: 1, code: "WELCOME10", type: "percent", value: 10, minOrder: 1500, maxDiscount: 500, usageLimit: 500, perCustomer: 1, active: true }];
      }
      if (name === "order" || name === "customer" || name === "orderItem" || name === "productVariant" || name === "productImage" || name === "collectionProduct" || name === "trackingEvent" || name === "auditLog" || name === "subscriber") return [];
      return [];
    },
    findUnique: async (args?: any) => {
      if (name === "setting") {
        const k = args.where.key;
        const v = settingsValue(k);
        return v ? { key: k, value: JSON.stringify(v) } : null;
      }
      if (name === "category") return CATEGORIES.find(c => c.slug === args.where.slug || c.id === args.where.id) || null;
      if (name === "collection") {
        const slug = args.where.slug;
        const col = COLLECTIONS.find(c => c.slug === slug) || null;
        if (!col) return null;
        // include products if requested
        if (args.include?.products) {
          const take = args.include.products.take || 8;
          const select = args.include.products.select;
          // map products to expected shape: { product: {...} }
          const prods = PRODUCTS_BASE.slice(0, take).map(p => ({
            product: {
              id: p.id,
              title: p.title,
              slug: p.slug,
              price: p.price,
              comparePrice: p.comparePrice,
              stock: p.stock,
              badge: p.badge,
              isNew: p.isNew,
              isBestSeller: p.isBestSeller,
              position: p.position,
              status: p.status,
              preorder: p.preorder,
              category: p.category,
              images: p.images,
              variants: p.variants,
            }
          }));
          return { ...col, products: prods };
        }
        return col;
      }
      if (name === "product") {
        const p = PRODUCTS_BASE.find(x => x.slug === args.where.slug || x.id === args.where.id);
        if (!p) return null;
        // handle include
        const d = decorateProduct(p);
        if (args.include) return { ...d, images: d.images, category: d.category, reviews: [] };
        return d;
      }
      if (name === "user") {
        await initUsers();
        // by id as well: session verification (lib/auth.ts verifySessionToken) looks the
        // signed user up by id, and without this branch every authenticated admin request
        // in the preview answered 401 even though login itself succeeded.
        if (args.where?.id !== undefined) return mockUsers.find(u => u.id === args.where.id) || null;
        const email = args.where.email;
        return mockUsers.find(u => u.email.toLowerCase() === String(email).toLowerCase()) || null;
      }
      if (name === "coupon") {
        if (args.where.code === "WELCOME10") return { id: 1, code: "WELCOME10", type: "percent", value: 10, minOrder: 1500, maxDiscount: 500, usageLimit: 500, perCustomer: 1, active: true };
        return null;
      }
      return null;
    },
    findFirst: async (args?: any) => {
      if (name === "user") {
        await initUsers();
        const email = args?.where?.email;
        if (email) return mockUsers.find(u => u.email.toLowerCase() === String(email).toLowerCase()) || null;
        return mockUsers[0] || null;
      }
      if (name === "product") {
        const p = PRODUCTS_BASE.find(x => x.slug === args?.where?.slug || x.id === args?.where?.id);
        if (!p) return null;
        const d = decorateProduct(p);
        return { ...d, images: d.images, category: d.category };
      }
      if (name === "category") return CATEGORIES[0];
      if (name === "collection") return COLLECTIONS[0];
      return base.findUnique(args);
    },
    findUniqueOrThrow: async (args: any) => {
      const r = await base.findUnique(args);
      if (!r) throw new Error(`${name} not found`);
      return r;
    },
    create: async (args: any) => {
      return { id: Date.now(), ...args.data, createdAt: new Date(), updatedAt: new Date() };
    },
    update: async (args: any) => {
      return { id: args.where.id || 1, ...args.data, updatedAt: new Date() };
    },
    upsert: async (args: any) => {
      if (name === "setting" && args.where?.key) {
        const raw = args.update?.value ?? args.create?.value;
        try { SETTINGS_OVERRIDES[args.where.key] = typeof raw === "string" ? JSON.parse(raw) : raw; } catch { SETTINGS_OVERRIDES[args.where.key] = raw; }
        return { key: args.where.key, value: typeof raw === "string" ? raw : JSON.stringify(raw) };
      }
      const existing = await base.findUnique({ where: args.where });
      if (existing) return { ...existing, ...args.update };
      return { id: Date.now(), ...args.create };
    },
    count: async () => {
      if (name === "product") return PRODUCTS_BASE.length;
      if (name === "category") return CATEGORIES.length;
      if (name === "review") return REVIEWS.length;
      return 0;
    },
    groupBy: async (args: any) => {
      if (name === "product" && args.by?.includes("categoryId")) {
        const map = new Map<number, number>();
        for (const p of PRODUCTS_BASE) {
          if (p.status !== "ACTIVE" && args.where?.status === "ACTIVE") continue;
          const cid = p.categoryId;
          map.set(cid, (map.get(cid) || 0) + 1);
        }
        return Array.from(map.entries()).map(([categoryId, cnt]) => ({ categoryId, _count: { _all: cnt } }));
      }
      return [];
    },
    aggregate: async () => ({ _count: { _all: 0 }, _sum: {}, _avg: {} }),
    delete: async (args: any) => ({ id: args.where.id }),
    deleteMany: async () => ({ count: 0 }),
    updateMany: async () => ({ count: 0 }),
  };
  return base;
}

// Proxy to support any model name dynamically
export const mockDb: any = new Proxy(
  {
    $executeRawUnsafe: async () => 0,
    $queryRawUnsafe: async () => [],
    $transaction: async (fn: any, _opts?: any) => (typeof fn === "function" ? fn(mockDb) : fn),
    $disconnect: async () => {},
    $connect: async () => {},
    setting: createModel("setting"),
    category: createModel("category"),
    collection: createModel("collection"),
    collectionProduct: createModel("collectionProduct"),
    product: createModel("product"),
    productVariant: createModel("productVariant"),
    productImage: createModel("productImage"),
    review: createModel("review"),
    user: createModel("user"),
    customer: createModel("customer"),
    order: createModel("order"),
    orderItem: createModel("orderItem"),
    coupon: createModel("coupon"),
    subscriber: createModel("subscriber"),
    campaign: createModel("campaign"),
    auditLog: createModel("auditLog"),
    trackingEvent: createModel("trackingEvent"),
    abandonedCheckout: abandonedModel(),
    notification: createModel("notification"),
    colorGroup: createModel("colorGroup"),
    inventoryMovement: createModel("inventoryMovement"),
    blacklist: createModel("blacklist"),
    payment: createModel("payment"),
    inboxMessage: createModel("inboxMessage"),
    appLog: createModel("appLog"),
    media: createModel("media"),
    blogPost: createModel("blogPost"),
    waDevice: createModel("waDevice"),
    waTemplate: createModel("waTemplate"),
    waMessage: createModel("waMessage"),
    waBroadcast: createModel("waBroadcast"),
    waLink: createModel("waLink"),
    waOptOut: createModel("waOptOut"),
    promotion: createModel("promotion"),
    pushSubscription: createModel("pushSubscription"),
    waitlist: createModel("waitlist"),
  },
  {
    get(target: any, prop: string) {
      if (prop in target) return target[prop];
      // For any unknown model, return a generic mock
      if (typeof prop === "string" && !prop.startsWith("$") && !prop.startsWith("_")) {
        return createModel(prop);
      }
      return target[prop];
    },
  }
);

console.log("[db.mock] Mock DB active — local demo data only; production startup refuses this fallback.");
