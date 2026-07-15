import { ImageResponse } from "next/og";

export const dynamic = "force-static";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          padding: "80px",
          background: "linear-gradient(180deg, #0f1115 0%, #161a20 45%, #1c2128 100%)",
          fontFamily: "sans-serif",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <svg width="48" height="56" viewBox="0 0 145 168" fill="none">
            <g stroke="#aca696" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round">
              <line x1="65" y1="2" x2="2" y2="42" />
              <line x1="65" y1="2" x2="128" y2="42" />
              <line x1="2" y1="42" x2="2" y2="119" />
              <line x1="128" y1="42" x2="128" y2="119" />
              <line x1="2" y1="119" x2="65" y2="160" />
              <line x1="128" y1="119" x2="65" y2="160" />
              <line x1="65" y1="2" x2="65" y2="160" />
              <line x1="65" y1="33.6" x2="27.2" y2="57.6" />
              <line x1="65" y1="33.6" x2="102.8" y2="57.6" />
              <line x1="27.2" y1="57.6" x2="27.2" y2="103.8" />
              <line x1="102.8" y1="57.6" x2="102.8" y2="103.8" />
              <line x1="27.2" y1="103.8" x2="65" y2="128.4" />
              <line x1="102.8" y1="103.8" x2="65" y2="128.4" />
              <line x1="27.2" y1="57.6" x2="102.8" y2="103.8" />
              <line x1="102.8" y1="57.6" x2="27.2" y2="103.8" />
            </g>
            <g fill="#161a20" stroke="#aca696" strokeWidth="8">
              <circle cx="65" cy="2" r="5" />
              <circle cx="2" cy="42" r="5" />
              <circle cx="128" cy="42" r="5" />
              <circle cx="65" cy="33.6" r="5" />
              <circle cx="65" cy="128.4" r="5" />
              <circle cx="2" cy="119" r="5" />
              <circle cx="128" cy="119" r="5" />
              <circle cx="65" cy="160" r="5" />
            </g>
          </svg>
          <div style={{ display: "flex", fontSize: 28, fontWeight: 600, color: "#e5e7eb", letterSpacing: "0.1em", textTransform: "uppercase" }}>
            Prime<span style={{ color: "#aca696", marginLeft: 8 }}>Metrics</span>
          </div>
        </div>
        <div style={{ display: "flex", marginTop: 56, fontSize: 56, fontWeight: 600, color: "#e5e7eb", lineHeight: 1.15, maxWidth: 980 }}>
          Wallet tracking that actually shows your numbers
        </div>
        <div style={{ display: "flex", marginTop: 28, fontSize: 26, color: "#9ca3af", maxWidth: 920 }}>
          Real profit/loss on your trades, pool performance vs. just holding, and loan safety alerts for Base.
        </div>
      </div>
    ),
    size,
  );
}
