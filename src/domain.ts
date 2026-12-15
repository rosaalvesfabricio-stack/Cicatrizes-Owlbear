export const EXTENSION_ID = "com.rosaalvesfabricio-stack.cicatrizes-owlbear";
export const SHEET_METADATA_KEY = `${EXTENSION_ID}/character-sheet`;
export const ROOM_ROLLS_KEY = `${EXTENSION_ID}/roll-history`;
export const DISCORD_BACKEND_KEY = `${EXTENSION_ID}/discord-backend-url`;
export const ROLL_CHANNEL = `${EXTENSION_ID}/rolls`;

export const ATTRIBUTE_KEYS = ["FOR", "DES", "CON", "TAM", "FÉ", "INT", "EDU", "CAR"] as const;
export type AttributeKey = (typeof ATTRIBUTE_KEYS)[number];
export type SizeCategory = "pequeno" | "medio" | "grande";
export type Skill = {
  id: string;
  name: string;
  attribute: AttributeKey;
  base: number;
  points: number;
  bonus: number;
  group: string;
  kind: "fixed" | "craft";
  attackMode?: "normal" | "automatic";
  notes?: string;
};
export type InventoryEntry = {
  id: string;
  catalogId?: string;
  name: string;
  category: string;
  quantity: number;
  price: string;
  weight: string;
  notes: string;
  equipped: boolean;
};
export type CharacterSheet = {
  schemaVersion: 1;
  sheetId: string;
  ownerTokenId: string;
  name: string;
  player: string;
  race: string;
  subrace: string;
  archetype: string;
  concept: string;
  size: SizeCategory | null;
  attributes: Record<AttributeKey, number | null>;
  skills: Skill[];
  currentHP: number;
  temporaryHP: number;
  bonusHP: number;
  armorName: string;
  armorDefense: number;
  armorRD: number;
  armorHPCurrent: number;
  armorHPMax: number;
  shieldName: string;
  shieldRD: number;
  shieldReactionDefense: number;
  armorProficiencies: { light: number; medium: number; heavy: number };
  shieldProficiencies: Record<string, number>;
  scars: string[];
  conditions: string[];
  feats: string[];
  marks: Record<string, number>;
  items: InventoryEntry[];
  weapons: InventoryEntry[];
  spells: string[];
  rituals: string[];
  pacts: string[];
  miracles: string[];
  faith: { deity: string; domains: string; vows: string; prohibitions: string; taboo: string; grace: number | null };
  encarnado: { axis: string; style: string; energyCurrent: number; energyMax: number; notes: string };
  mount: { name: string; hpCurrent: number; hpMax: number; defense: number | null; movement: string; notes: string };
  origin: { region: string; background: string; appearance: string; personality: string; history: string; notes: string };
  notes: string;
};

export const BASE_SKILLS: Omit<Skill, "points" | "bonus" | "kind">[] = [
  { id: "visao", name: "Visão", attribute: "INT", base: 25, group: "Exploração e Movimento" },
  { id: "ouvir", name: "Ouvir", attribute: "INT", base: 20, group: "Exploração e Movimento" },
  { id: "furtividade", name: "Furtividade", attribute: "DES", base: 20, group: "Exploração e Movimento" },
  { id: "atletismo", name: "Atletismo", attribute: "FOR", base: 20, group: "Exploração e Movimento" },
  { id: "acrobacia", name: "Acrobacia", attribute: "DES", base: 15, group: "Exploração e Movimento" },
  { id: "sobrevivencia", name: "Sobrevivência", attribute: "INT", base: 10, group: "Exploração e Movimento" },
  { id: "navegacao", name: "Navegação", attribute: "INT", base: 10, group: "Exploração e Movimento" },
  { id: "rastreamento", name: "Rastreamento", attribute: "INT", base: 10, group: "Exploração e Movimento" },
  { id: "esquiva", name: "Esquiva", attribute: "DES", base: 10, group: "Resistência" },
  { id: "vigor", name: "Vigor", attribute: "CON", base: 10, group: "Resistência" },
  { id: "persuasao", name: "Persuasão", attribute: "CAR", base: 10, group: "Social" },
  { id: "enganacao", name: "Enganação", attribute: "CAR", base: 5, group: "Social" },
  { id: "intimidacao", name: "Intimidação", attribute: "CAR", base: 10, group: "Social" },
  { id: "intuicao", name: "Intuição", attribute: "INT", base: 10, group: "Social" },
  { id: "etiqueta", name: "Etiqueta", attribute: "EDU", base: 5, group: "Social" },
  { id: "lideranca", name: "Liderança", attribute: "CAR", base: 5, group: "Social" },
  { id: "religiao", name: "Religião", attribute: "EDU", base: 5, group: "Conhecimento" },
  { id: "ocultismo", name: "Ocultismo", attribute: "INT", base: 5, group: "Conhecimento" },
  { id: "arcano", name: "Arcano", attribute: "INT", base: 5, group: "Conhecimento" },
  { id: "historia", name: "História", attribute: "EDU", base: 5, group: "Conhecimento" },
  { id: "natureza", name: "Natureza", attribute: "INT", base: 10, group: "Conhecimento" },
  { id: "investigacao", name: "Investigação", attribute: "INT", base: 10, group: "Conhecimento" },
  { id: "idiomas", name: "Idiomas", attribute: "EDU", base: 1, group: "Conhecimento" },
  { id: "primeiros-socorros", name: "Primeiros Socorros", attribute: "EDU", base: 10, group: "Técnicas e Cuidados" },
  { id: "medicina", name: "Medicina", attribute: "EDU", base: 5, group: "Técnicas e Cuidados" },
  { id: "arrombamento", name: "Arrombamento", attribute: "DES", base: 1, group: "Técnicas e Cuidados" },
  { id: "arremesso", name: "Arremesso", attribute: "DES", base: 15, group: "Técnicas e Cuidados" },
];

