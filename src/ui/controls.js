// Each row links a game action to both diagrams. Input switching remains automatic.
const bindings = [
  ["Move", "W A S D", "LS"],
  ["Look", "Mouse", "RS"],
  ["Sprint", "Shift", "L3"],
  ["Jump / vault / climb", "Space", "A"],
  ["Crouch / slide", "C Ctrl", "B"],
  ["Toggle prone", "Z", "R3"],
  ["Lean left / right", "Q E", "LB RB"],
  ["Fire", "LMB", "RT"],
  ["Aim", "RMB", "LT"],
  ["Reload", "R", "X"],
  ["Swap weapon", "1 2 Wheel", "Y"],
  ["Inspect", "I", "↓"],
  ["Field kit", "B", "↑"],
  ["Map & stats", "Tab", "View"],
  ["Match menu", "Esc", "Menu"],
];
function key(label, x, y, w = 30, h = 30, radius = 4) {
  return `<g data-key="${label}"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${radius}"/>
    <text x="${x+w/2}" y="${y+h/2+5}">${label}</text></g>`;
}
function keyboard() {
  const keys = [
    ["Esc", "1", "2", "", "", "", "", "", ""],
    ["Tab", "Q", "W", "E", "R", "", "", "", "I"],
    ["", "A", "S", "D", "", "", "", ""],
    ["Shift", "Z", "", "C", "", "B", "", ""],
    ["Ctrl", "", "Space"],
  ];
  let svg = "";
  keys.forEach((row, i) => {
    let x = 5;
    for (const label of row) {
      const w = label === "Space" ? 153 : label === "Shift" ? 55 :
        label === "Ctrl" ? 43 : label === "Tab" ? 36 :
        i === 2 && x === 5 ? 44 : 22;
      svg += key(label, x, 20 + i * 35, w);
      x += w + 5;
    }
  });
  return svg + `<path d="M265 67 Q265 22 310 22 Q355 22 355 67 V127 Q355 184 310 184 Q265 184 265 127Z"/>
    ${key("LMB",271,44,37,41,9)}${key("RMB",312,44,37,41,9)}
    ${key("Wheel",284,91,52,24,7)}${key("Mouse",282,133,56,28,12)}`;
}
function gamepad() {
  return `<path d="M94 41 Q52 38 40 77 L17 169 Q15 199 43 198 Q59 198 88 159 L272 159 Q301 198 317 198 Q345 199 343 169 L320 77 Q308 38 266 41Z"/>
    ${key("LT",66,5,50,24,8)}${key("RT",244,5,50,24,8)}
    ${key("LB",60,33,62,22,6)}${key("RB",238,33,62,22,6)}
    ${key("View",134,68,42,21,10)}${key("Menu",184,68,42,21,10)}
    ${key("LS",62,66,47,47,24)}${key("L3",68,119,35,20,8)}
    ${key("RS",193,99,47,47,24)}${key("R3",246,132,34,20,8)}
    ${key("↑",128,100,24,24)}${key("↓",128,127,24,24)}
    ${key("X",243,78,25,25,13)}${key("B",293,78,25,25,13)}
    ${key("Y",268,54,25,25,13)}${key("A",268,102,25,25,13)}`;
}
export function setupControls() {
  const buttons = document.querySelectorAll(".deviceSwitch button");
  const diagram = document.getElementById("deviceDiagram");
  const list = document.getElementById("assignments");
  function show(device) {
    buttons.forEach((b, i) => {
      b.setAttribute("aria-pressed", String(i === device));
      document.getElementById(b.getAttribute("aria-controls")).hidden = i !== device;
    });
    diagram.innerHTML = `<svg viewBox="0 0 360 205">${device ? gamepad() : keyboard()}</svg>`;
    list.replaceChildren();
    for (const [action, keyboardKeys, padKeys] of bindings) {
      const row = document.createElement("div");
      const labels = (device ? padKeys : keyboardKeys).split(" ");
      row.innerHTML = `<dt>${action}</dt><dd>${labels.map(k => "<kbd>"+k+"</kbd>").join("")}</dd>`;
      row.onmouseenter = () => highlight(labels);
      list.append(row);
    }
    function highlight(labels) {
      for (const g of diagram.querySelectorAll("g"))
        g.classList.toggle("lit", labels.includes(g.dataset.key));
    }
    list.onmouseleave = () => highlight(device ? ["LS","RS"] : ["W","A","S","D"]);
    list.onmouseleave();
  }
  buttons.forEach((button, i) => button.onclick = () => show(i));
  show(0);
}
