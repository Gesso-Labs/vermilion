import Image from "next/image";

export function SceneLayer() {
  return (
    <section className="layer scene" aria-label="From the hive">
      <div className="frame">
        <Image
          className="plate"
          src="/images/scene-plate.webp"
          width={2048}
          height={1376}
          alt="Dark terracotta kitchen at dusk with a round wooden pedestal lit by a beam of light"
          unoptimized
          draggable={false}
        />
      </div>
      <div className="cta">
        <h2>
          FROM THE HIVE,
          <br />
          STRAIGHT TO YOU.
        </h2>
        <a className="btn" href="#home" data-go={0}>
          Discover
        </a>
      </div>
    </section>
  );
}
