// @ts-ignore — Vitest é instalado nas dependências de desenvolvimento.
import { describe, expect, it } from "vitest";
import { attributeBonus, createDefaultSheet, derivedValues, skillFinal, skillPointCost } from "./domain";
import { classifyAttack, classifySkillTest, rollDiceFormula } from "./dice";

describe("Manual Cicatrizes v0.9 — bônus de atributo", () => {
  it.each([[1,-15],[10,-15],[11,-10],[20,-10],[21,-8],[30,-8],[31,-5],[40,-5],[41,0],[50,0],[51,5],[60,5],[61,8],[70,8],[71,12],[80,12],[81,16],[90,16],[91,20],[100,20]] as const)("atributo %i concede %i", (value: number, expected: number) => {
    expect(attributeBonus(value)).toBe(expected);
  });
});

describe("Perícias", () => {
  it("soma base, pontos comprados, bônus e limita o resultado a 100", () => {
    const sheet = createDefaultSheet();
    sheet.attributes.INT = 91;
    const skill = sheet.skills.find((entry) => entry.id === "visao")!;
    expect(skillFinal(skill, sheet.attributes)).toBe(45);
    skill.points = 70;
    expect(skillFinal(skill, sheet.attributes)).toBe(100);
  });
  it("calcula custo progressivo acima de 50", () => {
    expect(skillPointCost(10, 40)).toBe(40);
    expect(skillPointCost(10, 45)).toBe(50);
    expect(skillPointCost(50, 5)).toBe(10);
  });
});

describe("Valores derivados", () => {
  it("calcula iniciativa, defesa, HP e movimento conforme o manual", () => {
    const sheet = createDefaultSheet();
    sheet.size = "medio";
    sheet.attributes = { FOR: 50, DES: 61, CON: 50, TAM: 50, "FÉ": 50, INT: 41, EDU: 50, CAR: 50 };
    const derived = derivedValues(sheet);
    expect(derived.initiative).toBe(51);
    expect(derived.defenseBase).toBe(3);
    expect(derived.hpMax).toBe(10);
    expect(derived.movement).toBe(12);
  });
  it("usa divisor de HP por porte", () => {
    const sheet = createDefaultSheet();
    sheet.attributes.CON = 40;
    sheet.attributes.TAM = 40;
    sheet.size = "grande";
    expect(derivedValues(sheet).hpMax).toBe(10);
    sheet.size = "pequeno";
    expect(derivedValues(sheet).hpMax).toBeCloseTo(6.6666667);
  });
  it("não inventa derivados quando faltam atributos", () => {
    const sheet = createDefaultSheet();
    expect(derivedValues(sheet).initiative).toBeNull();
    expect(derivedValues(sheet).hpMax).toBeNull();
    sheet.attributes.FOR = 40; sheet.attributes.TAM = 40;
    expect(derivedValues(sheet).damageBonus).toBeNull();
    expect(derivedValues(sheet).movement).toBeNull();
  });
});

describe("Rolagens d100", () => {
  it("classifica crítico, ótimo, sucesso e falha", () => {
    expect(classifySkillTest(5, 10)).toBe("CRÍTICO");
    expect(classifySkillTest(20, 50)).toBe("ÓTIMO");
    expect(classifySkillTest(35, 50)).toBe("SUCESSO");
    expect(classifySkillTest(51, 50)).toBe("FALHA");
    expect(classifyAttack(40, 80)).toBe("ÓTIMO");
  });
  it("roda fórmulas com modificadores e valida entrada", () => {
    const values = [0, 0.5, 0.99];
    let index = 0;
    const result = rollDiceFormula("3d6+2", () => values[index++]);
    expect(result.rolls).toEqual([1, 4, 6]);
    expect(result.total).toBe(13);
    expect(() => rollDiceFormula("1d0")).toThrow();
    expect(() => rollDiceFormula("2d6+3; alert(1)")).toThrow();
  });
});
