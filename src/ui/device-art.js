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

// The controller drawings use the coordinates of the supplied 2688px sheets.
// Mirror the hardware around the centreline but keep the labels upright.
const mirror = "translate(2688 0) scale(-1 1)";
const padFinish = `<defs>
  <radialGradient id="padBody" cx=".5" cy=".58" r=".59">
    <stop stop-color="#13151b"/><stop offset=".76" stop-color="#17191f"/>
    <stop offset=".94" stop-color="#262931"/><stop offset="1" stop-color="#41444c"/>
  </radialGradient>
  <linearGradient id="padEdge" x2="0" y2="1">
    <stop stop-color="#42464e"/><stop offset=".48" stop-color="#202329"/><stop offset="1" stop-color="#111319"/>
  </linearGradient>
</defs>`;

function shoulder(side, ps) {
  const right = side === "R";
  const label = (key, x, y, angle) =>
    `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${right ? -1 : 1} 1)">${text(0, 0, padLabel(side + key), 44)}</g>`;
  const trigger = ps
    ? "M790 343C814 284 858 225 922 236C960 242 977 260 982 292L985 360Z"
    : "M813 351C835 301 862 254 882 238C898 226 944 212 961 231L987 299Z";
  const bumper = ps
    ? "M768 402L775 358C780 322 851 298 913 296Q966 294 978 304L985 356Q989 395 952 400L813 418Q762 423 768 402Z"
    : "M778 424L794 367C843 326 937 295 1024 287C1067 283 1096 322 1136 322L1125 365C1091 367 1063 347 1015 353C907 364 820 416 778 424Z";
  return `<g transform="${right ? mirror : ""}">
    <g data-key="${side}T">
      <path class="cap" d="${trigger}"/>
      ${ps ? "" : '<path d="M882 239Q884 278 901 310" opacity=".65" fill="none"/>'}
      ${ps ? label("T", 914, 269, -5) : label("T", 929, 262, -12)}
    </g>
    <g data-key="${side}B">
      <path class="cap" d="${bumper}"/>
      <path fill="none" opacity=".55" d="${ps ? "M775 364C788 401 902 374 940 360Q972 348 973 304" : "M790 392Q846 384 953 352Q1033 326 1077 341L1126 355"}"/>
      ${ps ? label("B", 912, 330, -8) : label("B", 951, 325, -13)}
    </g>
  </g>`;
}

function housing(ps, xbox) {
  // The lower edge of each bumper meets the body. The body is painted first
  // so its outline never crosses a trigger, legend or pointer target.
  const body = ps
    ? "M985 344Q1344 308 1703 344L1916 382Q1934 385 1946 409C2080 689 2149 1052 2053 1214Q2012 1281 1962 1273L1894 1278C1843 1276 1791 1066 1720 1014Q1679 983 1658 996Q1593 1034 1516 1000H1172Q1095 1034 1030 996Q1009 983 968 1014C897 1066 845 1276 794 1278L726 1273Q676 1281 635 1214C539 1052 608 689 742 409Q754 385 772 382Z"
    : `M782 408L993 322H1695L1906 408Q1944 434 1956 467C2058 747 2233 1211 1972 1287C${xbox
      ? "1927 1300 1908 1233 1728 1118Q1670 1080 1592 1080H1096Q1018 1080 960 1118C780 1233 761 1300"
      : "1868 1310 1772 1061 1592 1061H1096C916 1061 820 1310"} 716 1287C455 1211 630 747 732 467Q744 434 782 408Z`;
  const seams = ps
    ? "M748 401Q748 441 820 428L951 407Q1008 397 1026 439L1061 616Q1078 687 1024 744C824 969 785 1261 726 1273M797 1274Q874 1110 930 1057"
    : xbox
      ? "M734 464Q863 412 995 389Q1041 382 1071 414L1173 522Q1193 545 1228 545H1344M740 1284Q801 1219 950 1125"
      : "M678 624C664 785 909 1058 1080 1061M721 1285Q889 945 1096 942H1344";
  return `<path class="padShell" d="${body}"/>
    <path d="${seams}" opacity=".54"/><path transform="${mirror}" d="${seams}" opacity=".54"/>
    ${ps ? '<path d="M985 345Q985 380 1082 369Q1344 349 1606 369Q1703 380 1703 345"/><rect x="1302" y="338" width="84" height="9" rx="5"/>' :
      xbox ? '<path d="M1125 365V348H1563V365M1125 362Q1130 380 1166 380H1522Q1558 380 1563 362M1262 330l5 8M1278 330l5 8M1294 330l5 8"/><ellipse cx="1226" cy="334" rx="25" ry="7"/>' :
      '<path d="M1125 365Q1344 339 1563 365"/>'}
    ${shoulder("L",ps)}${shoulder("R",ps)}`;
}

function stick(x,y,side,ps,generic) {
  return `<g transform="translate(${x} ${y}) scale(${ps ? .92 : 1})" data-key="${side}S ${side}3">
    <circle r="151" fill="url(#padEdge)" stroke="#5c6068"/>
    <circle r="119" fill="#101217" stroke-width="3"/>
    <g data-stick="${side}">
      <circle r="102" class="cap" stroke-width="6"/>
      <circle r="87" stroke-width="4"/>
      <circle r="77" stroke-dasharray="2.7 3.2" stroke-width="12" opacity=".64"/>
      <circle r="61" stroke-width="3"/>
      ${generic ? "" : '<path d="M0 -60v10M0 60v-10M-60 0h10M60 0h-10" opacity=".72"/>'}
      <circle r="60" fill="transparent" stroke="none" data-press="${side}3"/>
      ${text(0,1,side+"S",38)}
    </g>
  </g>`;
}

