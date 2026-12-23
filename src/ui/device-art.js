import { padLabel } from "./input-layout.js";

const finishes = `<defs>
  <linearGradient id="cap" x2="0" y2="1">
    <stop stop-color="#343c45"/><stop offset=".37" stop-color="#20252c"/><stop offset="1" stop-color="#13171d"/>
  </linearGradient>
  <linearGradient id="litCap" x2="0" y2="1">
    <stop stop-color="#f59540"/><stop offset=".08" stop-color="#b75717"/><stop offset="1" stop-color="#602705"/>
  </linearGradient>
  <radialGradient id="case" cx=".5" cy=".6" r=".6">
    <stop stop-color="#11141a"/><stop offset=".72" stop-color="#191d24"/><stop offset="1" stop-color="#3d434c"/>
  </radialGradient>
  <linearGradient id="edge"><stop offset=".83" stop-color="white"/><stop offset="1" stop-color="white" stop-opacity="0"/></linearGradient>
  <mask id="cropBoard"><rect width="455" height="250" stroke="none" fill="url(#edge)"/></mask>
</defs>`;
const text = (x, y, label, size = 15) =>
  `<text x="${x}" y="${y}" pointer-events="none" font-size="${size}">${label}</text>`;

function keycap(key, x, y, w) {
  return `<g transform="translate(${x} ${y})" data-key="${key}">
    <rect width="${w}" height="37" rx="4" fill="#13171c"/>
    <path d="M1 1l5 4M${w - 1} 1l-5 4M1 36l5-6M${w - 1} 36l-5-6" opacity=".55"/>
    <rect class="cap" x="4" y="2.5" width="${w - 8}" height="28.5" rx="3"/>
    ${text(w / 2, 17, key, key.length > 1 ? 11.6 : 15)}
    ${key === "F" || key === "J" ? '<path d="M15 27h7"/>' : ""}
  </g>`;
}

function mouse() {
  const button = "M53 5Q53 1 49 2L15 16Q3 21 5 54L14 103Q15 106 18 104L53 86Z";
  return `<g transform="translate(470 10)" stroke-width="1.45">
    <g data-key="Mouse">
      <path class="shell" d="M6 38Q0 24 20 15L53 7H71L104 15Q120 20 119 42L116 119C114 144 129 163 115 189A58 58 0 0 1 9 189C-5 162 9 144 7 119Z"/>
      <path class="cap" d="M16 109L52 90V100Q52 106 58 106H66Q72 106 72 100V90L108 109C96 161 108 164 112 193C93 231 31 231 12 193C20 155 26 151 16 109Z"/>
      <path d="M25 129Q61 167 99 129M6 158L10 132M118 158L114 132" opacity=".3"/>
      <path d="M1 81L6 78L10 104L3 105Z M3 109L10 108L12 139Q3 141 3 109Z" fill="#11161c"/>
      <rect x="57" y="76" width="10" height="19" rx="4"/>
    </g>
    <path class="cap" data-key="LMB" d="${button}"/>
    <path class="cap" data-key="RMB" transform="translate(124) scale(-1 1)" d="${button}"/>
    <path opacity=".3" d="M13 18Q9 41 18 89M111 18Q115 41 106 89"/>
    <g data-key="Wheel">
      <rect class="cap" x="55.5" y="28" width="13" height="36" rx="5"/>
      <path opacity=".68" stroke-dasharray="1 2" stroke-width="9" d="M62 31V62"/>
    </g>
  </g>`;
}

export function desktop() {
  const rows = [
    "Esc 1 2 3 4 5 6 7 8 9 0",
    "Tab Q W E R T Y U I O P",
    "Caps A S D F G H J K L",
    "Shift Z X C V B N M , .",
    "Ctrl Fn Alt Space Alt",
  ];
  const widths = {
    Tab: 57,
    Caps: 67,
    Shift: 84,
    Ctrl: 51,
    Alt: 49,
    Space: 244,
  };
  let board = "";
  rows.forEach((row, i) => {
    let x = 17;
    for (const key of row.split(" ")) {
      const w = widths[key] ?? 37;
      board += keycap(key, x, 20 + i * 41, w);
      x += w + 4;
    }
  });
  return `<svg viewBox="0 0 600 240">${finishes}
    <g mask="url(#cropBoard)">
      <path class="shell" d="M460 5H14L3 16V223L14 234H460"/>
      <path d="M460 10H16L8 18V221L16 229H460M4 16L8 18M4 223L8 221M14 5L16 10M14 234L16 229" opacity=".57"/>
      <path d="M460 16H20Q13 16 13 23V218Q13 225 20 225H460" opacity=".4"/>
      ${board}
    </g>${mouse()}</svg>`;
}

function stick(x, y, side) {
  return `<g transform="translate(${x} ${y})" data-key="${side}S ${side}3">
    <circle r="42" class="socket"/><circle r="35" fill="#0b1017"/>
    <g data-stick="${side}">
      <circle r="30" class="cap" stroke-width="2.2"/>
      <circle r="25" fill="none" stroke-dasharray=".8 1.2" stroke-width="4" opacity=".65"/>
      <circle r="22" fill="none" stroke-width="1"/>
      <path d="M0 -21v4M0 21v-4M-21 0h4M21 0h-4" opacity=".52"/>
      <circle r="19" fill="transparent" stroke="none" data-press="${side}3"/>
      ${text(0, 1, side + "S", 13)}
    </g>
  </g>`;
}

