// @ts-ignore — o pacote fornece os tipos do SDK no ambiente instalado.
import OBR from "@owlbear-rodeo/sdk";
import catalogData from "./data/catalog.json";
import {
  ATTRIBUTE_KEYS,
  DISCORD_BACKEND_KEY,
  EXTENSION_ID,
  ROLL_CHANNEL,
  ROOM_ROLLS_KEY,
  SHEET_METADATA_KEY,
  createDefaultSheet,
  derivedValues,
  newInventoryEntry,
  normalizeSheet,
  skillFinal,
  skillPointCost,
  type AttributeKey,
  type CharacterSheet,
  type InventoryEntry,
  type Skill,
} from "./domain";
import { classifyAttack, classifySkillTest, rollDiceFormula } from "./dice";
import "./style.css";

type CatalogEntry = {
  id: string; name: string; kind: string; category?: string; group?: string;
  price?: string; weight?: string; damage?: string; traits?: string; durability?: string; range?: string; family?: string; baseAttack?: number; attribute?: AttributeKey; doses?: string; itemType?: string;
  strength?: string; defense?: string; rd?: string; rdTypes?: string; penalties?: string;
  reactionDefense?: string; ability?: string;
};
type TokenRecord = { id: string; name: string; layer: string; metadata: Record<string, unknown>; sheet?: CharacterSheet };
type RollEntry = { id: string; createdAt: string; player: string; character: string; kind: string; formula: string; rolls: number[]; modifier: number; total: number; target?: number; outcome: string; detail: string };

const obr = OBR as any;
const app = document.querySelector<HTMLDivElement>("#app")!;
const query = new URLSearchParams(window.location.search);
const view = query.get("view") === "sheet" ? "sheet" : "master";
const tokenId = query.get("tokenId") ?? "";
const catalog = catalogData as CatalogEntry[];
const CATALOG_BY_ID = new Map(catalog.map((entry) => [entry.id, entry]));
let ready = false;
let isGM = false;
let currentSheet: CharacterSheet | null = null;
let currentTokenId = "";
let currentTokens: TokenRecord[] = [];
let currentRolls: RollEntry[] = [];
let playerName = "Jogador";
let saveTimer: number | undefined;
let roomWrite = Promise.resolve();
let backendUrl = "";
let mediaLibrary: MediaFile[] = [];
let currentMedia: MediaState | null = null;
let mediaSyncApplying = false;
let lastMediaHeartbeat = 0;
type MediaFile = { id: string; name: string; url: string; mimeType: "image" | "video"; createdAt: number };
type MediaState = { id: string; name: string; url: string; mimeType: "image" | "video"; action: "show" | "play" | "pause" | "seek" | "close"; currentTime: number; updatedAt: number };
let activeTab = "base";
let catalogSearch = "";
let rollFilter = "";

const MEDIA_CHANNEL = `${EXTENSION_ID}/media`;
const ROOM_MEDIA_LIBRARY_KEY = `${EXTENSION_ID}/media-library`;
const ROOM_MEDIA_STATE_KEY = `${EXTENSION_ID}/media-state`;

const OFFICIAL_RACES = [
  "Humanos", "Orcs", "Goblins", "Elfos", "Felinos", "Povo Pedra",
  "Avírios", "Anões", "Mikró", "Gnomos", "Caninos", "Flagelos", "Santos",
];
const OFFICIAL_ARCHETYPES = [
  "Bárbaro", "Batedor", "Guerreiro", "Mago", "Fervoroso",
  "Herdeiro", "Ocultista", "Mestre de Ofícios",
];
const OFFICIAL_SUBRACES: Record<string, string[]> = {
  "Felinos": ["Cattus", "Leoninos", "Lynxari", "Onalis", "Panthari", "Mahiko"],
  "Povo Pedra": ["Miúdo", "Comum", "Colosso"],
  "Avírios": ["Corvos", "Falcões", "Corujas"],
  "Caninos": ["Lobos", "Cães", "Raposas", "Chacais"],
};

function escapeHtml(value: unknown): string {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character] as string);
}
function numberText(value: number | null | undefined, suffix = ""): string {
  return value === null || value === undefined || !Number.isFinite(value) ? "—" : `${Number.isInteger(value) ? value : value.toFixed(1)}${suffix}`;
}
function isCharacterToken(item: any): boolean {
  return item?.type === "IMAGE" && (item.layer === "CHARACTER" || item.layer === "MOUNT");
}
function tokenLabel(item: any): string {
  return String(item?.text?.plainText || item?.name || "Token sem nome");
}
function notify(message: string, type: "INFO" | "SUCCESS" | "WARNING" | "ERROR" = "INFO") {
  const node = document.createElement("div");
  node.className = `toast toast-${type.toLowerCase()}`;
  node.textContent = message;
  document.body.append(node);
  window.setTimeout(() => node.remove(), 3600);
  if (ready && obr.notification?.show) void obr.notification.show(message, type).catch(() => undefined);
}
function getSheet(item: any): CharacterSheet {
  const value = item?.metadata?.[SHEET_METADATA_KEY];
  return normalizeSheet(value, tokenLabel(item));
}

async function updateTokenSheet(id: string, sheet: CharacterSheet): Promise<void> {
  sheet.ownerTokenId = id;
  await obr.scene.items.updateItems((item: any) => item.id === id, (items: any[]) => {
    for (const item of items) {
      item.metadata = item.metadata ?? {};
      item.metadata[SHEET_METADATA_KEY] = JSON.parse(JSON.stringify(sheet));
    }
  });
}

function openTokenSheet(id: string): void {
  const url = new URL("./index.html", window.location.href);
  url.searchParams.set("view", "sheet");
  url.searchParams.set("tokenId", id);
  void obr.popover.open({ id: `${EXTENSION_ID}/sheet/${id}`, url: url.toString(), width: 1240, height: 900 });
}

async function registerOwlbear(): Promise<void> {
  if (!obr.isAvailable) {
    renderOffline();
    return;
  }
  obr.onReady(async () => {
    ready = true;
    isGM = await obr.player.getRole() === "GM";
    playerName = await obr.player.getName();
    obr.scene.items.onChange((items: any[]) => {
      currentTokens = items.filter(isCharacterToken).map((item) => ({ id: item.id, name: tokenLabel(item), layer: item.layer, metadata: item.metadata ?? {}, sheet: item.metadata?.[SHEET_METADATA_KEY] ? normalizeSheet(item.metadata[SHEET_METADATA_KEY], tokenLabel(item)) : undefined }));
      if (view === "master") renderMaster();
      if (view === "sheet" && currentTokenId) {
        const changed = items.find((item) => item.id === currentTokenId);
        if (changed?.metadata?.[SHEET_METADATA_KEY]) {
          const remote = normalizeSheet(changed.metadata[SHEET_METADATA_KEY], tokenLabel(changed));
          if (currentSheet && remote.sheetId === currentSheet.sheetId && JSON.stringify(remote) !== JSON.stringify(currentSheet)) {
            currentSheet = remote;
            renderSheet();
          }
        }
      }
    });
    obr.room.onMetadataChange((metadata: Record<string, unknown>) => {
      const incoming = metadata[ROOM_ROLLS_KEY];
      if (Array.isArray(incoming)) {
        currentRolls = incoming as RollEntry[];
        if (view === "master") renderRollHistory();
      }
      const sharedBackendUrl = metadata[DISCORD_BACKEND_KEY];
      const sharedLibrary = metadata[ROOM_MEDIA_LIBRARY_KEY];
      if (Array.isArray(sharedLibrary)) { mediaLibrary = sharedLibrary as MediaFile[]; renderMediaLibrary(); }
      const sharedMedia = metadata[ROOM_MEDIA_STATE_KEY];
      if (sharedMedia && typeof sharedMedia === "object") {
        const next = sharedMedia as MediaState;
        if (!currentMedia || next.updatedAt > currentMedia.updatedAt) applyIncomingMediaState(next);
      }
      if (typeof sharedBackendUrl === "string") backendUrl = sharedBackendUrl;
      if (view === "master" && isGM) {
        const input = document.querySelector<HTMLInputElement>("#discord-backend-url");
        if (input && document.activeElement !== input) input.value = backendUrl;
      }
    });
    obr.broadcast.onMessage(MEDIA_CHANNEL, (event: any) => {
      const next = event?.data as MediaState;
      if (!next?.id || typeof next.updatedAt !== "number") return;
      if (currentMedia && next.updatedAt <= currentMedia.updatedAt) return;
      applyIncomingMediaState(next);
    });
    obr.broadcast.onMessage(ROLL_CHANNEL, (event: any) => {
      const entry = event?.data as RollEntry;
      if (!entry?.id) return;
      if (!currentRolls.some((roll) => roll.id === entry.id)) currentRolls = [entry, ...currentRolls].slice(0, 20);
      if (view === "master") renderRollHistory();
    });
    await loadRollHistory();
    try {
      const metadata = await obr.room.getMetadata();
      const savedLibrary = metadata[ROOM_MEDIA_LIBRARY_KEY];
      mediaLibrary = Array.isArray(savedLibrary) ? savedLibrary as MediaFile[] : [];
      const savedMedia = metadata[ROOM_MEDIA_STATE_KEY];
      if (savedMedia && typeof savedMedia === "object" && (savedMedia as MediaState).action !== "close") currentMedia = savedMedia as MediaState;
    } catch { /* metadados de mídia indisponíveis */ }
    if (view === "sheet") await initializeSheetView();
    else await initializeMasterView();
  });
}

async function loadSceneTokens(): Promise<void> {
  const items = await obr.scene.items.getItems();
  currentTokens = items.filter(isCharacterToken).map((item: any) => ({ id: item.id, name: tokenLabel(item), layer: item.layer, metadata: item.metadata ?? {}, sheet: item.metadata?.[SHEET_METADATA_KEY] ? normalizeSheet(item.metadata[SHEET_METADATA_KEY], tokenLabel(item)) : undefined }));
}

