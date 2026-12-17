// Accès à l'API de l'usine et flux temps réel (SSE).

export class ApiError extends Error {
  constructor(message, status = 0) { super(message); this.status = status; }
}

/** Route absente du serveur (usine lancée avant cette version de l'interface). */
export const isMissingRoute = (e) => e instanceof ApiError && e.status === 404 && (e.message === "Erreur 404" || /route/i.test(e.message));
export const RESTART_HINT = "disponible après le redémarrage de l'usine";

async function req(method, path, body) {
  const opts = { method, headers: {} };
  if (body === undefined && method !== "GET") body = {}; // l'API exige du JSON sur toute écriture
  if (body !== undefined) {
    opts.headers["Content-Type"] = "application/json";
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(path, opts);
  } catch {
    throw new ApiError("Serveur injoignable");
  }
  const ct = res.headers.get("content-type") || "";
  const data = ct.includes("json") ? await res.json().catch(() => null) : await res.text();
  if (!res.ok) throw new ApiError((data && data.error) || `Erreur ${res.status}`, res.status);
  return data;
}

const enc = encodeURIComponent;

export const api = {
  config: () => req("GET", "/api/config"),
  state: () => req("GET", "/api/state"),
  ticket: (id) => req("GET", `/api/tickets/${enc(id)}`),
  createTicket: (body) => req("POST", "/api/tickets", body),
  patchTicket: (id, body) => req("PATCH", `/api/tickets/${enc(id)}`, body),
  comment: (id, text) => req("POST", `/api/tickets/${enc(id)}/comment`, { text }),
  action: (id, action, note) => req("POST", `/api/tickets/${enc(id)}/action`, note ? { action, note } : { action }),
  diff: (runId) => req("GET", `/api/runs/${enc(runId)}/diff`),
  conversation: (cid) => req("GET", `/api/conversations/${enc(cid)}`),
  pilotMessage: (text, images = []) => req("POST", "/api/pilot/message", images.length ? { text, images } : { text }),
  factory: (action) => req("POST", `/api/factory/${enc(action)}`),
  setParallel: (parallel) => req("PUT", "/api/factory/parallel", { parallel }),
  /** Snapshots git (tags snap/*) et rollback du jeu + tickets. */
  snapshots: () => req("GET", "/api/snapshots"),
  createSnapshot: (name, note) => req("POST", "/api/snapshots", note ? { name, note } : { name }),
  rollbackSnapshot: (tag) => req("POST", "/api/snapshots/rollback", { tag }),
  deleteSnapshot: (tag) => req("DELETE", `/api/snapshots?tag=${enc(tag)}`),
  /** Lance le jeu (tools/jouer.sh). Repli sur le relais :4801 si l'usine en cours n'a pas encore la route. */
  playGame: async () => {
    try {
      return await req("POST", "/api/game/play");
    } catch (e) {
      if (!isMissingRoute(e)) throw e;
      try {
        return await req("POST", "http://127.0.0.1:4801/play");
      } catch (e2) {
        // Ni la route (usine pas encore redémarrée) ni le relais : dire quoi faire plutôt que « Serveur injoignable ».
        if (e2 instanceof ApiError && !e2.status) throw new ApiError("Redémarre l'usine pour lancer le jeu depuis l'interface (ou lance tools/jouer.sh)");
        throw e2;
      }
    }
  },
  projects: () => req("GET", "/api/projects"),
  createProject: (body) => req("POST", "/api/projects", body),
  openProject: (slug) => req("POST", `/api/projects/${enc(slug)}/open`),
  conception: () => req("GET", "/api/conception"),
  conceptionAnswers: (answers) => req("POST", "/api/conception/answers", { answers }),
  conceptionAssets: (decisions) => req("POST", "/api/conception/assets", { decisions }),
  conceptionMessage: (text) => req("POST", "/api/conception/message", { text }),
  approveConception: (note) => req("POST", "/api/conception/approve", note ? { note } : {}),
  rejectConception: (note) => req("POST", "/api/conception/reject", { note }),
  /** Ouvre un nouveau cycle de conception (seulement en production). */
  continueConception: (intent) => req("POST", "/api/conception/continue", { intent }),
  /** Personnel : modèles, réflexion, limites. PUT n'envoie que ce qui change. */
  staff: () => req("GET", "/api/staff"),
  putStaff: (patch) => req("PUT", "/api/staff", patch),
  validerJalon: (id, note) => req("POST", `/api/milestones/${encodeURIComponent(id)}/valider`, note ? { note } : {}),
  telegram: () => req("GET", "/api/telegram"),
  putTelegram: (patch) => req("PUT", "/api/telegram", patch),
  telegramPair: () => req("POST", "/api/telegram/pair", {}),
  telegramUnlink: () => req("POST", "/api/telegram/unlink", {}),
  telegramTest: () => req("POST", "/api/telegram/test", {}),
  /** Mesures : inférence (par rôle, par jour), runs, phases, types, contrôles. */
  metrics: () => req("GET", "/api/metrics"),
  /** Inventaire des assets du jeu et ateliers. */
  assets: () => req("GET", "/api/assets"),
  assetHistory: (path) => req("GET", `/api/assets/history?path=${enc(path)}`),
  simplifyAsset: (path, ratio, agressif = false, preview = false) =>
    req("POST", "/api/assets/simplifier", { path, ratio, agressif, preview }),
  ateliers: () => req("GET", "/api/ateliers"),
  atelier: (id) => req("GET", `/api/ateliers/${enc(id)}`),
  createAtelier: (body) => req("POST", "/api/ateliers", body),
  atelierMessage: (id, text, images = [], scope = null) => req("POST", `/api/ateliers/${enc(id)}/message`, {
    text,
    ...(images.length ? { images } : {}),
    ...(scope?.cible ? { cible: scope.cible } : {}),
    ...(scope?.piece ? { piece: scope.piece } : {}),
  }),
  validerAtelier: (id, version, note, simplifier = null) => req("POST", `/api/ateliers/${enc(id)}/valider`, {
    ...(version ? { version } : {}),
    ...(note ? { note } : {}),
    ...(simplifier ? { simplifier } : {}),
  }),
  abandonnerAtelier: (id) => req("POST", `/api/ateliers/${enc(id)}/abandonner`),
  /** Assemblage complet : { placements, versions, materiaux } (voir API.md). */
  atelierAssemblage: (id, body) => req("PUT", `/api/ateliers/${enc(id)}/assemblage`, body),
  /** Rendu Godot de l'assemblage (quelques secondes). */
  atelierApercu: (id) => req("POST", `/api/ateliers/${enc(id)}/apercu`),
  /** Forme simple (nouvelle sous-partie, ajout ou soustraction CSG). */
  atelierForme: (id, body) => req("POST", `/api/ateliers/${enc(id)}/forme`, body),
  /** Opération booléenne entre deux sous-parties de l'assemblage. */
  atelierBooleen: (id, body) => req("POST", `/api/ateliers/${enc(id)}/booleen`, body),
  /** Prévisualisation de simplification du maillage avant validation. */
  atelierSimplifier: (id, body) => req("POST", `/api/ateliers/${enc(id)}/simplifier`, body),
  /** Envoie un fichier brut (corps = le fichier) ; renvoie { path } relatif au dépôt du jeu. */
  /** kind : « asset » (fichier du jeu, commité) ou « piece » (pièce jointe de retour, hors git). */
  upload: async (file, kind = "asset") => {
    let res;
    try {
      res = await fetch(`/api/conception/upload?name=${enc(file.name)}&kind=${kind}`, {
        method: "POST", headers: { "Content-Type": file.type || "application/octet-stream" }, body: file,
      });
    } catch {
      throw new ApiError("Serveur injoignable");
    }
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new ApiError((data && data.error) || `Erreur ${res.status}`, res.status);
    return data;
  },
  /** Texte d'un fichier du projet (Markdown d'une section…). */
  fileText: async (path) => {
    let res;
    try { res = await fetch(fileUrl(path)); } catch { throw new ApiError("Serveur injoignable"); }
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new ApiError((data && data.error) || `Erreur ${res.status}`, res.status);
    }
    return res.text();
  },
};

