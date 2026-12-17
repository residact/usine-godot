# API HTTP de l'usine (v1)

Serveur Express de `factory/src/server.ts`, port `--port` (défaut 4800), lié à 127.0.0.1. L'usine est un **hub** : plusieurs
projets (un dépôt git par jeu), **un seul ouvert à la fois**. Toutes les routes de tickets, runs, conversations, conception
portent sur le projet ouvert ; sans projet ouvert elles répondent `409`.
Toutes les routes JSON sont sous `/api`. Les requêtes d'écriture exigent `Content-Type: application/json`.
Une erreur répond `4xx` avec `{ "error": "message en français" }`. L'interface web est servie depuis `factory/web/`
(fichiers statiques, sans étape de build), `marked` depuis `/vendor/marked.esm.js`.

---

## Types

```ts
type TicketStatus =
  | "brouillon"    // écrit par l'humain ou le pilote, pas encore au format ouvrier
  | "pret"         // prêt : l'usine le prendra dès que ses dépendances sont terminées
  | "en_cours"     // un ouvrier travaille (worktree + agent)
  | "verification" // contrôles automatiques (check, périmètre, captures)
  | "revue"        // relecteurs spécialisés en cours
  | "test_humain"  // attend l'humain (fin de jalon, ou décision)
  | "bloque"       // échec après N tentatives, ou question ouverte
  | "termine"      // fusionné (ou validé par l'humain)
  | "abandonne";

interface Ticket {
  id: string;                 // "T-0012"
  title: string;
  status: TicketStatus;
  type: string;               // un des types de usine.yaml (code, contrat, asset, shader, integration, correctif, epic, test_humain…)
  priority: 1 | 2 | 3;        // 1 haute, 3 basse
  milestone: string | null;   // "J1"
  labels: string[];
  depends: string[];          // ids
  files: string[];            // fichiers autorisés (chemins relatifs au dépôt ; finissant par "/" = dossier)
  parent: string | null;      // epic parent
  thinking: "low" | "medium" | "high" | null;
  captures: string[];         // scénarios de capture (chemins), relus par le relecteur visuel
  attempts: number;
  assignee: "pilote" | "ouvrier" | "humain" | "externe" | `externe:${string}` | null;
  created: string;            // ISO
  updated: string;            // ISO
  body: string;               // Markdown du ticket, sans l'en-tête YAML
  path: string;               // chemin du fichier, relatif au dépôt
  blockedBy: string[];        // dépendances pas encore "termine" (calculé)
  run: RunSummary | null;     // dernier passage dans l'usine (calculé)
}

type RunPhase = "preparation" | "travail" | "controles" | "relecture" | "integration" | "fini" | "echec";

interface RunSummary {
  id: string;                 // "T-0012#2" (ticket#tentative)
  ticketId: string;
  attempt: number;
  phase: RunPhase;
  status: "running" | "ok" | "ko" | "aborted";
  paused: boolean;            // suspendu par la pause de l'usine (reprendra à sa phase)
  startedAt: number;          // ms epoch
  endedAt: number | null;
  phaseTimes: Partial<Record<RunPhase, number>>;  // heure d'entrée dans chaque phase (ms epoch)
  failedPhase: RunPhase | null; // pour un run ko/aborted : dernière phase atteinte
  resumePhase: RunPhase | null; // si erreur de l'usine : phase reprise directement par « relancer »
  branch: string;             // "t/T-0012"
  worktree: string;           // chemin absolu
  worker: { conversationId: number | null; model: string; thinking: string };
  gates: GateResult[];
  scope: { changed: string[]; outOfScope: string[] } | null;
  reviews: ReviewResult[];
  captures: string[];         // URLs /api/files?path=… des PNG produits
  error: string | null;       // raison d'échec lisible
  tokens: { input: number; output: number };
}

interface GateResult { name: string; ok: boolean; durationMs: number; excerpt: string; logPath: string }

interface ReviewResult {
  reviewer: string;           // id du relecteur ("perimetre", "api_godot", "tests", "visuel", "perf"…)
  label: string;              // nom lisible
  conversationId: number | null;
  status: "running" | "done" | "failed";
  verdict: "accepte" | "correction" | null;
  points: { ok: boolean; bloquant: boolean; texte: string; fichier?: string }[];
  summary: string | null;
}

interface Milestone {
  id: string; title: string; total: number; done: number; status: "a_venir" | "en_cours" | "test_humain" | "valide";
  // Seulement en test humain : fiche de test exhaustive (critères de sortie Cn, tickets livrés visibles, non-régression,
  // scénarios du pilote vérifiés par le code) et ce qui empêche de valider.
  validation: null | {
    ticketId: string; sheet: { scenarios: number; at: string } | null; criteres: number; livres: number;
    missing: string[] | null;   // éléments sans scénario (null : fiche pas encore rédigée)
    folded: string[];           // autres tickets test_humain du jalon, validés avec lui
    canValidate: boolean; blocker: string | null;
  };
}

interface FactoryState {
  paused: boolean;
  parallel: number;           // ouvriers simultanés max
  running: string[];          // ids des tickets en cours dans l'usine
  model: { url: string; ok: boolean; models: string[]; error: string | null };
  pilot: { conversationId: number; busy: boolean };
  metrics: {
    done: number; failed: number; firstTryRate: number | null;  // 0..1
    medianMinutes: number | null; tokensIn: number; tokensOut: number;
  };
}

type Phase = "conception" | "validation_conception" | "architecture" | "production";
// conception : l'agent concepteur interroge l'humain et écrit docs/conception/ ; aucun ticket ne part.
// validation_conception : conception soumise, l'humain approuve ou refuse (avec une note).
// architecture : seul le ticket d'architecture (fondations, contrats, docs/architecture.md, docs/plan.md) tourne.
// production : le pilote découpe chaque jalon en tickets, les ouvriers les réalisent.

interface ProjectEntry { slug: string; name: string; description: string; dir: string; createdAt: number; phase: Phase | null; actif: boolean; present: boolean }
interface Projects { list: ProjectEntry[]; active: string | null }

interface Question {
  id: string; question: string;
  type: "choix" | "choix_multiple" | "texte" | "nombre" | "oui_non";
  options: string[] | null;   // pour choix / choix_multiple
  recommande: string | null;  // recommandation de l'agent (texte libre, souvent une des options + pourquoi)
  aide: string | null;
}
interface AssetRequest {
  id: string; categorie: "modele_3d" | "texture" | "materiau" | "effet" | "son" | "musique" | "image_reference" | "interface" | "police" | "autre";
  description: string; usage: string; obligatoire: boolean;
  decision: "fichier" | "generer" | "inutile" | null;   // null = l'humain n'a pas encore répondu
  fichiers: string[];         // chemins relatifs au dépôt (assets_utilisateur/…), servables par /api/files
  note: string | null;
}
interface ConceptionView {
  phase: Phase;
  conversationId: number | null;            // conversation du concepteur (voir /api/conversations/:cid)
  sections: { id: string; titre: string; path: string; chars: number; done: boolean }[];  // path → /api/files?path=
  jalons: { id: string; title: string; objectif?: string; sortie?: string[] }[];
  questions: { intro: string; items: Question[]; askedAt: number } | null;  // formulaire en attente de réponse
  assets: AssetRequest[];
  problemes: string[];                      // ce qui manque avant de pouvoir soumettre (calculé par le code)
  submittedAt: number | null; approvedAt: number | null;
  rejections: string[];                     // notes des refus précédents
  architectureTicket: string | null;
  cycle: number;                            // 1 = création du jeu ; 2, 3… = suites (POST /api/conception/continue)
  cycles: { n: number; intent: string; startedAt: number | null; approvedAt: number | null; architectureTicket: string | null;
            courant: boolean; etat: "conception" | "validation_conception" | "architecture" | "production" | "termine";
            milestones: string[]; tickets: string[]; progress: { done: number; total: number } }[];  // toujours au moins le cycle 1
  milestoneCycles: Record<string, number>;  // cycle d'origine de chaque jalon
  lockedMilestones: string[];               // jalons figés pendant un cycle de suite (commencés ou validés)
  references: string[];                     // fichiers de docs/reference/
  fichiers: string[];                       // fichiers de assets_utilisateur/
}

interface TimelineEvent { at: number; ticketId: string | null; kind: string; level: "info" | "ok" | "warn" | "error"; message: string }

// Une conversation d'agent simplifiée pour l'affichage
interface ConversationView {
  conversationId: number;
  role: "concepteur" | "pilote" | "ouvrier" | "relecteur";
  title: string;
  busy: boolean;
  messages: ConversationMessage[];
  live: { text: string; thinking: string; tools: { name: string; args: string; output: string }[] } | null;
  usage: { input: number; output: number };
}
interface ConversationMessage {
  at: number;
  role: "user" | "assistant" | "tool" | "system";
  text: string;               // Markdown
  thinking?: string;
  toolCalls?: { id: string; name: string; args: string }[];
  tool?: { callId: string; name: string; isError: boolean; images?: string[] };  // images : URLs data: ou /api/files
}
```