async function loadRollHistory(): Promise<void> {
  try {
    const metadata = await obr.room.getMetadata();
    const saved = metadata[ROOM_ROLLS_KEY];
    currentRolls = Array.isArray(saved) ? saved as RollEntry[] : [];
    const sharedBackendUrl = metadata[DISCORD_BACKEND_KEY];
    backendUrl = typeof sharedBackendUrl === "string" ? sharedBackendUrl : "";
  } catch (error) { console.warn("Histórico da sala indisponível", error); currentRolls = []; }
}

async function initializeMasterView(): Promise<void> {
  await loadSceneTokens();
  renderMaster();
}

async function initializeSheetView(): Promise<void> {
  if (!tokenId) { renderError("Token não informado. Abra a ficha pelo menu de contexto do próprio token."); return; }
  currentTokenId = tokenId;
  const items = await obr.scene.items.getItems([tokenId]);
  const item = items.find(isCharacterToken);
  if (!item) { renderError("O token selecionado não existe nesta cena ou não é um token de personagem."); return; }
  if (!item.metadata?.[SHEET_METADATA_KEY]) {
    currentSheet = createDefaultSheet(tokenLabel(item), item.id);
    await updateTokenSheet(item.id, currentSheet);
  } else currentSheet = getSheet(item);
  renderSheet();
}

function renderOffline(): void {
  app.innerHTML = `<main class="offline"><div class="brand-mark">C</div><p class="eyebrow">CICATRIZES RPG</p><h1>Extensão pronta para o Owlbear</h1><p>Esta interface foi aberta fora do Owlbear Rodeo. Entre em uma sala com a extensão habilitada para acessar fichas vinculadas aos tokens.</p></main>`;
}
function renderError(message: string): void {
  app.innerHTML = `<main class="offline"><div class="brand-mark">!</div><h1>Não foi possível abrir</h1><p>${escapeHtml(message)}</p></main>`;
}

function renderMaster(): void {
  const roster = currentTokens.map((token) => {
    const sheet = token.sheet;
    const derived = sheet ? derivedValues(sheet) : null;
    return `<article class="token-row">
      <div class="token-avatar">${escapeHtml(token.name.slice(0, 1).toUpperCase())}</div>
      <div class="token-info"><strong>${escapeHtml(token.name)}</strong><small>${escapeHtml(token.layer)} · ${sheet ? escapeHtml(sheet.race || "Raça não definida") : "Ficha pendente"}</small></div>
      <div class="token-stat"><small>PV</small><b>${sheet ? `${sheet.currentHP}/${numberText(derived?.hpMax)}` : "—"}</b></div>
      <div class="token-stat"><small>INI</small><b>${numberText(derived?.initiative)}</b></div>
      <button class="btn btn-soft" data-action="open-token" data-token="${escapeHtml(token.id)}">Abrir ficha</button>
    </article>`;
  }).join("");
  const initiative = currentTokens.filter((token) => token.sheet).map((token) => ({ token, value: derivedValues(token.sheet!).initiative })).sort((a, b) => (b.value ?? -1) - (a.value ?? -1));
  app.innerHTML = `<div class="app-shell master-shell">
    ${headerMarkup("PAINEL DA MESA", "Gerenciamento da expedição", "Painel do Mestre")}
    <section class="summary-grid">
      <div class="summary-card accent-cyan"><span>TOKENS NA CENA</span><strong>${currentTokens.length}</strong><small>Personagens e montarias</small></div>
      <div class="summary-card accent-violet"><span>FICHAS VINCULADAS</span><strong>${currentTokens.filter((token) => token.sheet).length}</strong><small>Dados salvos nos metadados</small></div>
      <div class="summary-card accent-amber"><span>ROLAGENS</span><strong>${currentRolls.length}</strong><small>Histórico compartilhado</small></div>
      <div class="summary-card accent-rose"><span>PERFIL</span><strong>${isGM ? "MESTRE" : "JOGADOR"}</strong><small>${isGM ? "Ferramentas de mestre liberadas" : "Acesso de jogador"}</small></div>
    </section>
    <nav class="master-tabs"><button class="master-tab active" data-master-tab="overview">Visão geral</button><button class="master-tab" data-master-tab="initiative">Iniciativa</button><button class="master-tab" data-master-tab="rolls">Rolagens</button><button class="master-tab" data-master-tab="tools">Ferramentas do Mestre</button>${isGM ? '<button class="master-tab" data-master-tab="media">MÍDIA</button>' : ""}<button class="master-tab" data-master-tab="settings">Integrações</button></nav>
    <section class="master-page active" id="master-overview">
      <div class="section-heading"><div><span class="eyebrow">ESTADO DA EXPEDIÇÃO</span><h2>Tokens e personagens</h2></div><button class="btn btn-outline" data-action="refresh">Atualizar cena</button></div>
      <div class="token-list">${roster || `<div class="empty-state">Nenhum token de personagem encontrado na cena.</div>`}</div>
      <div class="panel-grid"><section class="panel-card"><div class="section-heading compact"><h3>Ordem de iniciativa</h3><button class="text-button" data-master-tab="initiative">Ver completa →</button></div>${initiative.slice(0, 5).map((entry, index) => `<div class="initiative-mini"><span class="rank">${index + 1}</span><span>${escapeHtml(entry.token.name)}</span><b>${numberText(entry.value)}</b></div>`).join("") || `<p class="muted">As iniciativas aparecem quando os atributos forem preenchidos.</p>`}</section>
      <section class="panel-card"><div class="section-heading compact"><h3>Rolagem rápida</h3></div><div class="quick-roll-grid"><label class="field field-cyan">Fórmula<input id="quick-formula" value="1d20" /></label><label class="field field-violet">Identificação<input id="quick-label" value="Rolagem livre" /></label><button class="btn btn-primary" data-action="quick-roll">🎲 Rolar dados</button></div></section></div>
    </section>
    <section class="master-page" id="master-initiative"><div class="section-heading"><div><span class="eyebrow">COMBATE</span><h2>Ordem de iniciativa</h2></div><button class="btn btn-outline" data-action="refresh">Atualizar</button></div><div class="initiative-list">${initiative.map((entry, index) => `<div class="initiative-row"><span class="rank">${index + 1}</span><strong>${escapeHtml(entry.token.name)}</strong><span class="muted">${escapeHtml(entry.token.sheet?.race || "")}</span><b>${numberText(entry.value)}</b></div>`).join("") || `<div class="empty-state">Sem iniciativas calculáveis. Preencha DES e INT nas fichas.</div>`}</div></section>
    <section class="master-page" id="master-rolls"><div class="section-heading"><div><span class="eyebrow">REGISTRO DA SALA</span><h2>Rolagens compartilhadas</h2></div><button class="btn btn-outline" data-action="export-rolls">Exportar histórico</button></div><div id="roll-history">${rollHistoryMarkup()}</div></section>
    <section class="master-page" id="master-tools">${isGM ? masterToolsMarkup() : `<div class="restricted"><span class="lock">🔒</span><h2>Área exclusiva do Mestre</h2><p>As ferramentas de dano, cura e controle da mesa ficam disponíveis apenas para o papel GM reconhecido pelo Owlbear Rodeo.</p></div>`}</section>
    <section class="master-page" id="master-media">${isGM ? renderMediaPage() : '<div class="restricted"><span class="lock">🔒</span><h2>Área exclusiva do Mestre</h2><p>A biblioteca e os controles de apresentação pertencem ao Mestre.</p></div>'}</section>
    <section class="master-page" id="master-settings">${isGM ? `<div class="section-heading"><div><span class="eyebrow">SERVIÇOS EXTERNOS</span><h2>Integrações</h2></div></div><section class="panel-card settings-card"><h3>Discord — backend</h3><p class="muted">Informe a URL do backend que publica as rolagens. O endereço será compartilhado pela sala; o token do bot nunca deve ser colocado aqui nem no código da extensão.</p><label class="field field-violet">URL base do backend<input id="discord-backend-url" type="url" placeholder="https://seu-backend.exemplo.com" value="${escapeHtml(backendUrl)}" /></label><div class="button-row"><button class="btn btn-primary" data-action="save-backend">Salvar endereço</button><button class="btn btn-outline" data-action="test-backend">Testar conexão</button></div><p id="backend-status" class="muted">${backendUrl ? "Endereço compartilhado com a sala." : "Backend ainda não configurado."}</p></section>` : `<div class="restricted"><span class="lock">🔒</span><h2>Configurações exclusivas do Mestre</h2><p>A integração com serviços externos é configurada pelo Mestre da sala.</p></div>`}</section>
    <footer class="app-footer">CICATRIZES · EXTENSÃO OWLBEAR · BUILD 0.1.0 · MANUAL 0.9</footer>
  </div>`;
  bindMasterEvents();
  renderMediaLibrary();
  renderMediaOverlay();
}

