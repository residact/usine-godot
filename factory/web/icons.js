// Icônes au trait (24×24, style « lucide »), créées en DOM : aucune ressource externe.
const NS = "http://www.w3.org/2000/svg";

const P = (d) => ["path", { d }];
const ICONS = {
  chevron: [P("m9 18 6-6-6-6")],
  tree: [P("M21 12h-8"), P("M21 6H8"), P("M21 18h-8"), P("M3 6v4c0 1.1.9 2 2 2h3"), P("M3 10v6c0 1.1.9 2 2 2h3")],
  kanban: [["rect", { x: 3, y: 3, width: 18, height: 18, rx: 2 }], P("M8 7v7"), P("M12 7v4"), P("M16 7v9")],
  pen: [P("M12 20h9"), P("M16.376 3.622a1 1 0 0 1 3.002 3.002L7.368 18.635a2 2 0 0 1-.855.506l-2.872.838a.5.5 0 0 1-.62-.62l.838-2.872a2 2 0 0 1 .506-.854z")],
  activity: [P("M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2")],
  chat: [P("M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z")],
  users: [P("M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"), ["circle", { cx: 9, cy: 7, r: 4 }], P("M22 21v-2a4 4 0 0 0-3-3.87"), P("M16 3.13a4 4 0 0 1 0 7.75")],
  play: [["polygon", { points: "6 3 20 12 6 21 6 3" }]],
  lock: [["rect", { x: 3, y: 11, width: 18, height: 11, rx: 2 }], P("M7 11V7a5 5 0 0 1 10 0v4")],
  plus: [P("M5 12h14"), P("M12 5v14")],
  search: [["circle", { cx: 11, cy: 11, r: 8 }], P("m21 21-4.3-4.3")],
  collapse: [P("m7 20 5-5 5 5"), P("m7 4 5 5 5-5")],
  expand: [P("m7 15 5 5 5-5"), P("m7 9 5-5 5 5")],
  flag: [P("M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"), P("M4 22v-7")],
  game: [P("M6 12h4"), P("M8 10v4"), P("M15 13h.01"), P("M18 11h.01"), ["rect", { x: 2, y: 6, width: 20, height: 12, rx: 2 }]],
  layers: [P("M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"),
    P("m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"), P("m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65")],
  cycle: [P("M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"), P("M21 3v5h-5"), P("M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"), P("M8 16H3v5")],
  cpu: [["rect", { x: 4, y: 4, width: 16, height: 16, rx: 2 }], ["rect", { x: 9, y: 9, width: 6, height: 6, rx: 1 }],
    P("M15 2v2"), P("M15 20v2"), P("M2 15h2"), P("M2 9h2"), P("M20 15h2"), P("M20 9h2"), P("M9 2v2"), P("M9 20v2")],
  server: [["rect", { x: 2, y: 2, width: 20, height: 8, rx: 2 }], ["rect", { x: 2, y: 14, width: 20, height: 8, rx: 2 }], P("M6 6h.01"), P("M6 18h.01")],
  save: [P("M15.2 3a2 2 0 0 1 1.4.6l3.8 3.8a2 2 0 0 1 .6 1.4V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"),
    P("M17 21v-7a1 1 0 0 0-1-1H8a1 1 0 0 0-1 1v7"), P("M7 3v4a1 1 0 0 0 1 1h7")],
  sparkles: [P("M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z")],
  x: [P("M18 6 6 18"), P("m6 6 12 12")],
  inbox: [P("M22 12h-6l-2 3h-4l-2-3H2"), P("M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z")],
  check: [P("M20 6 9 17l-5-5")],
  ticket: [P("M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"), P("M13 5v2"), P("M13 17v2"), P("M13 11v2")],
  refresh: [P("M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"), P("M3 3v5h5")],
};

/** Élément <svg> de l'icône `name` (taille en px, trait hérité de la couleur du texte). */
export function icon(name, size = 16, cls = "") {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "ico" + (cls ? " " + cls : ""));
  for (const [tag, attrs] of ICONS[name] || []) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
    svg.append(el);
  }
  return svg;
}