function dpad(x,y,ps,generic) {
  const cross = "M1092 776Q1092 756 1137 756Q1182 756 1182 776V827Q1182 836 1191 836H1241Q1262 836 1262 881Q1262 926 1241 926H1191Q1182 926 1182 935V986Q1182 1006 1137 1006Q1092 1006 1092 986V935Q1092 926 1083 926H1033Q1012 926 1012 881Q1012 836 1033 836H1083Q1092 836 1092 827Z";
  return `<g transform="translate(${x} ${y})">
    ${ps ? "" : `<circle r="${generic ? 151:136}" fill="url(#padEdge)" stroke="#60646b"/>
      <path d="${cross}" transform="translate(-1137 -881)" fill="#12151b"/>
      <path d="${cross}" transform="scale(.915) translate(-1137 -881)" opacity=".55"/>`}
    ${["↑","→","↓","←"].map((key,i)=>`<g transform="rotate(${i*90})" data-key="${key}">
      ${ps ? `<path class="cap" d="M-44 -106Q-44 -128 0 -128Q44 -128 44 -106L40 -60Q40 -52 32 -45L10 -23Q0 -14 -10 -23L-32 -45Q-40 -52 -40 -60Z"/>
        <path d="M-42 -93Q-42 -116 0 -116Q42 -116 42 -93" opacity=".54"/>`
        : '<path class="direction" d="M-43 -115Q0 -130 43 -115V-43L0 -4L-43 -43Z"/>'}
      ${generic ? "" : '<path d="M-13 -86L0 -102L13 -86Z" fill="currentColor" stroke="none"/>'}
    </g>`).join("")}
  </g>`;
}

function centerButtons(ps, generic) {
  const panel = ps ? `
    <path d="M1042 410Q1020 420 1028 454L1068 659Q1086 731 1162 731H1526Q1602 731 1620 659L1660 454Q1668 420 1646 410"/>
    <path fill="url(#padEdge)" d="M1100 374Q1344 359 1588 374Q1663 376 1645 460L1606 639Q1590 710 1526 710H1162Q1098 710 1082 639L1043 460Q1025 376 1100 374Z"/>
    <rect x="1308" y="929" width="72" height="14" rx="7"/>` : "";
  return panel + ["View", "Menu"].map((key,i) => {
    const x = ps ? 988 : 1229;
    const icon = i ? '<path d="M-15 -11H15M-15 0H15M-15 11H15"/>'
      : ps ? '<path d="M-17 6l-7 -9M0 4V-12M17 6l7 -9"/>'
      : '<path d="M-11 0H-16V-13H4V-9M-4 -1H16V13H-4Z"/>';
    const button = ps ? `<rect class="cap" x="-18" y="-34" width="36" height="68" rx="18" transform="rotate(${i ? 12 : -12})"/>`
      : generic ? `<rect x="-53" y="-30" width="106" height="60" rx="30" opacity=".35"/>
        <rect class="cap" x="-42" y="-20" width="84" height="40" rx="20"/>`
      : '<circle r="40" opacity=".4"/><circle class="cap" r="33"/>';
    return `<g data-key="${key}" transform="translate(${i ? 2688-x : x} ${ps ? 496 : 630})">
      ${button}${generic ? "" : `<g pointer-events="none" transform="translate(0 ${ps ? -55 : 0})">${icon}</g>`}
    </g>`;
  }).join("");
}

function faceButtons(ps, generic) {
  const symbols = {
    A: "M-23 -23L23 23M23 -23L-23 23",
    B: "M-27 0a27 27 0 1 0 54 0a27 27 0 1 0 -54 0",
    X: "M-23 -23H23V23H-23Z",
    Y: "M0 -29L27 19H-27Z",
  };
  return [["A",0,1],["B",1,0],["X",-1,0],["Y",0,-1]].map(([key,u,v]) => {
    const x = (ps ? 1817 : 1755) + 110*u;
    const y = ps ? 663 + 110*v : 630 + 108*v;
    const r = ps ? 51 : 53;
    return `<g data-key="${key}" transform="translate(${x} ${y})">
      <circle class="cap" r="${r}"/>
      <path d="M${5-r} 0a${r-5} ${r-5} 0 0 1 ${2*r-10} 0" opacity=".44"/>
      ${ps ? `<path d="${symbols[key]}" stroke-width="8" stroke-linecap="butt" stroke-linejoin="miter"/>`
        : generic ? "" : text(0,0,key,74)}
    </g>`;
  }).join("");
}

export function gamepad(type) {
  const ps = type === "ps", xbox = type === "xbox", generic = type === "generic";
  return `<svg viewBox="550 198 1588 1114" class="padDrawing">
    ${finishes}${padFinish}${housing(ps,xbox)}${centerButtons(ps,generic)}
    ${stick(xbox ? 933 : ps ? 1102 : 1137, xbox ? 630 : 879, "L", ps, generic)}
    ${stick(ps ? 1586 : 1550, 879, "R", ps, generic)}
    ${dpad(xbox ? 1137 : ps ? 868 : 928, xbox ? 881 : ps ? 663 : 630, ps, generic)}
    ${faceButtons(ps,generic)}
  </svg>`;
}
