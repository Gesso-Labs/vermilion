import { SheetCrop, type Quadrant, type Sheet } from "./SheetCrop";

const INGREDIENTS: { name: string; line: string; sheet: Sheet; quadrant: Quadrant }[] = [
  { name: "Wild Acacia", line: "Floral & light", sheet: 1, quadrant: "tl" },
  { name: "Lavender", line: "Calms and soothes", sheet: 1, quadrant: "tr" },
  { name: "Honeycomb", line: "Seals in the flavor", sheet: 1, quadrant: "bl" },
  { name: "Bee Pollen", line: "Protein & Zinc", sheet: 1, quadrant: "br" },
  { name: "Bee Resin", line: "Supports your defences", sheet: 2, quadrant: "tl" },
];

export function IngredientsLayer() {
  return (
    <section className="layer ingr" aria-label="Ingredients">
      {INGREDIENTS.map(({ name, line, sheet, quadrant }) => (
        <div className="chip" key={name}>
          <div className="in-w">
            <div className="circ">
              <SheetCrop sheet={sheet} quadrant={quadrant} />
            </div>
            <h3 className="cn">{name}</h3>
            <p className="cs">{line}</p>
          </div>
        </div>
      ))}
    </section>
  );
}
