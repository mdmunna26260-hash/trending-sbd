import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { requirePerm } from "@/lib/admin-guard";
import { getSettings, saveGroup, envFallback } from "@/lib/settings";
import { logAudit } from "@/lib/auth";
import { maskAdminSettings, mergeSettingsValue, SETTING_GROUPS } from "@/lib/settings-values";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const g = await requirePerm("settings", req);
  if ("res" in g) return g.res;
  const settings = envFallback(await getSettings(true));
  if (settings.checkout) delete settings.checkout.giftWrapFee;
  return NextResponse.json({ settings: maskAdminSettings(settings), hasCourierKeys: !!(settings.courier?.apiKey && settings.courier?.secretKey), hasMetaToken: !!settings.integrations?.metaAccessToken });
}

export async function PUT(req: Request) {
  const g = await requirePerm("settings", req);
  if ("res" in g) return g.res;
  const body = await req.json().catch(() => null);
  if (!body || !SETTING_GROUPS.has(body.group) || !body.value || typeof body.value !== "object") return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  const { group, value } = body;
  if ((group === "homeSections") !== Array.isArray(value)) return NextResponse.json({ error: "Invalid settings value" }, { status: 400 });

  const numericFields = group === "shipping" ? ["insideDhaka", "outsideDhaka", "freeShippingThreshold"] : [];
  for (const key of numericFields) {
    if (value[key] === undefined) continue;
    const amount = Number(value[key]);
    if (value[key] === null || value[key] === "" || !["number", "string"].includes(typeof value[key]) || !Number.isFinite(amount) || amount < 0) {
      return NextResponse.json({ error: `${key} must be a non-negative number` }, { status: 400 });
    }
    value[key] = amount;
  }
  if (group === "marketing") {
    if (value.recoveryAutoEnabled !== undefined && typeof value.recoveryAutoEnabled !== "boolean") return NextResponse.json({ error: "Recovery automation must be a boolean" }, { status: 400 });
    if (value.recoveryCoupon !== undefined && (typeof value.recoveryCoupon !== "string" || value.recoveryCoupon.length > 64 || /[\r\n]/.test(value.recoveryCoupon))) return NextResponse.json({ error: "Invalid recovery coupon" }, { status: 400 });
  }
  const current = await getSettings(true);
  const merged = mergeSettingsValue(current[group], value);
  if (group === "checkout") delete merged.giftWrapFee;
  if (group === "integrations" && (value.metaTestEventCode === "" || value.metaTestEventCode === "-" || value.metaTestEventCode === null)) delete merged.metaTestEventCode;
  await saveGroup(group, merged);
  /* The storefront pages are ISR-cached (home: revalidate 60). Tag invalidation only refreshes
     the settings data, so an edited hero headline/image waited up to a minute to appear and
     "Save" looked like it had done nothing. Re-render the pages these groups feed immediately. */
  if (group === "homepage" || group === "homeSections" || group === "theme" || group === "store") {
    try {
      revalidatePath("/");
      revalidatePath("/products");
    } catch { /* called outside a request scope (tests) — the ISR window still covers it */ }
  }
  await logAudit(g.user.email, "SETTINGS_UPDATED", group);
  return NextResponse.json({ ok: true });
}