export function createDefaultSheet(name = "Novo Mercenário", ownerTokenId = ""): CharacterSheet {
  const skills: Skill[] = BASE_SKILLS.map((skill) => ({ ...skill, points: 0, bonus: 0, kind: "fixed" }));
  return {
    schemaVersion: 1,
    sheetId: crypto.randomUUID(),
    ownerTokenId,
    name,
    player: "",
    race: "",
    subrace: "",
    archetype: "",
    concept: "",
    size: null,
    attributes: { FOR: null, DES: null, CON: null, TAM: null, "FÉ": null, INT: null, EDU: null, CAR: null },
    skills,
    currentHP: 0,
    temporaryHP: 0,
    bonusHP: 0,
    armorName: "",
    armorDefense: 0,
    armorRD: 0,
    armorHPCurrent: 0,
    armorHPMax: 0,
    shieldName: "",
    shieldRD: 0,
    shieldReactionDefense: 0,
    armorProficiencies: { light: 0, medium: 0, heavy: 0 },
    shieldProficiencies: { "Escudo Comum": 0, "Escudo de Torre": 0, Broquel: 0, "Escudo de Assalto": 0, "Escudo de Duelo": 0 },
    scars: [],
    conditions: [],
    feats: [],
    marks: { combatente: 0, batedor: 0, social: 0, geral: 0, sagrado: 0, encarnado: 0, erudito: 0, arcano: 0 },
    items: [],
    weapons: [],
    spells: [],
    rituals: [],
    pacts: [],
    miracles: [],
    faith: { deity: "", domains: "", vows: "", prohibitions: "", taboo: "", grace: null },
    encarnado: { axis: "", style: "", energyCurrent: 0, energyMax: 0, notes: "" },
    mount: { name: "", hpCurrent: 0, hpMax: 0, defense: null, movement: "", notes: "" },
    origin: { region: "", background: "", appearance: "", personality: "", history: "", notes: "" },
    notes: "",
  };
}

export function normalizeSheet(value: unknown, fallbackName = "Novo Mercenário"): CharacterSheet {
  const base = createDefaultSheet(fallbackName);
  if (!value || typeof value !== "object") return base;
  const raw = value as Partial<CharacterSheet>;
  const attrs = raw.attributes && typeof raw.attributes === "object" ? raw.attributes : {};
  const skillInput = Array.isArray(raw.skills) ? raw.skills : base.skills;
  const normalizedSkills = skillInput.map((skill, index) => {
    const kind = skill.kind === "craft" ? "craft" as const : "fixed" as const;
    const id = String(skill.id ?? `skill-${index}`);
    const official = kind === "fixed"
      ? BASE_SKILLS.find((entry) => entry.id === id || entry.name.toLocaleLowerCase("pt-BR") === String(skill.name ?? "").toLocaleLowerCase("pt-BR"))
      : undefined;
    return {
      id,
      name: official?.name ?? String(skill.name ?? "Perícia"),
      attribute: official?.attribute ?? (ATTRIBUTE_KEYS.includes(skill.attribute as AttributeKey) ? skill.attribute as AttributeKey : "INT"),
      base: official?.base ?? numberOr(skill.base, 0),
      points: numberOr(skill.points, 0),
      bonus: numberOr(skill.bonus, 0),
      group: official?.group ?? String(skill.group ?? "Ofício"),
      kind,
      ...(kind === "craft" ? { attackMode: skill.attackMode === "automatic" ? "automatic" as const : "normal" as const, notes: String(skill.notes ?? "") } : {}),
    };
  });
  return {
    ...base,
    ...raw,
    schemaVersion: 1,
    sheetId: typeof raw.sheetId === "string" && raw.sheetId ? raw.sheetId : crypto.randomUUID(),
    ownerTokenId: typeof raw.ownerTokenId === "string" ? raw.ownerTokenId : "",
    name: String(raw.name ?? fallbackName),
    size: raw.size === "pequeno" || raw.size === "medio" || raw.size === "grande" ? raw.size : null,
    attributes: Object.fromEntries(ATTRIBUTE_KEYS.map((key) => [key, nullableNumber((attrs as Record<string, unknown>)[key])])) as Record<AttributeKey, number | null>,
    skills: normalizedSkills.length ? normalizedSkills : base.skills,
    marks: { ...base.marks, ...(raw.marks ?? {}) },
    armorProficiencies: { ...base.armorProficiencies, ...(raw.armorProficiencies ?? {}) },
    shieldProficiencies: { ...base.shieldProficiencies, ...(raw.shieldProficiencies ?? {}) },
    faith: { ...base.faith, ...(raw.faith ?? {}) },
    encarnado: { ...base.encarnado, ...(raw.encarnado ?? {}) },
    mount: { ...base.mount, ...(raw.mount ?? {}) },
    origin: { ...base.origin, ...(raw.origin ?? {}) },
    items: Array.isArray(raw.items) ? raw.items : [],
    weapons: Array.isArray(raw.weapons) ? raw.weapons : [],
    scars: Array.isArray(raw.scars) ? raw.scars : [],
    conditions: Array.isArray(raw.conditions) ? raw.conditions : [],
    feats: Array.isArray(raw.feats) ? raw.feats : [],
    spells: Array.isArray(raw.spells) ? raw.spells : [],
    rituals: Array.isArray(raw.rituals) ? raw.rituals : [],
    pacts: Array.isArray(raw.pacts) ? raw.pacts : [],
    miracles: Array.isArray(raw.miracles) ? raw.miracles : [],
  };
}

