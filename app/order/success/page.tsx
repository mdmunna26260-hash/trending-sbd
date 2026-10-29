import Link from "next/link";
import PushOptIn from "@/components/push-optin";

/* Order confirmation: per-customer, must not be indexed (the URL carries the order code). */
export const metadata = { title: "Order Confirmed", robots: { index: false, follow: false } };

export default async function SuccessPage(
  props: { searchParams: Promise<{ code?: string; total?: string }> }
) {
  const searchParams = await props.searchParams;
  const code = searchParams.code || "";
  const total = searchParams.total || "";
  return (
    <div className="success-wrap">
      <div className="check">
        <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path className="check-path" d="M20 6 9 17l-5-5"/></svg>
      </div>
      <h1>Thank you! Order confirmed.</h1>
      <p style={{ color: "var(--muted)" }}>We&apos;ve received your order. Our team will call you shortly to confirm.</p>
      {code && <div className="order-code">ORDER&nbsp;&nbsp;{code}</div>}
      <p style={{ color: "var(--muted)", fontSize: 14 }}>
        {total && <>Amount payable on delivery: <b style={{ color: "var(--text)" }}>৳{Number(total).toLocaleString("en-IN")}</b><br /></>}
        Save your order code to track your parcel anytime.
      </p>
      <div style={{ display: "flex", gap: 12, justifyContent: "center", marginTop: 26, flexWrap: "wrap" }}>
        {code && (
          <a className="btn btn-accent" href={"/invoice/" + code} target="_blank" rel="noreferrer">
            🧾 Download Invoice
          </a>
        )}
        <Link className="btn" href={"/track?code=" + code}>Track Order</Link>
        <Link className="btn btn-outline" href="/products">Continue Shopping</Link>
      </div>
      <div style={{ maxWidth: 420, margin: "22px auto 0" }}>
        <PushOptIn code={code} />
      </div>
    </div>
  );
}