export const fileUrl = (path) => `/api/files?path=${enc(path)}`;
/** Un asset à une révision git donnée (comparer avant/après). */
export const assetRevUrl = (path, rev) => `/api/assets/file?path=${enc(path)}&rev=${enc(rev)}`;

/* ---------- Magasin global ---------- */

export const store = {
  config: null,
  state: null,
  /** Phase du projet ouvert (null sans projet). */
  get phase() { return this.state?.project?.phase ?? null; },
  connected: false,
  listeners: new Set(),
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
  emit(kind, payload) { for (const fn of this.listeners) { try { fn(kind, payload); } catch (e) { console.error(e); } } },
  /** Remplace un ticket localement (réponse d'un PATCH) en attendant le prochain `state`. */
  putTicket(t) {
    if (!this.state) return;
    const i = this.state.tickets.findIndex((x) => x.id === t.id);
    if (i >= 0) this.state.tickets[i] = t; else this.state.tickets.push(t);
    this.emit("state");
  },
  /** Remplace la vue de conception localement (réponse d'un POST) en attendant le prochain `state`. */
  putConception(view) {
    if (!this.state || !view) return;
    this.state.conception = view;
    if (this.state.project) this.state.project.phase = view.phase;
    this.emit("state");
  },
};

const evKey = (e) => `${e.at}|${e.kind}|${e.ticketId}|${e.message}`;

export function connectStream() {
  let retry = 1000;
  const open = () => {
    const es = new EventSource("/api/stream");
    es.onopen = () => { retry = 1000; store.connected = true; store.emit("conn"); };
    es.addEventListener("state", (e) => {
      store.state = JSON.parse(e.data);
      store.connected = true;
      store.emit("state");
    });
    es.addEventListener("timeline", (e) => {
      const ev = JSON.parse(e.data);
      const tl = store.state?.timeline;
      if (!tl) return;
      const k = evKey(ev);
      if (tl.slice(-30).some((x) => evKey(x) === k)) return;
      tl.push(ev);
      if (tl.length > 200) tl.splice(0, tl.length - 200);
      store.emit("timeline", ev);
    });
    es.onerror = () => {
      es.close();
      store.connected = false;
      store.emit("conn");
      setTimeout(open, retry);
      retry = Math.min(retry * 2, 15000);
    };
  };
  open();
}

/** Flux d'une conversation ; renvoie la fonction de fermeture. */
export function openConversationStream(cid, onView, onConn) {
  let es = null, closed = false, retry = 1000;
  const open = () => {
    if (closed) return;
    es = new EventSource(`/api/conversations/${enc(cid)}/stream`);
    es.onopen = () => { retry = 1000; onConn?.(true); };
    es.addEventListener("view", (e) => onView(JSON.parse(e.data)));
    es.onerror = () => {
      es.close();
      onConn?.(false);
      if (!closed) setTimeout(open, retry);
      retry = Math.min(retry * 2, 15000);
    };
  };
  open();
  return () => { closed = true; es?.close(); };
}
