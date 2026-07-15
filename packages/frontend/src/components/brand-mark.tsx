// Wireframe cube/hexagon node mark, recreated as a clean SVG from the
// brand's source logo concept. Used for the favicon, nav, sidebar, and
// social-preview image so every surface renders the exact same mark.
export function BrandMark({ className = "h-8 w-8", color = "#aca696" }: { className?: string; color?: string }) {
  return (
    <svg viewBox="0 0 145 168" fill="none" className={className} xmlns="http://www.w3.org/2000/svg">
      <g stroke={color} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round">
        {/* outer hexagon */}
        <line x1="65" y1="2" x2="2" y2="42" />
        <line x1="65" y1="2" x2="128" y2="42" />
        <line x1="2" y1="42" x2="2" y2="119" />
        <line x1="128" y1="42" x2="128" y2="119" />
        <line x1="2" y1="119" x2="65" y2="160" />
        <line x1="128" y1="119" x2="65" y2="160" />
        {/* spine */}
        <line x1="65" y1="2" x2="65" y2="160" />
        {/* inner hexagon */}
        <line x1="65" y1="33.6" x2="27.2" y2="57.6" />
        <line x1="65" y1="33.6" x2="102.8" y2="57.6" />
        <line x1="27.2" y1="57.6" x2="27.2" y2="103.8" />
        <line x1="102.8" y1="57.6" x2="102.8" y2="103.8" />
        <line x1="27.2" y1="103.8" x2="65" y2="128.4" />
        <line x1="102.8" y1="103.8" x2="65" y2="128.4" />
        {/* inner diagonals */}
        <line x1="27.2" y1="57.6" x2="102.8" y2="103.8" />
        <line x1="102.8" y1="57.6" x2="27.2" y2="103.8" />
        {/* arrow */}
        <line x1="106" y1="62" x2="135" y2="40" />
        <line x1="135" y1="40" x2="119" y2="42" />
        <line x1="135" y1="40" x2="132" y2="56" />
      </g>
      <g fill="#0f1115" stroke={color} strokeWidth="6">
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
  );
}

export const BRAND_MARK_VIEWBOX = "0 0 145 168";
export const BRAND_GOLD = "#aca696";
