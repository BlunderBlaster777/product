import { ImageResponse } from "next/og";

export const dynamic = "force-static";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#14171d",
        }}
      >
        <svg width="130" height="150" viewBox="0 0 145 168" fill="none">
          <g stroke="#aca696" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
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
          <g fill="#14171d" stroke="#aca696" strokeWidth="7">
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
      </div>
    ),
    size,
  );
}
