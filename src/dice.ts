export type DiceResult = { formula: string; rolls: number[]; modifier: number; total: number };
export type RollOutcome = "CRÍTICO" | "ERRO CRÍTICO" | "ÓTIMO" | "SUCESSO" | "FALHA";

export function rollDiceFormula(formula: string, random: () => number = Math.random): DiceResult {
  const normalized = formula.replace(/\s+/g, "").toLowerCase();
  const match = normalized.match(/^(\d{1,3})d(\d{1,4})([+-]\d{1,5})?$/);
  if (!match) throw new Error("Use uma fórmula como 1d20, 2d6+3 ou 1d100.");
  const count = Number(match[1]);
  const sides = Number(match[2]);
  const modifier = Number(match[3] ?? 0);
  if (count < 1 || count > 100 || sides < 2 || sides > 10000 || Math.abs(modifier) > 10000) {
    throw new Error("A fórmula excede os limites permitidos (1–100 dados, 2–10.000 faces).");
  }
  const rolls = Array.from({ length: count }, () => Math.floor(random() * sides) + 1);
  return { formula: normalized, rolls, modifier, total: rolls.reduce((sum, value) => sum + value, modifier) };
}

export function classifySkillTest(roll: number, target: number): RollOutcome {
  const safeTarget = Math.max(0, Math.min(100, target));
  if (roll >= 1 && roll <= 5) return "CRÍTICO";
  if (roll <= safeTarget / 2) return "ÓTIMO";
  if (roll <= safeTarget) return "SUCESSO";
  return "FALHA";
}

export function classifyAttack(roll: number, chance: number): RollOutcome {
  const safeChance = Math.max(0, Math.min(100, chance));
  if (roll >= 1 && roll <= 5) return "CRÍTICO";
  if (roll >= 95 && roll <= 100) return "ERRO CRÍTICO";
  if (roll <= safeChance / 2) return "ÓTIMO";
  if (roll <= safeChance) return "SUCESSO";
  return "FALHA";
}