function headerMarkup(eyebrow: string, title: string, subtitle: string): string {
  return `<header class="topbar"><div class="brand-mark">C</div><div class="brand-copy"><span class="eyebrow">${escapeHtml(eyebrow)}</span><h1>${escapeHtml(title)}</h1><small>${escapeHtml(subtitle)}</small></div><div class="topbar-right"><span class="connection-pill ${ready ? "online" : "offline"}">${ready ? "● CONECTADO AO OBR" : "○ OFFLINE"}</span><span class="muted">${escapeHtml(playerName)} · ${isGM ? "Mestre" : "Jogador"}</span></div></header>`;
}
function masterToolsMarkup(): string {
  const options = currentTokens.map((token) => `<option value="${escapeHtml(token.id)}">${escapeHtml(token.name)}</option>`).join("");
  return `<div class="section-heading"><div><span class="eyebrow">CONTROLE DE MESA</span><h2>Ferramentas exclusivas do Mestre</h2></div></div><section class="panel-card"><h3>Aplicar dano ou cura</h3><div class="tool-grid"><label class="field field-rose">Alvo<select id="damage-target">${options || `<option value="">Nenhum token</option>`}</select></label><label class="field field-amber">Dano após RD / cura<input id="damage-amount" type="number" min="0" value="1" /></label><label class="field field-cyan">Operação<select id="damage-mode"><option value="damage">Aplicar dano</option><option value="heal">Aplicar cura</option><option value="set">Definir PV atual</option></select></label><button class="btn btn-danger" data-action="apply-hp" ${currentTokens.length ? "" : "disabled"}>Aplicar alteração</button></div><p class="muted">A alteração é gravada nos metadados do token e sincronizada pela sala.</p></section><section class="panel-card"><h3>Histórico compartilhado</h3><div class="button-row"><button class="btn btn-outline" data-action="export-rolls">Exportar JSON</button><button class="btn btn-danger" data-action="clear-rolls">Limpar histórico</button></div></section>`;
}
function rollHistoryMarkup(): string {
  const rows = currentRolls.filter((entry) => !rollFilter || `${entry.player} ${entry.character} ${entry.kind} ${entry.detail}`.toLowerCase().includes(rollFilter.toLowerCase()));
  return `<label class="field field-cyan roll-search">Filtrar histórico<input id="roll-search" value="${escapeHtml(rollFilter)}" placeholder="Jogador, personagem, teste..." /></label><div class="roll-list">${rows.map((entry) => `<article class="roll-entry"><div class="roll-value">${String(entry.total).padStart(2, "0")}</div><div class="roll-copy"><strong>${escapeHtml(entry.character)} · ${escapeHtml(entry.kind)}</strong><small>${escapeHtml(entry.player)} · ${new Date(entry.createdAt).toLocaleString("pt-BR")}</small><p>${escapeHtml(entry.detail)}</p></div><span class="outcome outcome-${entry.outcome.toLowerCase().replace(/\s+/g, "-")}">${escapeHtml(entry.outcome)}</span></article>`).join("") || `<div class="empty-state">Nenhuma rolagem registrada.</div>`}</div>`;
}
function renderRollHistory(): void {
  const target = document.querySelector<HTMLElement>("#roll-history");
  if (target) target.innerHTML = rollHistoryMarkup();
}

function bindMasterEvents(): void {
  app.querySelectorAll<HTMLElement>("[data-master-tab]").forEach((button) => button.addEventListener("click", () => switchMasterTab(button.dataset.masterTab ?? "overview")));
  app.querySelectorAll<HTMLElement>("[data-action]").forEach((button) => button.addEventListener("click", () => void handleMasterAction(button.dataset.action ?? "", button)));
  app.oninput = (event: Event) => {
    const target = event.target as HTMLInputElement;
    if (target.id === "roll-search") {
      rollFilter = target.value;
      const caret = target.selectionStart;
      renderRollHistory();
      const next = document.querySelector<HTMLInputElement>("#roll-search");
      next?.focus(); next?.setSelectionRange(caret, caret);
    }
  };
}
function switchMasterTab(tab: string): void {
  app.querySelectorAll(".master-tab").forEach((node) => node.classList.toggle("active", (node as HTMLElement).dataset.masterTab === tab));
  app.querySelectorAll(".master-page").forEach((node) => node.classList.toggle("active", node.id === `master-${tab}`));
}

async function handleMasterAction(action: string, button: HTMLElement): Promise<void> {
  if (action === "refresh") { await loadSceneTokens(); renderMaster(); return; }
  if (action === "add-media") { await addMedia(); return; }
  if (action === "remove-media") { const id = button.dataset.mediaId; if (id) await removeMedia(id); return; }
  if (action === "present-media") { const file = mediaLibrary.find((item) => item.id === button.dataset.mediaId); if (file) await presentMedia(file); return; }
  if (action === "close-media") { await publishMediaState({ id: currentMedia?.id ?? "closed", name: currentMedia?.name ?? "", url: currentMedia?.url ?? "", mimeType: currentMedia?.mimeType ?? "image", action: "close", currentTime: 0, updatedAt: Date.now() }); return; }
  if (action === "open-token") { const id = button.dataset.token; if (id) openTokenSheet(id); return; }
  if (action === "quick-roll") {
    const formula = document.querySelector<HTMLInputElement>("#quick-formula")?.value ?? "1d20";
    const label = document.querySelector<HTMLInputElement>("#quick-label")?.value ?? "Rolagem livre";
    await performRoll("Dados", formula, undefined, label); return;
  }
  if (action === "apply-hp") { await applyHitPointChange(); return; }
  if (action === "export-rolls") { downloadJson("cicatrizes-historico.json", currentRolls); return; }
  if (action === "clear-rolls") {
    if (!isGM) { notify("Somente o Mestre pode limpar o histórico.", "ERROR"); return; }
    if (!window.confirm("Deseja limpar o histórico compartilhado da sala?")) return;
    await writeRollHistory([]); currentRolls = []; renderMaster(); notify("Histórico limpo.", "SUCCESS"); return;
  }
  if (action === "save-backend") {
    if (!isGM) { notify("Somente o Mestre pode configurar a integração.", "ERROR"); return; }
    backendUrl = document.querySelector<HTMLInputElement>("#discord-backend-url")?.value.trim().replace(/\/$/, "") ?? "";
    try {
      await obr.room.setMetadata({ [DISCORD_BACKEND_KEY]: backendUrl });
      const status = document.querySelector<HTMLElement>("#backend-status"); if (status) status.textContent = backendUrl ? "Endereço compartilhado com todos na sala." : "Backend desativado.";
      notify("Configuração do backend salva na sala.", "SUCCESS");
    } catch { notify("Não foi possível salvar a configuração na sala.", "ERROR"); }
    return;
  }
  if (action === "test-backend") { if (!isGM) { notify("Somente o Mestre pode testar a integração.", "ERROR"); return; } await testBackend(); return; }
}

