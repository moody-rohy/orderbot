import { ImageResponse } from "next/og";

/*
 * App icons drawn at build time (no binary files in the repo): the order-slip logo on pandan
 * green. The slip sits inside the middle 60%, so it survives "maskable" cropping too.
 */
const SIZES = [192, 512] as const;
export const dynamic = "force-static";
export const generateStaticParams = () => SIZES.map((size) => ({ size: String(size) }));

export async function GET(_request: Request, ctx: { params: Promise<{ size: string }> }) {
  const size = Number((await ctx.params).size);
  if (!SIZES.includes(size as (typeof SIZES)[number])) return new Response("Not found", { status: 404 });
  const slip = Math.round(size * 0.5);
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: "#0a4f35" }}>
        <svg width={slip} height={Math.round(slip * 1.125)} viewBox="0 0 32 36">
          <path d="M2 4 5 1l3 3 3-3 3 3 3-3 3 3 3-3 3 3 3-3 2 3v29a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3Z" fill="#f7c531" />
          <rect x="7" y="11" width="13" height="3" rx="1.5" fill="#13201a" />
          <rect x="7" y="17" width="18" height="3" rx="1.5" fill="#13201a" opacity=".35" />
          <path d="m9 26 4 4 9-9" fill="none" stroke="#0e6b47" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
