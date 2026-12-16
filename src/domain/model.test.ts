import { describe, expect, it } from "vitest";
import { createItemInstance } from "./model";

describe("item bank compatibility", () => {
  it("imports the bank item fields and converts its rich description to plain text", () => {
    const item = createItemInstance({
      id: "kit-medico",
      nome: "Kit médico",
      descricao: "<p>Recupera <b>2d6 PV</b>.</p><p>Uso único &amp; descartável.</p>",
      img: "https://example.com/kit.png",
      width: 2,
      height: 3,
      qtd: 2,
      allowRotation: false
    }, "backpack-instance");

    expect(item).toMatchObject({
      sourceItemId: "kit-medico",
      name: "Kit médico",
      description: "Recupera 2d6 PV.\nUso único & descartável.",
      imageUrl: "https://example.com/kit.png",
      width: 2,
      height: 3,
      quantity: 2,
      allowRotation: false
    });
  });

  it("keeps ordinary plain-text descriptions intact", () => {
    const item = createItemInstance({ nome: "Arma", descricao: "Dano: 1d8 < 10 metros" }, "weapon");
    expect(item.description).toBe("Dano: 1d8 < 10 metros");
  });
});