function normalizeMediaUrl(value: string): string {
  let parsed: URL; try { parsed = new URL(value.trim()); } catch { return ""; }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
  if (parsed.hostname === "drive.google.com" || parsed.hostname === "docs.google.com") {
    const match = parsed.pathname.match(new RegExp("/file/d/([a-zA-Z0-9_-]+)")) || parsed.pathname.match(new RegExp("/(?:document|presentation|spreadsheets)/d/([a-zA-Z0-9_-]+)"));
    const id = match?.[1] || parsed.searchParams.get("id") || "";
    if (id) return "https://drive.google.com/uc?export=download&id=" + encodeURIComponent(id);
  }
  return parsed.toString();
}
function renderMediaPage(): string {
  return `<div class="section-heading"><div><span class="eyebrow">PROJEÇÃO DA MESA</span><h2>Biblioteca de mídia</h2></div></div><section class="panel-card media-intro"><div class="media-emblem">▶</div><div><h3>Apresentações cinematográficas</h3><p class="muted">Cadastre links públicos individuais de imagens e vídeos. Não é necessário conectar o Drive nem configurar uma API. Os links ficam compartilhados com a sala.</p></div></section><section class="panel-card media-add-card"><h3>Adicionar mídia</h3><div class="media-add-grid"><label class="field field-amber">Nome para exibição<input id="media-name" type="text" maxlength="120" placeholder="Ex.: A chegada à Fortaleza" /></label><label class="field field-cyan">Tipo<select id="media-type"><option value="image">Imagem</option><option value="video">Vídeo</option></select></label><label class="field field-violet media-url-field">Link público do arquivo<input id="media-url" type="url" placeholder="https://drive.google.com/file/d/..." /></label></div><p class="muted media-help">No Google Drive: Compartilhar → Acesso geral → Qualquer pessoa com o link (Leitor). Cole o link do arquivo, não o da pasta.</p><button class="btn btn-primary" data-action="add-media">＋ Adicionar à biblioteca</button></section><div class="section-heading"><div><span class="eyebrow">ARQUIVOS CADASTRADOS</span><h2>Mídias da sala</h2></div><span class="muted">${mediaLibrary.length} item(ns)</span></div><div id="media-library" class="media-library"></div>`;
}
async function saveMediaLibrary(): Promise<void> { await obr.room.setMetadata({ [ROOM_MEDIA_LIBRARY_KEY]: mediaLibrary }); }
async function addMedia(): Promise<void> {
  if (!isGM) { notify("Somente o Mestre pode cadastrar mídias.", "ERROR"); return; }
  const name = document.querySelector<HTMLInputElement>("#media-name")?.value.trim() ?? "";
  const raw = document.querySelector<HTMLInputElement>("#media-url")?.value.trim() ?? "";
  const mimeType = document.querySelector<HTMLSelectElement>("#media-type")?.value === "video" ? "video" : "image";
  const url = normalizeMediaUrl(raw);
  if (!name) { notify("Informe um nome para a mídia.", "WARNING"); return; }
  if (!url) { notify("Informe um link HTTP ou HTTPS válido.", "WARNING"); return; }
  if (mediaLibrary.some((item) => item.url === url)) { notify("Este link já está cadastrado.", "WARNING"); return; }
  const previous = mediaLibrary; mediaLibrary = [...mediaLibrary, { id: crypto.randomUUID(), name, url, mimeType, createdAt: Date.now() }];
  try { await saveMediaLibrary(); } catch { mediaLibrary = previous; notify("Não foi possível salvar a biblioteca compartilhada.", "ERROR"); return; }
  const n = document.querySelector<HTMLInputElement>("#media-name"); const u = document.querySelector<HTMLInputElement>("#media-url"); if (n) n.value = ""; if (u) u.value = "";
  renderMediaLibrary(); notify("Mídia adicionada e compartilhada com a sala.", "SUCCESS");
}
async function removeMedia(id: string): Promise<void> {
  if (!isGM) return; const previous = mediaLibrary; mediaLibrary = mediaLibrary.filter((item) => item.id !== id);
  try { await saveMediaLibrary(); renderMediaLibrary(); notify("Mídia removida da biblioteca.", "SUCCESS"); } catch { mediaLibrary = previous; renderMediaLibrary(); notify("Falha ao remover mídia.", "ERROR"); }
}
function renderMediaLibrary(): void {
  const target = document.querySelector<HTMLElement>("#media-library"); if (!target) return;
  target.innerHTML = mediaLibrary.length ? mediaLibrary.map((file) => '<article class="media-file"><div class="media-thumb"><span>' + (file.mimeType === "video" ? "▶" : "▧") + '</span></div><div class="media-file-info"><strong>' + escapeHtml(file.name) + '</strong><small>' + (file.mimeType === "video" ? "VÍDEO" : "IMAGEM") + '</small><a href="' + escapeHtml(file.url) + '" target="_blank" rel="noopener noreferrer">Abrir origem ↗</a></div><div class="media-file-actions"><button class="btn btn-primary btn-small" data-action="present-media" data-media-id="' + escapeHtml(file.id) + '">Apresentar</button>' + (isGM ? '<button class="btn btn-danger btn-small" data-action="remove-media" data-media-id="' + escapeHtml(file.id) + '">Remover</button>' : '') + '</div></article>').join("") : '<div class="empty-state">Nenhuma mídia cadastrada. Adicione um link público acima.</div>';
  target.querySelectorAll<HTMLButtonElement>("[data-action=present-media]").forEach((button) => button.addEventListener("click", () => { const file = mediaLibrary.find((item) => item.id === button.dataset.mediaId); if (file) void presentMedia(file); }));
  target.querySelectorAll<HTMLButtonElement>("[data-action=remove-media]").forEach((button) => button.addEventListener("click", () => { const id = button.dataset.mediaId; if (id && window.confirm("Remover esta mídia da biblioteca?")) void removeMedia(id); }));
}
async function publishMediaState(state: MediaState): Promise<void> {
  if (!isGM) { notify("Somente o Mestre controla a apresentação.", "ERROR"); return; }
  currentMedia = state.action === "close" ? null : state;
  try { await obr.room.setMetadata({ [ROOM_MEDIA_STATE_KEY]: state }); await obr.broadcast.sendMessage(MEDIA_CHANNEL, state, { destination: "ALL" }); if (state.action === "close") renderMediaOverlay(); }
  catch { notify("Não foi possível sincronizar a apresentação.", "ERROR"); }
}
async function presentMedia(file: MediaFile): Promise<void> {
  await publishMediaState({ id: file.id, name: file.name, url: file.url, mimeType: file.mimeType, action: file.mimeType === "video" ? "play" : "show", currentTime: 0, updatedAt: Date.now() });
  renderMediaOverlay();
}
function applyIncomingMediaState(next: MediaState): void {
  if (next.action === "close") { currentMedia = null; renderMediaOverlay(); return; }
  const sameMedia = currentMedia?.id === next.id;
  currentMedia = next;
  const player = document.querySelector<HTMLVideoElement>("#cicatrizes-media-video");
  if (sameMedia && player) {
    if (Math.abs(player.currentTime - next.currentTime) > 1.5) { mediaSyncApplying = true; player.currentTime = Math.max(0, next.currentTime); window.setTimeout(() => { mediaSyncApplying = false; }, 250); }
    if (next.action === "play" && player.paused) void player.play().catch(() => undefined);
    if (next.action === "pause" && !player.paused) player.pause();
    return;
  }
  renderMediaOverlay();
}
function renderMediaOverlay(): void {
  document.querySelector("#cicatrizes-media-overlay")?.remove(); if (!currentMedia || currentMedia.action === "close") return;
  const state = currentMedia; const video = state.mimeType === "video";
  const source = state.url;
  const overlay = document.createElement("div"); overlay.id = "cicatrizes-media-overlay"; overlay.className = "media-overlay";
  overlay.innerHTML = `<div class="media-stage"><header class="media-stage-header"><div><span class="eyebrow">CICATRIZES · APRESENTAÇÃO DA MESA</span><h2>${escapeHtml(state.name)}</h2></div>${isGM ? '<button class="btn btn-danger btn-small" data-media-close>Encerrar apresentação</button>' : video ? '<button class="btn btn-primary btn-small" data-media-enable>Ativar áudio / reprodução</button>' : '<span class="media-live">● APRESENTAÇÃO</span>'}</header><div class="media-stage-content">${video ? `<video id="cicatrizes-media-video" src="${escapeHtml(source)}" ${isGM ? "controls" : ""} playsinline preload="auto"></video>` : `<img src="${escapeHtml(source)}" alt="${escapeHtml(state.name)}">`}</div><footer class="media-stage-footer"><span>${video ? "VÍDEO" : "IMAGEM"} · ${isGM ? "Controles do Mestre" : "Exibição sincronizada"}</span><span>${isGM ? "ESC para fechar · controles sincronizados" : "Aguarde a narração do Mestre"}</span></footer></div>`;
  document.body.append(overlay);
  overlay.querySelector("[data-media-close]")?.addEventListener("click", () => void publishMediaState({ ...state, action: "close", updatedAt: Date.now() }));
  overlay.querySelector("[data-media-enable]")?.addEventListener("click", () => { const videoElement = overlay.querySelector<HTMLVideoElement>("video"); if (videoElement) { videoElement.muted = false; void videoElement.play().catch(() => notify("O navegador bloqueou a reprodução. Tente novamente no próprio vídeo.", "WARNING")); } });
  const player = overlay.querySelector<HTMLVideoElement>("video");
  if (player) {
    mediaSyncApplying = true;
    player.addEventListener("loadedmetadata", () => { player.currentTime = Math.max(0, state.currentTime || 0); if (state.action === "play") void player.play().catch(() => undefined); mediaSyncApplying = false; }, { once: true });
    if (isGM) {
      player.addEventListener("play", () => { if (!mediaSyncApplying) void publishMediaState({ ...state, action: "play", currentTime: player.currentTime, updatedAt: Date.now() }); });
      player.addEventListener("pause", () => { if (!mediaSyncApplying && !player.ended) void publishMediaState({ ...state, action: "pause", currentTime: player.currentTime, updatedAt: Date.now() }); });
      player.addEventListener("seeked", () => { if (!mediaSyncApplying) void publishMediaState({ ...state, action: player.paused ? "pause" : "play", currentTime: player.currentTime, updatedAt: Date.now() }); });
      player.addEventListener("timeupdate", () => { if (!player.paused && Date.now() - lastMediaHeartbeat > 5000) { lastMediaHeartbeat = Date.now(); void publishMediaState({ ...state, action: "play", currentTime: player.currentTime, updatedAt: Date.now() }); } });
    }
  }
}
async function applyHitPointChange(): Promise<void> {
  if (!isGM) { notify("Ação exclusiva do Mestre.", "ERROR"); return; }
  const id = document.querySelector<HTMLSelectElement>("#damage-target")?.value ?? "";
  const amount = Math.max(0, Number(document.querySelector<HTMLInputElement>("#damage-amount")?.value ?? 0));
  const mode = document.querySelector<HTMLSelectElement>("#damage-mode")?.value ?? "damage";
  const token = currentTokens.find((entry) => entry.id === id);
  if (!token?.sheet) { notify("Selecione um token com ficha.", "WARNING"); return; }
  const sheet = normalizeSheet(token.sheet, token.name);
  const derived = derivedValues(sheet);
  if (mode !== "set" && derived.hpMax === null) { notify("Preencha CON e TAM antes de aplicar dano ou cura.", "WARNING"); return; }
  const maximum = derived.hpMax ?? sheet.currentHP;
  const hasRemendedBody = sheet.feats.some((feat) => feat.toLowerCase().includes("corpo remendado"));
  if (mode === "damage") sheet.currentHP = Math.max(hasRemendedBody ? 0 : -Math.max(1, Math.ceil(maximum / 3)), sheet.currentHP - amount);
  if (mode === "heal") sheet.currentHP = Math.min(maximum, sheet.currentHP + amount);
  if (mode === "set") sheet.currentHP = amount;
  try {
    await updateTokenSheet(id, sheet); await loadSceneTokens(); renderMaster();
    const scarThreshold = Math.ceil(maximum * 2 / 3);
    if (mode === "damage" && amount >= scarThreshold) notify(`Atenção: ${amount} de dano alcança o gatilho de Cicatriz (limiar ${scarThreshold}). O Mestre deve conferir se já houve gatilho nesta cena.`, "WARNING");
    notify(`PV de ${token.name} atualizado para ${sheet.currentHP}.`, "SUCCESS");
  }
  catch { notify("Falha ao alterar PV. Verifique a permissão de edição do token.", "ERROR"); }
}

async function testBackend(): Promise<void> {
  const status = document.querySelector<HTMLElement>("#backend-status");
  if (!backendUrl) { if (status) status.textContent = "Salve primeiro a URL do backend."; return; }
  if (status) status.textContent = "Testando...";
  try {
    const response = await fetch(`${backendUrl}/health`, { method: "GET" });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json() as { status?: string; discordConfigured?: boolean };
    if (status) status.textContent = data.discordConfigured ? "Backend ativo e bot do Discord configurado." : "Backend ativo, mas o bot do Discord ainda não foi configurado.";
  } catch (error) { if (status) status.textContent = `Falha na conexão: ${error instanceof Error ? error.message : "erro"}`; }
}