---

## Routes

| Méthode | Chemin | Corps | Réponse |
|---|---|---|---|
| GET | `/api/projects` | — | `Projects` |
| POST | `/api/projects` | `{ name, description?, dir?, references?: string \| string[], open?: boolean }` | `201 { project, list, active }`. Crée le dépôt du jeu depuis `template/` (dossier par défaut `~/DEV/jeux/<slug>`), copie les documents de référence (chemins de fichiers ou dossiers sur la machine) dans `docs/reference/`, commit initial, puis l'ouvre (sauf `open: false`). La conception commence dès que le modèle répond |
| POST | `/api/projects/register` | `{ dir }` | ajoute un dépôt de jeu existant (avec `usine.yaml`) au registre |
| POST | `/api/projects/:slug/open` | — | `Projects`. Ferme le projet ouvert (ses runs reprendront plus tard) et ouvre celui-ci |
| GET | `/api/conception` | — | `ConceptionView` |
| POST | `/api/conception/answers` | `{ answers: { [questionId]: string \| number \| boolean \| string[] }, }` (clé spéciale `_remarque` : texte libre) | `ConceptionView`. Réponses au formulaire en attente, transmises au concepteur |
| POST | `/api/conception/upload?name=<nom>&kind=asset\|piece` | corps brut (le fichier, n'importe quel Content-Type, 200 Mo max) | `{ path }` (relatif au dépôt). `kind=asset` (défaut) : fichier du jeu, `assets_utilisateur/`, commité aussitôt. `kind=piece` : pièce jointe de retour (capture de bug, photo pour le pilote), `.usine/pieces/`, hors git, supprimée après 30 jours |
| POST | `/api/conception/continue` | `{ intent }` (obligatoire : ce que l'humain veut pour la suite) | `ConceptionView`. Seulement en `production` : ouvre un nouveau cycle de conception (`cycle` + 1, phase `conception`). La production continue pendant ce cycle ; les jalons commencés ou validés sont figés (`lockedMilestones`). À l'approbation : ticket d'architecture de mise à jour, puis le pilote planifie le premier jalon à venir |
| POST | `/api/conception/assets` | `{ decisions: { id, decision, fichiers?, note? }[] }` | `ConceptionView`. `decision: "fichier"` exige un fichier envoyé (upload d'abord, puis son `path` dans `fichiers`) |
| POST | `/api/conception/message` | `{ text }` | `ConceptionView`. Message libre au concepteur (pendant la validation : repasse en conception) |
| POST | `/api/conception/approve` | `{ note? }` | `ConceptionView`. Conception commitée, ticket d'architecture créé, phase `architecture` |
| POST | `/api/conception/reject` | `{ note }` (obligatoire) | `ConceptionView`. Retour en conception, la note part au concepteur |
| POST | `/api/game/play` | — | `202 { pid, log }`. Lance `tools/jouer.sh` du projet ouvert dans une fenêtre (réimport puis jeu), détaché, sortie dans `.usine/logs/jouer.log`. `409` si le jeu tourne déjà ou si l'usine n'a pas d'écran (`DISPLAY`/`WAYLAND_DISPLAY`). Sans cette route (usine plus ancienne), l'interface se replie sur le relais `scripts/jouer-relais.ts` (`POST http://127.0.0.1:4801/play`) |
| GET | `/api/metrics` | — | `{ since, inference: { total, byRole: {[role]}, byDay: [{day,…}] } (chaque stat : requests, ms, input, output, cacheRead, errors, avgMs, outputPerSec, cacheRate ; mesuré par l'usine depuis \`since\`), runs: { total, running, ok, ko, tokens, wallHours (depuis le 1er run), workerHours (somme des durées de runs), phases: {[phase]: {medianMs,totalMs}}, byType: {[type]: {ok,ko,medianMinutes,firstTryRate}}, byDay: [{day,ok,ko,runMinutes}], gates: {[nom]: {runs,fails,medianMs}} }, tickets: { byStatus, total } }` |
| GET | `/api/assets` | — | `{ assets: AssetEntry[], ateliers: Atelier[] }`. AssetEntry : `{ path, kind: "modele"\|"texture"\|"materiau"\|"shader"\|"effet"\|"son"\|"source", ext, size, mtime, fournie, usedInGame, usedBy: string[], assembly: {role: "root"\|"piece"\|"texture"\|"preview", root, atelier?, titre?, piecesCount?} \| null, commit: {hash,at,subject,ticket}\|null, versions }` (jeu + assets_utilisateur, plus récents d'abord). Fichier courant : `/api/files?path=` |
| GET | `/api/assets/history?path=` | — | `{ history: {hash,at,subject,ticket}[] }` (commits qui ont touché l'asset) |
| GET | `/api/assets/file?path=&rev=` | — | le fichier à cette révision (binaire, type selon l'extension) : comparer avant/après |
| POST | `/api/assets/simplifier` | `{ path, ratio (0.05..1), agressif?, preview? }` | `{ before, after, fichier? (si preview), path? }`. Simplifie un `.glb` de `game/` ou `assets_utilisateur/` via `gltfpack` ; avec `preview: true`, écrit un aperçu temporaire, sinon remplace le fichier et le commite |
| GET | `/api/ateliers` · `/api/ateliers/:id` | — | `{ ateliers: Atelier[] }` · `/api/ateliers/:id` (et les réponses des routes d'un atelier) ajoute `bibliotheque: {chemin, source: "discussion"\|"atelier"}[]` : images envoyées dans la discussion puis textures déjà posées, sans doublon de contenu. `Atelier` : `{ images?: string[] (images jointes par l'humain, dans l'ordre),  id: "A-1", titre, description, kind, cible: string\|null, usage, statut: "preparation"\|"en_cours"\|"valide"\|"abandonne", conversationId (chat : /api/conversations/:cid et son flux), worktree, versions: {n, piece? (absente : « principal »), fichier, source, apercu, note, at}[] (chemins pour /api/files), assemblage?: Assemblage, ticketId, createdAt, updatedAt }`. `Assemblage` (asset en plusieurs pièces) : `{ rev, placements: {id: "<piece>-<k>", piece, position: [x,y,z] (m), rotation: [rx,ry,rz] (degrés, ordre XYZ), echelle: [sx,sy,sz]}[] (repère Godot : Y haut, avant −Z), versions: {[piece]: n} (absente : la plus récente), materiaux: {["piece/materiau"]: {couleur?: "#rrggbb", metal?, rugosite? (0..1), emission?: "#rrggbb", texture?: chemin, taille? (m par répétition), decalage?: [du, dv] (glissement, en répétitions, 0..1), angle? (degrés), projection?: true (peint avec les vues de référence projetées)}}, animations?: {id, nom, mode: "une_fois"\|"boucle"\|"ping_pong"\|"bascule"\|"parametre", duree, lissage: "linear"\|"smooth"\|"ease_in"\|"ease_out", description?, pistes: {cible, pivot?: [x,y,z], cles: {t, position?, rotation?, echelle?, visible?}[]}[]}[], points?: {id, parent?, position: [x,y,z], rotation?: [rx,ry,rz], role?}[], fichier: .glb fusionné\|null, apercu: rendu Godot (PNG)\|null, apercuRev, parHumain, boite?: {min, max} (boîte englobante de l'assemblage : la visionneuse en tire les mêmes UV de projection que l'usine, même pour une pièce seule), colonnes?: {[vue]: number[]} (étendue verticale du modèle assemblé dans chaque colonne de la carte de profondeur de la vue, 2 fractions par colonne, −1 = vide : calage de la projection, identique dans la visionneuse) }`. Références (outil `mesurer_references` de l'agent) : `references?: {vue: "face"\|"arriere"\|"cote_gauche"\|"cote_droit"\|"dessus"\|"dessous", image}[]` (copies figées), `longueur?` (m), `projection?: {texture (planche des vues recadrées, JPEG), vues: {[vue]: [u0, v0, largeur, hauteur]} (cadre de chaque vue dans la planche, 0..1), colonnes?: {[vue]: number[]} (étendue verticale de la silhouette de référence sur 128 colonnes du cadre, 2 fractions par colonne, −1 = vide)}`, `comparaison?: {cible, vues: {vue, iou}[], moyenne, at}` (dernière comparaison du modèle aux références) |
| POST | `/api/ateliers` | `{ titre, description, kind?, cible? (asset existant à modifier), usage?, images?: string[] (chemins d'upload) }` | `201 Atelier` (statut `preparation` pendant la création de la copie de travail, puis `en_cours`) |
| POST | `/api/ateliers/:id/message` | `{ text, images?: string[], cible?: "assemblage"\|"piece", piece?: string }` | `Atelier`. Retour de l'humain à l'agent (images jointes et ciblage optionnel d'une pièce ou de l'assemblage complet) |
| POST | `/api/ateliers/:id/valider` | `{ version?: number, note?, simplifier?: { ratio: number, agressif?: boolean } }` | `Atelier` (statut `valide`, `ticketId`). Sans `version` : l'assemblage s'il y en a un (un `.glb` fusionné avec matières, textures, animations glTF et nœuds de points d'attache, les pièces dans `pieces/`, `textures/`, `assemblage.json`, rendu Godot), sinon la dernière version. Si `simplifier` (`ratio < 1`), le `.glb` final est simplifié avant commit (les sources `pieces/` restent intactes). Commité dans `assets_utilisateur/atelier/<id>-<nom>/` ; un ticket « asset » (brouillon, label `atelier`) part au pilote pour l'intégrer au jeu |
| POST | `/api/ateliers/:id/abandonner` | — | `Atelier` (statut `abandonne`) |
| PUT | `/api/ateliers/:id/assemblage` | `{ placements: {piece, position?, rotation?, echelle?}[], versions?: {[piece]: n}, materiaux?: {["piece/materiau"]: réglages}, animations?: AnimationClip[], points?: PointAttache[] }` (état complet) | `Atelier`. Contrôlé par le code (pièce et matériau existants, couleurs, bornes, pistes d'animations valides) ; une texture (chemin du dépôt, ex. upload `kind=piece`) est figée dans `.usine/atelier/<id>/textures/` ; le `.glb` fusionné est reconstruit (`rev` + 1) et l'agent reçoit l'état avec le message suivant. 400 avec la raison sinon |
| POST | `/api/ateliers/:id/apercu` | — | `Atelier`. Rendu Godot de l'assemblage (planche face, côté, dessus, 3/4 dans `assemblage.apercu`), quelques secondes |
| POST | `/api/ateliers/:id/forme` | `{ mode: "nouvelle"\|"ajouter"\|"supprimer", nom?, forme: "box"\|"cyl"\|"sphere"\|"cone"\|"torus"\|"pipe", params, position?, rotation?, echelle?, couleur?, materiau?, cibles?: string[], piece?: string }` | `Atelier`. Crée une forme simple (nouvelle sous-partie) ou l'ajoute/soustrait par CSG à une ou plusieurs sous-parties (crée une nouvelle version par pièce touchée) |
| POST | `/api/ateliers/:id/booleen` | `{ op: "add"\|"cut", cibleId, outilId, retirerOutil?: boolean }` | `Atelier`. Fusionne ou découpe la sous-partie `cibleId` avec `outilId` (crée une nouvelle version de la pièce cible, retire `outilId` par défaut) |
| POST | `/api/ateliers/:id/simplifier` | `{ version?: number \| null, ratio (0.05..1), agressif? }` | `{ before, after, fichier, source }`. Prévisualise la simplification de maillage (`gltfpack`) de l'assemblage ou d'une version |
| GET | `/api/staff` | — | `Staff` : `{ endpoint, available: string[] (modèles servis), modelOk, vision, contextWindow, maxTokens, pilotCompactAt, keepRecentTokens, parallel, maxLlmConcurrency, maxAttempts, workerTimeoutMin, reviewerTimeoutMin, roles: { role: "pilote"\|"concepteur"\|"ouvrier"\|"relecteur", model, thinking, maxTokens (plafond de réponse effectif), maxTokensOwn (réglage propre au rôle, null : le global), conversations }[], specialites: { type, thinking }[], reviewers: { id, label }[], usage: { pilote: {input,output}, concepteur: {input,output}, ouvriers: {input,output} (ouvriers + relecteurs, somme des runs), runs } }` |
| PUT | `/api/staff` | sous-ensemble de `{ roles: { [role]: { model?, thinking?, maxTokens?: number \| null } }, contextWindow?, maxTokens?, pilotCompactAt?, parallel?, maxLlmConcurrency?, maxAttempts?, workerTimeoutMin?, reviewerTimeoutMin? }` | `Staff`. Tout est validé avant d'appliquer (400 sinon) ; écrit `usine.yaml` (commentaires gardés) et le commite ; reconfigure pilote et concepteur tout de suite, ouvriers et relecteurs à leur prochaine conversation. `thinking` ∈ off, minimal, low, medium, high, xhigh ; `maxTokens × 2 ≤ contextWindow` (global et par rôle) ; `roles[r].maxTokens: null` rend le rôle au réglage global. Le plafond du rôle est appliqué à chaque requête au modèle (pilote, concepteur, ouvrier — atelier compris —, relecteur) |
| GET | `/api/telegram` | — | `Telegram` : `{ configured, token: string (masqué) \| null, enabled, running, bot: "@nom" \| null, error: string \| null, chat: { id, name } \| null, pairing: { code, until } \| null, uiUrl, notify: { testHumain, jalon, bloque } }`. Réglages de l'usine (tous projets), hors dépôts : `.usine/telegram.json` (0600) |
| PUT | `/api/telegram` | `{ token?: string \| null, enabled?, uiUrl?, notify?: Partial<notify> }` | `Telegram` ; 400 `{ error }` si le jeton est refusé par Telegram. Changer de jeton délie le chat |
| POST | `/api/telegram/pair` · `/unlink` · `/test` | — | `Telegram`. `pair` : code à 6 chiffres valable 10 min, à envoyer au bot (« /start CODE ») depuis le chat à relier (un seul chat autorisé). `test` envoie un message d'essai. Le bot : /etat, /tests, /pause, /reprendre ; tout autre message ou photo va au pilote, dont la réponse revient dans le chat ; notifications des tests humains, fusions à valider, jalons prêts à valider et tickets bloqués |
| POST | `/api/milestones/:id/valider` | `{ note? }` | Le jalon (comme dans `state.milestones`). Valide le ticket de test du jalon et les validations humaines qu'il englobe ; 409 `{ error }` si la fiche n'est pas complète ou si un ticket du jalon est encore en cours |
| GET | `/api/config` | — | sans projet ouvert : `{ project: null, projects: Projects, … listes vides }` ; sinon `{ project: { slug, name, description, phase }, projects, statuses: {id,label,color}[], types: {id,label}[], reviewers: {id,label,description}[], milestones: {id,title}[], budgets: { assets: {maxTriangles,maxGlbKb,maxTexturePx}, perf: {maxPhysicsMs,maxOrphans,regressionPct} }, links: {label,url}[] }` |
| GET | `/api/state` | — | `{ project: { slug, name, description, dir, phase } \| null, projects: Projects, conception: ConceptionView \| null, factory: FactoryState \| null, tickets: Ticket[], runs: RunSummary[], milestones: Milestone[], timeline: TimelineEvent[] }` (runs : actifs + 50 derniers ; timeline : 200 derniers) |
| GET | `/api/stream` | — | SSE. `event: state` → même objet que `/api/state` (au plus toutes les 500 ms quand quelque chose change, et toutes les 15 s sinon) ; `event: timeline` → un `TimelineEvent` |
| GET | `/api/tickets/:id` | — | `{ ticket: Ticket, runs: RunSummary[], history: TimelineEvent[] }` |
| POST | `/api/tickets` | `{ title, type?, body?, priority?, milestone?, labels?, depends?, files?, status? }` | `Ticket` créé (statut par défaut `brouillon` ; seuls `brouillon` et `pret` sont acceptés à la création) |
| PATCH | `/api/tickets/:id` | n'importe quel sous-ensemble de `{ title, status, type, priority, milestone, labels, depends, files, body, thinking, captures }` | `Ticket`. Un ticket dans l'usine (`en_cours`, `verification`, `revue`) refuse tout changement sauf `priority` ; utiliser l'action `arreter` d'abord |
| POST | `/api/tickets/:id/comment` | `{ text }` | `{ ok: true }` — ajouté au journal du ticket et transmis au pilote |
| POST | `/api/tickets/:id/action` | `{ action: "relancer" \| "pilote" \| "arreter" \| "abandonner" \| "valider" \| "refuser", note? }` | `{ ok: true }`. `pilote` : remonte un ticket bloqué au pilote avec note facultative ; `valider`/`refuser` : pour un ticket `test_humain` (refuser = la note part au pilote, qui crée les correctifs) |
| GET | `/api/runs/:runId/diff` | — | `text/plain` : le diff du run par rapport à sa base |
| GET | `/api/conversations/:cid` | — | `ConversationView` |
| GET | `/api/conversations/:cid/stream` | — | SSE `event: view` → `ConversationView` (à chaque commit qui la touche, au plus toutes les 300 ms) |
| POST | `/api/pilot/message` | `{ text, images?: string[] }` (chemins rendus par l'upload ; le serveur joint les images au message du modèle) | `{ ok: true }` — message de l'humain au pilote |
| POST | `/api/factory/:action` | — (`pause` \| `resume`) | `FactoryState`. Pause : aucun ticket ne démarre et les runs en cours sont suspendus sans rien perdre (tour de l'ouvrier interrompu puis repris dans la même conversation, relecture en cours refaite, contrôles et intégration finissent leur étape) ; chaque run garde sa phase, même après un redémarrage (`RunSummary.paused`). Reprise : les runs repartent de leur phase |
| PUT | `/api/factory/parallel` | `{ parallel: 1..8 }` | `FactoryState` |
| GET | `/api/snapshots` | — | `{ head, branch, dirty: string[], snapshots: SnapshotInfo[] }`. Liste les snapshots du projet (tags git annotés `snap/*`), du plus récent au plus ancien. `SnapshotInfo` : `{ tag, name, note, commit, shortCommit, commitSubject, createdAt, isCurrent, commitsAhead, commitsBehind, auto }` |
| POST | `/api/snapshots` | `{ name, note? }` | `201 SnapshotInfo`. Commite `tickets/` (et `assets_utilisateur/`), puis pose un tag git annoté `snap/<date>-<slug>` sur `HEAD` |
| POST | `/api/snapshots/rollback` | `{ tag }` | `{ rolledBackTo: SnapshotInfo, backup: SnapshotInfo \| null, tickets: number }`. Met l'usine en pause, arrête les runs actifs, crée un snapshot automatique de sauvegarde si `HEAD` n'est pas déjà tagué, supprime les worktrees de tickets, réinitialise `main` (`reset --hard` + `clean -fd`) sur `tag`, recharge `tickets/`, resynchronise les jalons et réimporte Godot |
| DELETE | `/api/snapshots?tag=<tag>` | — | `{ ok: true }`. Supprime le tag git `snap/*` (sans toucher aux commits) |
| GET | `/api/assist/guide` | — | `text/markdown`. Guide rapide prêt pour toute IA externe (URL, projet, matrice de délégation, commandes) |
| GET | `/api/assist/context` | — | `{ project, factory, currentMilestone, blocked, external, inProgress, readyCount, recentFailures, recentEvents, perf, types, reserved, reservedOverrideTypes }`. État complet pour diagnostic par une IA externe |
| GET | `/api/assist/tickets/:id` | — | `{ ticket, blockedBy, worktree, branch, runs, lastDiff, history }` |
| POST | `/api/assist/tickets` | `{ title, type?, priority?, milestone?, labels?, depends?, files?, captures?, thinking?, body?, contexte?, contrats?, comportement?, contraintes?, criteres?, tests?, assignTo?: "self"\|"worker"\|"draft", agent?, prepareWorktree? }` | `201 { ticket, worktree, branch, base }`. `assignTo: "self"` passe `en_cours` sous `externe:<agent>` avec worktree prêt ; `assignTo: "worker"` valide `readinessProblems` puis planifie aussitôt |
| POST | `/api/assist/tickets/:id/claim` | `{ agent?, prepareWorktree?, fresh?, stopWorker?, note? }` | `{ ticket, worktree, branch, base, changedFiles }`. Prend la main sur un ticket existant (bloqué, prêt…) |
| POST | `/api/assist/tickets/:id/complete` | `{ agent?, summary?, mode?: "worktree"\|"direct", skipCheck?, skipSmoke?, commitChanges?, allowEmpty?, notifyPilot? }` | `{ ok, ticket, commit, mode, check, smoke }`. Vérifie `check.sh` et `smoke.sh`, fusionne dans `main`, clôt le ticket et prévient le pilote |
| POST | `/api/assist/tickets/:id/release` | `{ to?: "worker"\|"draft"\|"blocked", reason?, removeWorktree?, agent? }` | `{ ticket }`. Rend un ticket pris en charge par une IA externe à l'usine |
| POST | `/api/assist/tickets/:id/comment` | `{ text, agent?, notifyPilot? }` | `{ ticket }`. Ajoute une note datée au journal du ticket |
| GET | `/api/files?path=<chemin>` | — | le fichier (image, journal, Markdown, glb, son) s'il est sous un dossier autorisé du projet : `docs/`, `assets_utilisateur/`, `.cache/shots`, `.cache/assets`, `.usine/`, worktrees. Chemin relatif au dépôt du jeu ou absolu |