function dpad(x, y, ps) {
  return `<g transform="translate(${x} ${y})">
    ${ps ? "" : '<circle class="socket" r="41"/>'}
    ${["↑", "→", "↓", "←"]
      .map(
        (key, i) => `<g transform="rotate(${i * 90})" data-key="${key}">
      <path class="cap" d="${ps ? "M-12 -30Q-12 -36 -6 -36H6Q12 -36 12 -30V-15L2 -6Q0 -4 -2 -6L-12 -15Z" : "M-12 -12V-29Q-12 -35 -6 -35H6Q12 -35 12 -29V-12L0 0Z"}"/>
      <path d="M-5 -21L0 -27L5 -21Z" fill="currentColor" stroke="none"/>
    </g>`,
      )
      .join("")}
  </g>`;
}

function shoulder(side, ps) {
  const flipped = side === "R";
  const label = (key, y) =>
    `<g transform="translate(103 ${y}) scale(${flipped ? -1 : 1} 1) rotate(${flipped ? 9 : -9})">${text(0, 0, padLabel(side + key), 12)}</g>`;
  return `<g transform="${flipped ? "translate(460 0) scale(-1 1)" : ""}">
    <g data-key="${side}T">
      <path class="cap" d="M66 51Q77 3 109 5Q126 6 127 21L130 36Z"/>
      <path d="M82 16L89 40" opacity=".38"/>${label("T", 22)}
    </g>
    <g data-key="${side}B">
      <path class="cap" d="${ps ? "M60 58L65 42Q76 30 126 30Q138 53 123 55L71 65Q59 66 60 58Z" : "M60 60L65 43Q116 23 128 31L167 43V58Q126 40 60 60Z"}"/>
      <path d="M66 47Q99 32 127 35" opacity=".48"/>${label("B", 44)}
    </g>
  </g>`;
}

function centerButtons(ps) {
  if (ps)
    return `<path d="M165 46Q230 42 295 46Q321 47 317 70L306 124Q301 148 280 148H180Q159 148 154 124L143 70Q139 47 165 46Z" fill="url(#cap)"/>
    <path d="M141 66L152 127Q157 154 181 154H279Q304 154 308 127L319 66M220 38H240" opacity=".6"/>
    <path d="M123 67l-3 -4M127 66v-6M131 67l3 -4M329 61h9m-9 4h9m-9 4h9"/>
    <rect data-key="View" class="cap" transform="rotate(-12 129 83)" x="123" y="73" width="12" height="22" rx="6"/>
    <rect data-key="Menu" class="cap" transform="rotate(12 331 83)" x="325" y="73" width="12" height="22" rx="6"/>
    <rect x="219" y="208" width="22" height="4" rx="2"/>`;
  return `<g data-key="View"><circle class="cap" cx="197" cy="122" r="13"/>
      <path d="M198 119V116H190V123H193M195 121H203V128H195Z"/></g>
    <g data-key="Menu"><circle class="cap" cx="263" cy="122" r="13"/>
      <path d="M257 118h12m-12 4h12m-12 4h12"/></g>`;
}

export function gamepad(type) {
  const ps = type === "ps",
    xbox = type === "xbox";
  const shell = ps
    ? "M128 37Q230 30 332 37L394 51C414 52 449 155 450 226Q452 295 418 306Q404 311 388 307C366 296 362 225 324 225Q301 240 277 228H183Q159 240 136 225C98 225 94 296 72 307Q56 311 42 306Q8 295 10 226C11 155 46 52 66 51Z"
    : "M60 56Q112 36 168 39H292Q348 36 400 56Q419 62 446 192C464 280 431 303 406 308C371 315 352 246 304 246H156C108 246 89 315 54 308C29 303 -4 280 14 192Q41 62 60 56Z";
  const seams = ps
    ? "M47 64C65 80 114 44 135 59C154 77 161 128 140 151Q90 204 54 307M413 64C395 80 346 44 325 59C306 77 299 128 320 151Q370 204 406 307"
    : xbox
      ? "M47 73Q117 42 144 54L179 90Q183 96 200 96H260Q277 96 281 90L316 54Q343 42 413 73M54 308L117 258M406 308L343 258"
      : "M39 97C27 148 108 245 156 246M421 97C433 148 352 245 304 246M53 308Q99 218 151 218H309Q361 218 407 308";
  const symbols = {
    A: "M-7 -7L7 7M7 -7L-7 7",
    B: "M-8 0a8 8 0 1 0 16 0a8 8 0 1 0 -16 0",
    X: "M-7 -7H7V7H-7Z",
    Y: "M0 -9L9 7H-9Z",
  };
  const face = ["A", "B", "X", "Y"]
    .map(
      (key, i) => `
    <g data-key="${key}" transform="translate(${(ps ? 367 : 350) + [0, 34, -34, 0][i]} ${(ps ? 128 : 121) + [34, 0, 0, -34][i]})">
      <circle r="16" class="cap" stroke-width="1.8"/>
      <path d="M-13 0A13 13 0 0 1 13 0" opacity=".42"/>
      ${ps ? `<path d="${symbols[key]}" fill="none" stroke-width="2.4"/>` : text(0, 1, key, 19)}
    </g>`,
    )
    .join("");
  return `<svg viewBox="0 0 460 315">${finishes}
    <path d="${shell}" class="shell"/><path d="${seams}" opacity=".54"/>
    ${shoulder("L", ps)}${shoulder("R", ps)}${centerButtons(ps)}
    ${stick(xbox ? 109 : 160, xbox ? 121 : 191, "L")}${stick(300, 191, "R")}
    ${xbox ? dpad(169, 193, false) : dpad(ps ? 93 : 110, ps ? 128 : 121, ps)}${face}
  </svg>`;
}
