import { SheetCrop, type Quadrant, type Sheet } from "./SheetCrop";

const BENEFITS: { title: string; body: string; sheet: Sheet; quadrant: Quadrant }[] = [
  {
    title: "Clean Energy",
    body: "Natural sugars give steady energy that lasts all through the day.",
    sheet: 2,
    quadrant: "tr",
  },
  {
    title: "Soothes Throat",
    body: "One warm spoonful coats and calms a dry, tired throat.",
    sheet: 2,
    quadrant: "bl",
  },
  {
    title: "Raw & Unfiltered",
    body: "Never heated or filtered, so each enzyme and pollen grain is kept.",
    sheet: 2,
    quadrant: "br",
  },
];

export function BenefitsLayer() {
  return (
    <section className="layer bene" aria-label="Benefits">
      <div className="rows">
        {BENEFITS.map(({ title, body, sheet, quadrant }) => (
          <div className="row" key={title}>
            <div className="thumb">
              <SheetCrop sheet={sheet} quadrant={quadrant} />
            </div>
            <div>
              <h3>{title}</h3>
              <p>{body}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