function renderSheet(): void {
  if (!currentSheet) return;
  const sheet = currentSheet;
  const derived = derivedValues(sheet);
  app.innerHTML = `<div class="app-shell sheet-shell">
    ${headerMarkup("FICHA DO MERCENÁRIO", sheet.name || "Novo Mercenário", `Token vinculado · ${currentTokenId.slice(0, 8)}`)}
    <div class="sheet-topline"><div><span class="eyebrow">REGISTRO DE SOBREVIVENTE</span><h2>${escapeHtml(sheet.name || "Sem nome")}</h2><small>${escapeHtml(sheet.race || "Raça não definida")} · ${escapeHtml(sheet.archetype || "Arquétipo não definido")}</small></div><div class="sheet-actions"><button class="btn btn-outline" data-action="export-sheet">Exportar JSON</button><label class="btn btn-outline import-label">Importar JSON<input id="import-sheet" type="file" accept="application/json" hidden /></label><button class="btn btn-primary" data-action="sheet-roll">🎲 Teste d100</button></div></div>
    <section class="vitals-grid">
      ${vitalCard("PV ATUAL", `<input data-path="currentHP" type="number" value="${sheet.currentHP}" />`, "rose")}
      ${vitalCard("PV MÁXIMO", numberText(derived.hpMax), "rose")}
      ${vitalCard("DEFESA BASE", numberText(derived.defenseBase), "cyan")}
      ${vitalCard("INICIATIVA", numberText(derived.initiative), "amber")}
      ${vitalCard("MOVIMENTO", numberText(derived.movement, " m"), "emerald")}
      ${vitalCard("BÔNUS DE DANO", derived.damageBonus ?? "—", "orange")}
    </section>
    <nav class="sheet-tabs">${[["base","1 · Base & Perícias"],["combat","2 · Combate & Cicatrizes"],["feats","3 · Feitos & Marcos"],["powers","4 · Magia, Fé & Pactos"],["gear","5 · Itens & Montaria"],["origin","6 · Origem & Notas"]].map(([id,label]) => `<button class="sheet-tab ${activeTab === id ? "active" : ""}" data-sheet-tab="${id}">${label}</button>`).join("")}</nav>
    <main class="sheet-content">${sheetTabMarkup(activeTab, sheet, derived)}</main>
    <footer class="sheet-footer"><span id="save-status">Ficha vinculada ao token · salvamento automático</span><span>Manual dos Mercenários · v0.9</span></footer>
  </div>`;
  bindSheetEvents();
}
function vitalCard(label: string, value: string, color: string): string { return `<div class="vital-card vital-${color}"><span>${label}</span><strong>${value}</strong></div>`; }
function field(label: string, path: string, value: unknown, color = "amber", type = "text", placeholder = ""): string {
  return `<label class="field field-${color}">${label}<input data-path="${path}" type="${type}" value="${escapeHtml(value ?? "")}" placeholder="${escapeHtml(placeholder)}" ${type === "number" ? "step=any" : ""} /></label>`;
}
function selectField(label: string, path: string, value: string, options: string[], color = "amber", placeholder = "Não definido"): string {
  const disabled = options.length === 0 ? "disabled" : "";
  return `<label class="field field-${color}">${label}<select data-path="${path}" ${disabled}><option value="" ${value ? "" : "selected"}>${escapeHtml(placeholder)}</option>${options.map((option) => `<option value="${escapeHtml(option)}" ${value === option ? "selected" : ""}>${escapeHtml(option)}</option>`).join("")}</select></label>`;
}
function textArea(label: string, path: string, value: unknown, color = "amber", rows = 3): string {
  return `<label class="field field-${color}">${label}<textarea data-path="${path}" rows="${rows}">${escapeHtml(value ?? "")}</textarea></label>`;
}
function sheetTabMarkup(tab: string, sheet: CharacterSheet, derived: ReturnType<typeof derivedValues>): string {
  if (tab === "base") {
    const attrCards = ATTRIBUTE_KEYS.map((key) => `<label class="attribute-card attr-${key === "FOR" || key === "CON" ? "rose" : key === "DES" || key === "TAM" ? "cyan" : key === "FÉ" ? "violet" : key === "EDU" ? "emerald" : "amber"}"><span>${key}</span><input data-attribute="${key}" type="number" min="1" max="100" value="${sheet.attributes[key] ?? ""}" placeholder="—" /><small>Bônus ${sheet.attributes[key] === null ? "—" : attributeBonusText(sheet.attributes[key])}</small></label>`).join("");
    const groups = [...new Set(sheet.skills.filter((skill) => skill.kind === "fixed").map((skill) => skill.group))];
    return `<section class="sheet-grid two-col"><article class="panel-card accent-card amber-card"><div class="section-heading"><h3>Identidade do sobrevivente</h3><span>01 · REGISTRO</span></div><div class="form-grid">${field("Nome", "name", sheet.name, "amber", "text", "Nome do personagem")}${field("Jogador", "player", sheet.player, "cyan")}${selectField("Raça", "race", sheet.race, OFFICIAL_RACES, "violet", "Selecione a raça")}${selectField("Sub-raça", "subrace", sheet.subrace, OFFICIAL_SUBRACES[sheet.race] ?? [], "violet", "Não se aplica / não definida")}${selectField("Arquétipo", "archetype", sheet.archetype, OFFICIAL_ARCHETYPES, "rose", "Selecione o arquétipo")}${field("Conceito", "concept", sheet.concept, "emerald")}</div><label class="field field-amber">Porte<select data-path="size"><option value="" ${sheet.size === null ? "selected" : ""}>Não definido</option><option value="pequeno" ${sheet.size === "pequeno" ? "selected" : ""}>Pequeno</option><option value="medio" ${sheet.size === "medio" ? "selected" : ""}>Médio</option><option value="grande" ${sheet.size === "grande" ? "selected" : ""}>Grande</option></select></label></article>
      <article class="panel-card accent-card cyan-card"><div class="section-heading"><h3>Atributos fundamentais</h3><span>ESCALA 01–100</span></div><div class="attribute-grid">${attrCards}</div><p class="rule-note">Bônus conforme a faixa oficial do Manual v0.9. A ficha começa sem valores atribuídos; preencha os atributos após definir raça e criação. O manual estabelece teto inicial de perícia 60 antes de efeitos diversos; a ficha não bloqueia progressão posterior.</p></article></section>
      <article class="panel-card"><div class="section-heading"><h3>Valores derivados</h3><span>CALCULADOS AUTOMATICAMENTE</span></div><div class="derived-grid">${derivedItem("Iniciativa", numberText(derived.initiative), "(DES + INT) ÷ 2", "amber")}${derivedItem("Defesa base", numberText(derived.defenseBase), "DES ÷ 20", "cyan")}${derivedItem("Vida máxima", numberText(derived.hpMax), `(CON + TAM) ÷ ${sheet.size === "pequeno" ? 12 : sheet.size === "grande" ? 8 : sheet.size === "medio" ? 10 : "porte não definido"}`, "rose")}${derivedItem("Movimento", numberText(derived.movement, " m"), "Porte + bônus por DES", "emerald")}${derivedItem("Bônus de dano", derived.damageBonus ?? "—", `FOR + TAM = ${numberText(derived.strengthSize)}`, "orange")}</div></article>
      <article class="panel-card"><div class="section-heading"><h3>Perícias fixas</h3><span>150 PONTOS PESSOAIS · LIMITE 100%</span></div>${groups.map((group) => `<div class="skill-group"><h4>${escapeHtml(group)}</h4><div class="skill-grid">${sheet.skills.filter((skill) => skill.kind === "fixed" && skill.group === group).map((skill) => skillRow(skill, sheet)).join("")}</div></div>`).join("")}<div id="craft-skills-section"><div class="section-heading"><h3>Perícias de ofício & ataques</h3><div class="button-row"><button class="btn btn-small btn-outline" data-action="add-skill">+ Adicionar ofício</button><button class="btn btn-small btn-danger" data-action="add-attack">+ Adicionar ataque</button></div></div><p class="rule-note">Cadastre aqui qualquer fonte de dano: armas, feitos, magias, rituais, pactos, milagres e poderes do Meio-Encarnado. Ataques em área ou que não exigem teste devem ser marcados como automáticos (100%) e descritos nas notas.</p><div class="skill-grid">${sheet.skills.filter((skill) => skill.kind === "craft").map((skill) => skillRow(skill, sheet)).join("") || `<p class="muted">Nenhuma perícia de ofício cadastrada.</p>`}</div></div></article>`;
  }
  if (tab === "combat") return `<section class="sheet-grid two-col"><article class="panel-card accent-card rose-card"><div class="section-heading"><h3>Combate e defesa</h3><span>02 · SOBREVIVÊNCIA</span></div><div class="form-grid">${field("Vida atual", "currentHP", sheet.currentHP, "rose", "number")}${field("Vida temporária", "temporaryHP", sheet.temporaryHP, "violet", "number")}${field("Ajuste de vida", "bonusHP", sheet.bonusHP, "rose", "number")}${field("Defesa de armadura", "armorDefense", sheet.armorDefense, "cyan", "number")}${field("RD da armadura", "armorRD", sheet.armorRD, "orange", "number")}${field("Nome da armadura", "armorName", sheet.armorName, "amber")}${field("HP atual da armadura", "armorHPCurrent", sheet.armorHPCurrent, "rose", "number")}${field("HP máximo da armadura", "armorHPMax", sheet.armorHPMax, "rose", "number")}${field("Nome do escudo", "shieldName", sheet.shieldName, "cyan")}${field("RD do escudo", "shieldRD", sheet.shieldRD, "cyan", "number")}${field("Defesa extra da reação", "shieldReactionDefense", sheet.shieldReactionDefense, "cyan", "number")}</div><h4>Proficiência em armaduras</h4><div class="form-grid">${field("Armaduras leves", "armorProficiencies.light", sheet.armorProficiencies.light, "emerald", "number")}${field("Armaduras médias", "armorProficiencies.medium", sheet.armorProficiencies.medium, "emerald", "number")}${field("Armaduras pesadas", "armorProficiencies.heavy", sheet.armorProficiencies.heavy, "emerald", "number")}</div><h4>Proficiência em escudos</h4><div class="form-grid">${Object.entries(sheet.shieldProficiencies).map(([name, value]) => field(name, `shieldProficiencies.${name}`, value, "cyan", "number")).join("")}</div><p class="rule-note">A ficha registra defesa de armadura e escudo separadamente. A composição final da Defesa Total depende das condições e regras de combate; não será presumida sem a regra completa aplicável.</p><div class="attack-tool"><h4>Teste de ataque</h4><div class="form-grid"><label class="field field-rose">Ataque / perícia de ofício<select id="attack-skill">${sheet.skills.filter((skill) => skill.kind === "craft").map((skill) => `<option value="${escapeHtml(skill.id)}">${escapeHtml(skill.name)} (${skillFinal(skill, sheet.attributes)}%)</option>`).join("") || `<option value="">Cadastre uma perícia de arma na aba Base</option>`}</select></label><label class="field field-cyan">Defesa Total do alvo<input id="attack-defense-visible" type="number" min="0" value="0" /></label></div><button class="btn btn-danger" data-action="roll-attack" ${sheet.skills.some((skill) => skill.kind === "craft") ? "" : "disabled"}>⚔ Rolar ataque d100</button><p class="rule-note">Chance final = Perícia de ataque − Defesa Total do alvo. Ataques: 01–05 crítico; 95–100 erro crítico; 06–94 compara com a chance final.</p></div></article><article class="panel-card accent-card orange-card"><div class="section-heading"><h3>Cicatrizes e condições</h3><span>FERIDAS PERSISTENTES</span></div>${stringListMarkup("scars", sheet.scars, "Cicatriz", "rose")}${stringListMarkup("conditions", sheet.conditions, "Condição", "orange")}</article></section><article class="panel-card"><div class="section-heading"><h3>Armas e perícias de combate</h3><button class="btn btn-small btn-outline" data-action="add-weapon">+ Adicionar arma</button></div>${sheet.weapons.map((item) => inventoryRow(item, "weapons")).join("") || `<p class="muted">Adicione as armas que o personagem possui. O catálogo inclui as armas do manual.</p>`}</article>`;
  if (tab === "feats") return `<section class="sheet-grid two-col"><article class="panel-card accent-card rose-card"><div class="section-heading"><h3>Feitos</h3><button class="btn btn-small btn-outline" data-action="add-feat">+ Adicionar feito</button></div>${stringListMarkup("feats", sheet.feats, "Feito", "rose")}</article><article class="panel-card accent-card amber-card"><div class="section-heading"><h3>Marcos</h3><span>PROGRESSÃO</span></div><div class="mark-grid">${Object.entries(sheet.marks).map(([key, value]) => field(key, `marks.${key}`, value, "amber", "number")).join("")}</div></article></section>`;
  if (tab === "powers") return `<section class="sheet-grid two-col"><article class="panel-card accent-card violet-card"><div class="section-heading"><h3>Magia e rituais</h3><span>ARCANO</span></div>${stringListMarkup("spells", sheet.spells, "Magia", "violet")}${stringListMarkup("rituals", sheet.rituals, "Ritual", "violet")}</article><article class="panel-card accent-card emerald-card"><div class="section-heading"><h3>Fé e divindade</h3><span>SAGRADO</span></div><div class="form-grid">${field("Divindade / patrono", "faith.deity", sheet.faith.deity, "emerald")}${field("Graça divina", "faith.grace", sheet.faith.grace, "emerald", "number")}${field("Domínios", "faith.domains", sheet.faith.domains, "emerald")}</div>${textArea("Votos", "faith.vows", sheet.faith.vows, "emerald")}${textArea("Proibições", "faith.prohibitions", sheet.faith.prohibitions, "orange")}${textArea("Tabu supremo", "faith.taboo", sheet.faith.taboo, "rose")}${stringListMarkup("miracles", sheet.miracles, "Milagre", "emerald")}</article><article class="panel-card accent-card orange-card"><div class="section-heading"><h3>Pactos e usurpações</h3><button class="btn btn-small btn-outline" data-action="add-pact">+ Novo pacto</button></div>${stringListMarkup("pacts", sheet.pacts, "Pacto", "orange")}</article><article class="panel-card accent-card cyan-card"><div class="section-heading"><h3>Meio Encarnado</h3><span>EIXOS</span></div><div class="form-grid">${field("Eixo", "encarnado.axis", sheet.encarnado.axis, "cyan")}${field("Estilo", "encarnado.style", sheet.encarnado.style, "cyan")}${field("Energia atual", "encarnado.energyCurrent", sheet.encarnado.energyCurrent, "cyan", "number")}${field("Energia máxima", "encarnado.energyMax", sheet.encarnado.energyMax, "cyan", "number")}</div>${textArea("Notas do Eixo", "encarnado.notes", sheet.encarnado.notes, "cyan")}</article></section>`;
  if (tab === "gear") return `<section class="panel-card accent-card emerald-card"><div class="section-heading"><div><h3>Inventário e equipamentos</h3><span>CATÁLOGO DO MANUAL v0.9 · ${catalog.length} REGISTROS</span></div></div><div class="catalog-controls"><label class="field field-cyan">Buscar item<input id="catalog-search" value="${escapeHtml(catalogSearch)}" placeholder="Nome, categoria ou grupo..." /></label><label class="field field-violet">Categoria<select id="catalog-kind"><option value="all">Todos</option><option value="item">Itens</option><option value="weapon">Armas</option><option value="armor">Armaduras</option><option value="shield">Escudos</option></select></label><button class="btn btn-primary" data-action="add-custom-item">+ Item personalizado</button></div><div id="catalog-results" class="catalog-results">${catalogMarkup()}</div><h3 class="subheading">Itens carregados</h3>${sheet.items.map((item) => inventoryRow(item, "items")).join("") || `<p class="muted">Seu inventário está vazio. Escolha itens no catálogo acima.</p>`}<h3 class="subheading">Montaria</h3><div class="form-grid">${field("Nome", "mount.name", sheet.mount.name, "amber")}${field("PV atual", "mount.hpCurrent", sheet.mount.hpCurrent, "rose", "number")}${field("PV máximo", "mount.hpMax", sheet.mount.hpMax, "rose", "number")}${field("Defesa", "mount.defense", sheet.mount.defense, "cyan", "number")}${field("Movimento", "mount.movement", sheet.mount.movement, "emerald")}</div>${textArea("Observações da montaria", "mount.notes", sheet.mount.notes, "emerald")}</section>`;
  return `<section class="panel-card accent-card amber-card"><div class="section-heading"><h3>Origem e identidade</h3><span>06 · HISTÓRIA</span></div><div class="form-grid">${field("Região de origem", "origin.region", sheet.origin.region, "amber")}${field("Antecedentes", "origin.background", sheet.origin.background, "violet")}</div>${textArea("Aparência", "origin.appearance", sheet.origin.appearance, "cyan")}${textArea("Personalidade", "origin.personality", sheet.origin.personality, "emerald")}${textArea("História", "origin.history", sheet.origin.history, "amber", 5)}${textArea("Notas gerais", "origin.notes", sheet.origin.notes, "rose", 5)}${textArea("Anotações adicionais", "notes", sheet.notes, "violet", 5)}</section>`;
}
function attributeBonusText(value: number | null): string { if (value === null) return "—"; return String(attributeBonusValue(value)); }
function attributeBonusValue(value: number): number { if (value <= 10) return -15; if (value <= 20) return -10; if (value <= 30) return -8; if (value <= 40) return -5; if (value <= 50) return 0; if (value <= 60) return 5; if (value <= 70) return 8; if (value <= 80) return 12; if (value <= 90) return 16; return 20; }
function derivedItem(label: string, value: string, formula: string, color: string): string { return `<div class="derived-item derived-${color}"><span>${label}</span><strong>${value}</strong><small>${formula}</small></div>`; }
function skillRow(skill: Skill, sheet: CharacterSheet): string {
  const final = skillFinal(skill, sheet.attributes);
  const cost = skillPointCost(skill.base, skill.points);
  return `<div class="skill-row" data-skill-row="${escapeHtml(skill.id)}"><div class="skill-title">${skill.kind === "craft" ? `<input class="skill-name-edit" aria-label="Nome da perícia" data-skill-id="${escapeHtml(skill.id)}" data-skill-prop="name" value="${escapeHtml(skill.name)}" />` : `<strong>${escapeHtml(skill.name)}</strong>`}<small>${skill.attribute} · Base ${skill.base}</small></div>${skill.kind === "craft" ? `<label class="mini-field">Atrib.<select data-skill-id="${escapeHtml(skill.id)}" data-skill-prop="attribute">${ATTRIBUTE_KEYS.map((key) => `<option value="${key}" ${skill.attribute === key ? "selected" : ""}>${key}</option>`).join("")}</select></label><label class="mini-field">Base<input data-skill-id="${escapeHtml(skill.id)}" data-skill-prop="base" type="number" min="0" max="100" value="${skill.base}" /></label><label class="mini-field">Acerto<select data-skill-id="${escapeHtml(skill.id)}" data-skill-prop="attackMode"><option value="normal" ${(skill.attackMode ?? "normal") === "normal" ? "selected" : ""}>Teste normal</option><option value="automatic" ${skill.attackMode === "automatic" ? "selected" : ""}>Automático · 100%</option></select></label><label class="mini-field craft-notes">Notas<input data-skill-id="${escapeHtml(skill.id)}" data-skill-prop="notes" value="${escapeHtml(skill.notes ?? "")}" placeholder="Área, alvos, dano, efeito..." /></label>` : ""}<label class="mini-field">Pontos<input data-skill-id="${escapeHtml(skill.id)}" data-skill-prop="points" type="number" min="0" value="${skill.points}" /></label><label class="mini-field">Bônus<input data-skill-id="${escapeHtml(skill.id)}" data-skill-prop="bonus" type="number" value="${skill.bonus}" /></label><div class="skill-total"><strong>${final}</strong><small>Ótimo ≤ ${Math.floor(final / 2)}</small></div><button class="icon-btn" data-action="roll-skill" data-skill="${escapeHtml(skill.id)}" title="Rolar teste">🎲</button>${skill.kind === "craft" ? `<button class="icon-btn remove-btn" data-action="remove-skill" data-skill="${escapeHtml(skill.id)}" title="Remover">×</button>` : ""}<small class="skill-cost">Custo: ${cost} pts</small></div>`;
}
function stringListMarkup(path: "scars" | "conditions" | "feats" | "spells" | "rituals" | "pacts" | "miracles", values: string[], label: string, color: string): string {
  return `<div class="string-list">${values.map((value, index) => `<div class="string-entry"><input class="field-${color}" data-list-path="${path}" data-list-index="${index}" value="${escapeHtml(value)}" />${["feats","spells","rituals","pacts","miracles"].includes(path) ? `<button class="btn btn-small btn-soft" data-action="promote-list-attack" data-list="${path}" data-index="${index}" title="Registrar esta habilidade como ataque">Ataque</button>` : ""}<button class="icon-btn remove-btn" data-action="remove-list" data-list="${path}" data-index="${index}">×</button></div>`).join("")}<button class="text-button" data-action="add-list" data-list="${path}" data-label="${label}">+ Adicionar ${label.toLowerCase()}</button></div>`;
}
function catalogMarkup(): string {
  const kind = document.querySelector<HTMLSelectElement>("#catalog-kind")?.value ?? "all";
  const filtered = catalog.filter((entry) => (kind === "all" || entry.kind === kind) && (!catalogSearch || `${entry.name} ${entry.category ?? ""} ${entry.group ?? ""}`.toLowerCase().includes(catalogSearch.toLowerCase()))).slice(0, 300);
  return filtered.map((entry) => `<div class="catalog-row"><div><strong>${escapeHtml(entry.name)}</strong><small>${escapeHtml(entry.category ?? entry.kind)} · ${escapeHtml(entry.group ?? "")}${entry.damage ? ` · Dano ${escapeHtml(entry.damage)}` : ""}${entry.range ? ` · Alcance ${escapeHtml(entry.range)}` : ""}${entry.weight ? ` · ${escapeHtml(entry.weight)}` : ""}${entry.doses ? ` · Doses ${escapeHtml(entry.doses)}` : ""}${entry.itemType ? ` · ${escapeHtml(entry.itemType)}` : ""}</small></div><span>${escapeHtml(entry.price ?? (entry.rd ? `RD ${entry.rd}` : "—"))}</span><button class="btn btn-small btn-soft" data-action="catalog-add" data-catalog-id="${escapeHtml(entry.id)}">Adicionar</button></div>`).join("") || `<div class="empty-state">Nenhum item encontrado.</div>`;
}
function inventoryRow(item: InventoryEntry, path: "items" | "weapons"): string {
  return `<div class="inventory-row"><label class="field field-cyan">Item<input data-inventory="${path}" data-item-id="${escapeHtml(item.id)}" data-item-prop="name" value="${escapeHtml(item.name)}" /></label><label class="field field-amber">Qtd.<input type="number" min="0" data-inventory="${path}" data-item-id="${escapeHtml(item.id)}" data-item-prop="quantity" value="${item.quantity}" /></label><label class="field field-violet">Categoria<input data-inventory="${path}" data-item-id="${escapeHtml(item.id)}" data-item-prop="category" value="${escapeHtml(item.category)}" /></label><label class="field field-emerald">Peso<input data-inventory="${path}" data-item-id="${escapeHtml(item.id)}" data-item-prop="weight" value="${escapeHtml(item.weight)}" /></label><label class="field field-rose">Preço<input data-inventory="${path}" data-item-id="${escapeHtml(item.id)}" data-item-prop="price" value="${escapeHtml(item.price)}" /></label><label class="field field-violet">Observações<input data-inventory="${path}" data-item-id="${escapeHtml(item.id)}" data-item-prop="notes" value="${escapeHtml(item.notes)}" /></label><button class="icon-btn remove-btn" data-action="remove-item" data-inventory="${path}" data-item-id="${escapeHtml(item.id)}">×</button></div>`;
}