function numberOr(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}
function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function attributeBonus(value: number | null): number {
  if (value === null) return 0;
  if (value <= 10) return -15;
  if (value <= 20) return -10;
  if (value <= 30) return -8;
  if (value <= 40) return -5;
  if (value <= 50) return 0;
  if (value <= 60) return 5;
  if (value <= 70) return 8;
  if (value <= 80) return 12;
  if (value <= 90) return 16;
  return 20;
}

export function skillFinal(skill: Skill, attributes: Record<AttributeKey, number | null>): number {
  return Math.max(0, Math.min(100, Math.floor(skill.base + skill.points + skill.bonus + attributeBonus(attributes[skill.attribute]))));
}

export function skillPointCost(base: number, purchased: number): number {
  const points = Math.max(0, purchased);
  const roomTo50 = Math.max(0, 50 - base);
  return Math.min(points, roomTo50) + Math.max(0, points - roomTo50) * 2;
}

const DAMAGE_BANDS = [
  { min: 2, max: 64, value: "-2" },
  { min: 65, max: 74, value: "-1d4" },
  { min: 75, max: 84, value: "-1" },
  { min: 85, max: 104, value: "-1d2" },
  { min: 105, max: 124, value: "+0" },
  { min: 125, max: 144, value: "+1" },
  { min: 145, max: 164, value: "+1d4" },
  { min: 165, max: 182, value: "+1d6" },
  { min: 183, max: 200, value: "+1d8" },
];

export type DerivedValues = { initiative: number | null; defenseBase: number | null; hpMax: number | null; movement: number | null; damageBonus: string | null; strengthSize: number | null };
export function derivedValues(sheet: CharacterSheet): DerivedValues {
  const { FOR, DES, CON, TAM, INT } = sheet.attributes;
  const initiative = DES === null || INT === null ? null : Math.floor((DES + INT) / 2);
  const defenseBase = DES === null ? null : Math.floor(DES / 20);
  const divisor = sheet.size === "pequeno" ? 12 : sheet.size === "grande" ? 8 : sheet.size === "medio" ? 10 : null;
  const hpMax = CON === null || TAM === null || divisor === null ? null : (CON + TAM) / divisor + sheet.bonusHP;
  const movementBase = sheet.size === "pequeno" ? 7.5 : sheet.size === "grande" ? 10.5 : sheet.size === "medio" ? 9 : null;
  const movementBonus = DES === null ? null : DES <= 20 ? -1.5 : DES <= 40 ? 0 : DES <= 60 ? 1.5 : DES <= 80 ? 3 : 4.5;
  const movement = movementBonus === null || movementBase === null ? null : Math.max(0, movementBase + movementBonus);
  const strengthSize = FOR === null || TAM === null ? null : FOR + TAM;
  let damageBonus: string | null = null;
  if (strengthSize !== null && sheet.size !== null) {
    let index = DAMAGE_BANDS.findIndex((band) => strengthSize >= band.min && strengthSize <= band.max);
    if (index < 0) index = strengthSize < 2 ? 0 : DAMAGE_BANDS.length - 1;
    if (sheet.size === "pequeno") index = Math.max(0, index - 1);
    if (sheet.size === "grande") index = Math.min(DAMAGE_BANDS.length - 1, index + 1);
    damageBonus = DAMAGE_BANDS[index].value;
  }
  return { initiative, defenseBase, hpMax, movement, damageBonus, strengthSize };
}

export function newInventoryEntry(input: Partial<InventoryEntry> & Pick<InventoryEntry, "name">): InventoryEntry {
  return { id: crypto.randomUUID(), category: "Geral", quantity: 1, price: "—", weight: "—", notes: "", equipped: false, ...input };
}
