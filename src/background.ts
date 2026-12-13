// @ts-ignore — o pacote fornece os tipos do SDK no ambiente instalado.
import OBR from "@owlbear-rodeo/sdk";
import { EXTENSION_ID, SHEET_METADATA_KEY, createDefaultSheet, normalizeSheet } from "./domain";

const obr = OBR as any;
let initialized = false;
let ensureQueue: Promise<void> = Promise.resolve();
const knownSheetOwners = new Map<string, string>();

function isCharacterToken(item: any): boolean {
  return item?.type === "IMAGE" && (item.layer === "CHARACTER" || item.layer === "MOUNT");
}
function tokenName(item: any): string {
  return String(item?.text?.plainText || item?.name || "Novo Mercenário");
}
async function updateSheet(tokenId: string, sheet: ReturnType<typeof createDefaultSheet>): Promise<void> {
  sheet.ownerTokenId = tokenId;
  await obr.scene.items.updateItems((item: any) => item.id === tokenId, (items: any[]) => {
    for (const item of items) {
      item.metadata = item.metadata ?? {};
      item.metadata[SHEET_METADATA_KEY] = JSON.parse(JSON.stringify(sheet));
    }
  });
}

async function ensureSheets(items: any[]): Promise<void> {
  const tokens = items.filter(isCharacterToken);
  const repairs: Array<{ id: string; sheet: ReturnType<typeof createDefaultSheet> }> = [];
  for (const item of tokens) {
    const existing = item.metadata?.[SHEET_METADATA_KEY];
    const identity = existing && typeof existing.sheetId === "string" ? existing.sheetId : "";
    const recordedOwner = existing && typeof existing.ownerTokenId === "string" ? existing.ownerTokenId : "";
    const knownOwner = identity ? knownSheetOwners.get(identity) : undefined;
    if (!identity || (recordedOwner && recordedOwner !== item.id) || (knownOwner && knownOwner !== item.id)) {
      // Owlbear copies metadata when a token is duplicated. ownerTokenId lets us
      // identify the clone even after the extension background page is restarted.
      const fresh = createDefaultSheet(tokenName(item), item.id);
      knownSheetOwners.set(fresh.sheetId, item.id);
      repairs.push({ id: item.id, sheet: fresh });
      continue;
    }
    if (!knownOwner) knownSheetOwners.set(identity, item.id);
    if (!recordedOwner) {
      const migrated = normalizeSheet(existing, tokenName(item));
      migrated.ownerTokenId = item.id;
      repairs.push({ id: item.id, sheet: migrated });
    }
  }
  if (!repairs.length) return;
  for (const entry of repairs) {
    try { await updateSheet(entry.id, entry.sheet); }
    catch (error) { console.warn("Cicatrizes: não foi possível inicializar a ficha", entry.id, error); }
  }
}

function scheduleEnsureSheets(): void {
  ensureQueue = ensureQueue.catch(() => undefined).then(async () => {
    if (!await obr.scene.isReady()) return;
    await ensureSheets(await obr.scene.items.getItems());
  });
}

async function setup(): Promise<void> {
  if (initialized) return;
  initialized = true;
  await obr.contextMenu.create({
    id: `${EXTENSION_ID}/open-sheet`,
    icons: [{
      icon: new URL("./icon.svg", window.location.href).toString(),
      label: "Abrir ficha Cicatrizes",
      filter: {
        every: [{ key: "type", value: "IMAGE" }],
        some: [{ key: "layer", value: "CHARACTER" }, { key: "layer", value: "MOUNT" }],
      },
    }],
    onClick: async (context: any) => {
      const token = context.items?.find(isCharacterToken);
      if (!token) return;
      if (!token.metadata?.[SHEET_METADATA_KEY]) {
        try { await updateSheet(token.id, createDefaultSheet(tokenName(token))); }
        catch (error) { console.error("Cicatrizes: falha ao criar ficha do token", error); return; }
      }
      const url = new URL("./index.html", window.location.href);
      url.searchParams.set("view", "sheet");
      url.searchParams.set("tokenId", token.id);
      await obr.popover.open({ id: `${EXTENSION_ID}/sheet/${token.id}`, url: url.toString(), width: 1240, height: 900 });
    },
  });

  obr.scene.items.onChange(() => scheduleEnsureSheets());
  obr.scene.onReadyChange((isReady: boolean) => { if (isReady) scheduleEnsureSheets(); });
  scheduleEnsureSheets();
}

if (obr.isAvailable) obr.onReady(() => void setup());