function bindSheetEvents(): void {
  app.querySelectorAll<HTMLElement>("[data-sheet-tab]").forEach((button) => button.addEventListener("click", () => { activeTab = button.dataset.sheetTab ?? "base"; renderSheet(); }));
  app.querySelectorAll<HTMLElement>("[data-action]").forEach((button) => button.addEventListener("click", () => void handleSheetAction(button.dataset.action ?? "", button)));
  app.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("[data-path], [data-attribute], [data-skill-id], [data-list-path], [data-item-id]").forEach((input) => {
    input.addEventListener("input", () => handleSheetInput(input));
    input.addEventListener("change", () => handleSheetInput(input));
  });
  document.querySelector<HTMLInputElement>("#catalog-search")?.addEventListener("input", (event) => { catalogSearch = (event.target as HTMLInputElement).value; refreshCatalogResults(); });
  document.querySelector<HTMLSelectElement>("#catalog-kind")?.addEventListener("change", refreshCatalogResults);
  document.querySelector<HTMLInputElement>("#import-sheet")?.addEventListener("change", (event) => void importSheet(event));
}
function refreshCatalogResults(): void { const container = document.querySelector<HTMLElement>("#catalog-results"); if (container && currentSheet) container.innerHTML = catalogMarkup(); app.querySelectorAll<HTMLElement>("[data-action='catalog-add']").forEach((button) => button.addEventListener("click", () => void handleSheetAction("catalog-add", button))); }
function setPath(target: any, path: string, value: unknown): void { const parts = path.split("."); let node = target; for (const part of parts.slice(0, -1)) node = node[part]; const last = parts[parts.length - 1]; const previous = node[last]; node[last] = typeof previous === "number" ? Number(value) || 0 : value; }
function handleSheetInput(input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): void {
  if (!currentSheet) return;
  if (input.dataset.attribute) {
    const key = input.dataset.attribute as AttributeKey;
    currentSheet.attributes[key] = input.value === "" ? null : Math.max(1, Math.min(100, Number(input.value)));
    scheduleSheetSave(); updateSheetDerived(); return;
  }
  if (input.dataset.skillId && input.dataset.skillProp) {
    const skill = currentSheet.skills.find((entry) => entry.id === input.dataset.skillId);
    if (skill) { const prop = input.dataset.skillProp ?? "points"; if (prop === "name") skill.name = input.value; else if (prop === "attribute") skill.attribute = input.value as AttributeKey; else if (prop === "attackMode") skill.attackMode = input.value === "automatic" ? "automatic" : "normal"; else if (prop === "notes") skill.notes = input.value; else if (prop === "base" || prop === "points" || prop === "bonus") skill[prop] = Number(input.value) || 0; scheduleSheetSave(); updateSkillTotals(); }
    return;
  }
  if (input.dataset.listPath && input.dataset.listIndex !== undefined) {
    const path = input.dataset.listPath as keyof CharacterSheet;
    const list = currentSheet[path] as string[];
    list[Number(input.dataset.listIndex)] = input.value; scheduleSheetSave(); return;
  }
  if (input.dataset.itemId && input.dataset.itemProp && input.dataset.inventory) {
    const list = currentSheet[input.dataset.inventory as "items" | "weapons"];
    const item = list.find((entry) => entry.id === input.dataset.itemId);
    if (item) { const key = input.dataset.itemProp as keyof InventoryEntry; (item as any)[key] = key === "quantity" ? Number(input.value) || 0 : input.value; scheduleSheetSave(); }
    return;
  }
  if (input.dataset.path) {
    const path = input.dataset.path;
    const value = path === "size" ? (input.value || null) : input.type === "number" ? (input.value === "" ? null : Number(input.value)) : input.value;
    setPath(currentSheet, path, value);
    if (path === "race") {
      currentSheet.subrace = "";
      renderSheet();
    }
    scheduleSheetSave();
    updateSheetDerived();
  }
}
function updateSheetDerived(): void {
  const derived = derivedValues(currentSheet!);
  const cards = app.querySelectorAll<HTMLElement>(".vital-card");
  const values = [String(currentSheet!.currentHP), numberText(derived.hpMax), numberText(derived.defenseBase), numberText(derived.initiative), numberText(derived.movement, " m"), derived.damageBonus ?? "—"];
  cards.forEach((card, index) => { const strong = card.querySelector("strong"); if (strong) strong.textContent = values[index]; });
  const attr = app.querySelectorAll<HTMLElement>(".attribute-card");
  attr.forEach((card) => { const input = card.querySelector<HTMLInputElement>("input[data-attribute]"); const small = card.querySelector("small"); if (input && small) small.textContent = `Bônus ${input.value ? attributeBonusValue(Number(input.value)) : "—"}`; });
}
function updateSkillTotals(): void {
  if (!currentSheet) return;
  currentSheet.skills.forEach((skill) => { const row = app.querySelector<HTMLElement>(`[data-skill-row="${CSS.escape(skill.id)}"]`); const total = row?.querySelector(".skill-total strong"); const optimal = row?.querySelector(".skill-total small"); if (total) total.textContent = String(skillFinal(skill, currentSheet!.attributes)); if (optimal) optimal.textContent = `Ótimo ≤ ${Math.floor(skillFinal(skill, currentSheet!.attributes) / 2)}`; const cost = row?.querySelector(".skill-cost"); if (cost) cost.textContent = `Custo: ${skillPointCost(skill.base, skill.points)} pts`; });
}
function scheduleSheetSave(): void {
  const status = document.querySelector<HTMLElement>("#save-status"); if (status) status.textContent = "Alterações pendentes...";
  if (saveTimer !== undefined) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => void saveSheet(), 400);
}
async function saveSheet(): Promise<void> {
  if (!currentSheet || !currentTokenId) return;
  try { await updateTokenSheet(currentTokenId, currentSheet); const status = document.querySelector<HTMLElement>("#save-status"); if (status) status.textContent = "Salvo e sincronizado no token."; }
  catch (error) { console.error(error); const status = document.querySelector<HTMLElement>("#save-status"); if (status) status.textContent = "Falha ao salvar: confira a permissão de edição do token."; }
}

