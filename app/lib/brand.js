// Original artwork supplied by Cycling Calendar. Keep both viewBoxes intact.
export function brandSVG() {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect x="16" y="32" width="480" height="480" rx="88" fill="#FFC800"/>
  <g fill="none" stroke="#17191D" stroke-width="32" stroke-linecap="round" stroke-linejoin="round">
    <path d="M130 16V68M382 16V68"/>
    <circle cx="130" cy="388" r="56"/>
    <circle cx="382" cy="388" r="56"/>
    <path d="M346 290L292 208L186 258L256 320V408"/>
  </g>
  <circle cx="350" cy="168" r="34" fill="#17191D"/>
</svg>
`;
}

export function maskableSVG() {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" fill="#FFC800"/>
  <g transform="translate(25.6 -11.3) scale(.9)">
    <g fill="none" stroke="#17191D" stroke-width="32" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="130" cy="388" r="56"/>
      <circle cx="382" cy="388" r="56"/>
      <path d="M346 290L292 208L186 258L256 320V408"/>
    </g>
    <circle cx="350" cy="168" r="34" fill="#17191D"/>
  </g>
</svg>
`;
}