async function handleSheetAction(action: string, button: HTMLElement): Promise<void> {
  if (!currentSheet) return;
  if (action === "export-sheet") { downloadJson(`${currentSheet.name || "ficha"}.json`, currentSheet); return; }
  if (action === "sheet-roll") { await performRoll("Rolagem livre d100", "1d100", undefined, "Teste livre"); return; }
  if (action === "roll-skill") { const skill = currentSheet.skills.find((entry) => entry.id === button.dataset.skill); if (skill) await performRoll("Teste de perícia", "1d100", skillFinal(skill, currentSheet.attributes), skill.name); return; }
  if (action === "roll-attack") { const skill = currentSheet.skills.find((entry) => entry.id === document.querySelector<HTMLSelectElement>("#attack-skill")?.value); const defense = Number(document.querySelector<HTMLInputElement>("#attack-defense-visible")?.value ?? 0); if (skill) await performAttack(skill, defense); return; }
  if (action === "add-skill") { const name = window.prompt("Nome da perícia de ofício:"); if (!name?.trim()) return; const id = crypto.randomUUID(); currentSheet.skills.push({ id, name: name.trim(), attribute: "INT", base: 0, points: 0, bonus: 0, group: "Ofício", kind: "craft", attackMode: "normal", notes: "" }); renderSheet(); scheduleSheetSave(); return; }
  if (action === "promote-list-attack") { const path = button.dataset.list as "feats" | "spells" | "rituals" | "pacts" | "miracles"; const index = Number(button.dataset.index); const sourceList = currentSheet[path]; const name = sourceList[index]?.trim(); if (!name) { notify("Preencha o nome da habilidade antes de registrá-la como ataque.", "WARNING"); return; } const sourceNames: Record<string, string> = { feats: "Feito", spells: "Magia", rituals: "Ritual", pacts: "Pacto", miracles: "Milagre" }; const automatic = window.confirm("Este efeito causa dano em área ou não exige teste de acerto?\\n\\nOK = acerto automático (100%).\\nCancelar = teste normal contra Defesa."); const notes = window.prompt("Notas (área, alcance, dano, alvos, condições etc.):", automatic ? "Acerto automático (100%): dano em área/efeito sem teste de acerto." : "") ?? ""; const id = crypto.randomUUID(); currentSheet.skills.push({ id, name, attribute: "INT", base: 0, points: 0, bonus: 0, group: `Ataques · ${sourceNames[path]}`, kind: "craft", attackMode: automatic ? "automatic" : "normal", notes: automatic && !/100%|autom[aá]tico/i.test(notes) ? `Acerto automático (100%). ${notes}` : notes }); activeTab = "base"; renderSheet(); scheduleSheetSave(); requestAnimationFrame(() => document.querySelector("#craft-skills-section")?.scrollIntoView({ behavior: "smooth", block: "start" })); notify(`“${name}” registrado em Perícias de Ofício como ataque.`, "SUCCESS"); return; } if (action === "add-attack") { const name = window.prompt("Nome do ataque ou habilidade que causa dano:"); if (!name?.trim()) return; const source = window.prompt("Origem (Arma, Feito, Magia, Ritual, Pacto, Milagre, Meio-Encarnado etc.):", "Outro")?.trim() || "Outro"; const automatic = window.confirm("Este ataque causa dano em área ou é um efeito que não exige teste de acerto?\n\nOK = acerto automático (100%).\nCancelar = usa teste normal contra Defesa."); const notes = window.prompt("Notas do ataque (área, alcance, dano, alvos, condições etc.):", automatic ? "Acerto automático (100%): dano em área/efeito sem teste de acerto." : "") ?? ""; const id = crypto.randomUUID(); currentSheet.skills.push({ id, name: name.trim(), attribute: "INT", base: 0, points: 0, bonus: 0, group: `Ataques · ${source}`, kind: "craft", attackMode: automatic ? "automatic" : "normal", notes: automatic && !/100%|autom[aá]tico/i.test(notes) ? `Acerto automático (100%). ${notes}` : notes }); activeTab = "base"; renderSheet(); scheduleSheetSave(); requestAnimationFrame(() => document.querySelector("#craft-skills-section")?.scrollIntoView({ behavior: "smooth", block: "start" })); return; }
  if (action === "remove-skill") { currentSheet.skills = currentSheet.skills.filter((skill) => skill.id !== button.dataset.skill); renderSheet(); scheduleSheetSave(); return; }
  if (action === "add-list") { const path = button.dataset.list as "scars" | "conditions" | "feats" | "spells" | "rituals" | "pacts" | "miracles"; (currentSheet[path] as string[]).push(""); renderSheet(); scheduleSheetSave(); return; }
  if (action === "remove-list") { const path = button.dataset.list as "scars" | "conditions" | "feats" | "spells" | "rituals" | "pacts" | "miracles"; (currentSheet[path] as string[]).splice(Number(button.dataset.index), 1); renderSheet(); scheduleSheetSave(); return; }
  if (action === "catalog-add") {
    const entry = CATALOG_BY_ID.get(button.dataset.catalogId ?? ""); if (!entry) return;
    const target = entry.kind === "weapon" ? currentSheet.weapons : currentSheet.items;
    target.push(newInventoryEntry({ catalogId: entry.id, name: entry.name, category: entry.category ?? entry.kind, price: entry.price ?? "—", weight: entry.weight ?? "—", notes: entry.damage ? `Dano: ${entry.damage}; Alcance: ${entry.range ?? "corpo a corpo"}; Traços: ${entry.traits ?? "—"}` : entry.kind === "armor" ? `Defesa ${entry.defense}; RD ${entry.rd}; HP ${entry.durability}; ${entry.rdTypes ?? ""}; ${entry.penalties ?? ""}` : entry.kind === "shield" ? `RD ${entry.rd}; Reação +${entry.reactionDefense}; ${entry.ability ?? ""}` : [entry.doses ? `Doses: ${entry.doses}` : "", entry.itemType ? `Tipo: ${entry.itemType}` : ""].filter(Boolean).join("; ") }));
    if (entry.kind === "weapon" && !currentSheet.skills.some((skill) => skill.id === `weapon-${entry.id}`)) {
      currentSheet.skills.push({ id: `weapon-${entry.id}`, name: entry.name, attribute: entry.attribute ?? "FOR", base: entry.baseAttack ?? 20, points: 0, bonus: 0, group: entry.family ?? "Armas", kind: "craft" });
    }
    renderSheet(); scheduleSheetSave(); return;
  }
  if (action === "add-custom-item") { const name = window.prompt("Nome do item:"); if (!name?.trim()) return; currentSheet.items.push(newInventoryEntry({ name: name.trim() })); renderSheet(); scheduleSheetSave(); return; }
  if (action === "add-weapon") { const name = window.prompt("Nome da arma:"); if (!name?.trim()) return; const id = crypto.randomUUID(); currentSheet.weapons.push(newInventoryEntry({ name: name.trim(), category: "Arma" })); currentSheet.skills.push({ id: `weapon-custom-${id}`, name: name.trim(), attribute: "FOR", base: 20, points: 0, bonus: 0, group: "Armas", kind: "craft" }); renderSheet(); scheduleSheetSave(); return; }
  if (action === "remove-item") { const path = button.dataset.inventory as "items" | "weapons"; currentSheet[path] = currentSheet[path].filter((item) => item.id !== button.dataset.itemId); renderSheet(); scheduleSheetSave(); return; }
  if (action === "add-feat") { currentSheet.feats.push(""); renderSheet(); scheduleSheetSave(); return; }
  if (action === "add-pact") { currentSheet.pacts.push(""); renderSheet(); scheduleSheetSave(); return; }
}

async function importSheet(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0]; if (!file) return;
  try { currentSheet = normalizeSheet(JSON.parse(await file.text()), currentSheet?.name); currentSheet.sheetId = crypto.randomUUID(); currentSheet.ownerTokenId = currentTokenId; renderSheet(); await saveSheet(); notify("Ficha importada.", "SUCCESS"); }
  catch { notify("Arquivo JSON inválido ou incompatível.", "ERROR"); }
  input.value = "";
}

async function performRoll(kind: string, formula: string, target?: number, detail = ""): Promise<void> {
  try {
    const result = rollDiceFormula(formula);
    const outcome = target === undefined ? "ROLAGEM" : kind.toLowerCase().includes("ataque") ? classifyAttack(result.total, target) : classifySkillTest(result.total, target);
    const entry: RollEntry = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), player: playerName, character: currentSheet?.name ?? (view === "sheet" ? "Personagem" : "Mesa"), kind, formula: result.formula, rolls: result.rolls, modifier: result.modifier, total: result.total, target, outcome, detail: `${detail}${target === undefined ? "" : ` · Alvo ${target}%`} · ${result.rolls.join(" + ")}${result.modifier ? ` ${result.modifier > 0 ? "+" : "−"} ${Math.abs(result.modifier)}` : ""}` };
    await writeRollHistory([entry, ...currentRolls].slice(0, 20));
    currentRolls = [entry, ...currentRolls].slice(0, 20);
    await obr.broadcast.sendMessage(ROLL_CHANNEL, entry, { destination: "ALL" });
    if (backendUrl) void sendRollToDiscord(entry);
    notify(`${entry.kind}: ${entry.total} — ${entry.outcome}`, outcome === "FALHA" ? "WARNING" : "SUCCESS");
    if (view === "master") renderRollHistory();
  } catch (error) { notify(error instanceof Error ? error.message : "Erro na rolagem.", "ERROR"); }
}
async function performAttack(skill: Skill, defense: number): Promise<void> {
  if (!currentSheet) return;
  try {
    const automatic = skill.attackMode === "automatic";
    const attack = automatic ? 100 : skillFinal(skill, currentSheet.attributes);
    const chance = automatic ? 100 : attack - defense;
    const result = automatic ? { formula: "AUTOMÁTICO", rolls: [] as number[], modifier: 0, total: 0 } : rollDiceFormula("1d100");
    const outcome = automatic ? "SUCESSO" : classifyAttack(result.total, chance);
    const noteText = skill.notes?.trim() ? ` · Notas: ${skill.notes.trim()}` : "";
    const detail = automatic ? `${skill.name}: acerto automático (100%)${noteText}` : `${skill.name}: ${attack} − Defesa ${defense} = Chance ${chance} · ${result.rolls.join(" + ")}${noteText}`;
    const entry: RollEntry = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), player: playerName, character: currentSheet.name, kind: "Ataque", formula: result.formula, rolls: result.rolls, modifier: result.modifier, total: result.total, target: chance, outcome, detail };
    await writeRollHistory([entry, ...currentRolls].slice(0, 20));
    currentRolls = [entry, ...currentRolls].slice(0, 20);
    await obr.broadcast.sendMessage(ROLL_CHANNEL, entry, { destination: "ALL" });
    if (backendUrl) void sendRollToDiscord(entry);
    notify(automatic ? `Ataque ${skill.name}: acerto automático (100%)` : `Ataque ${skill.name}: ${entry.total} — ${entry.outcome}`, outcome === "FALHA" || outcome === "ERRO CRÍTICO" ? "WARNING" : "SUCCESS");
  } catch (error) { notify(error instanceof Error ? error.message : "Erro no ataque.", "ERROR"); }
}

async function writeRollHistory(entries: RollEntry[]): Promise<void> {
  roomWrite = roomWrite.catch(() => undefined).then(async () => { await obr.room.setMetadata({ [ROOM_ROLLS_KEY]: entries }); });
  await roomWrite;
}
async function sendRollToDiscord(entry: RollEntry): Promise<void> {
  try {
    const response = await fetch(`${backendUrl}/api/roll`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...entry, roomId: obr.room.id }) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
  } catch (error) { console.warn("Falha ao encaminhar rolagem ao Discord", error); }
}
function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url);
}


void registerOwlbear();
