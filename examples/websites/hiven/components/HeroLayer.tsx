import Image from "next/image";

export function HeroLayer() {
  return (
    <section className="layer hero" aria-label="HIVEN raw honey">
      <div className="frame">
        <Image
          className="plate"
          src="/images/hero-plate.webp"
          width={2048}
          height={1376}
          alt="Still, pale lake under a warm morning haze with a dark basalt rock at its centre"
          priority
          unoptimized
          draggable={false}
        />
        <video
          src="/videos/hero-water.mp4"
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          tabIndex={-1}
          data-vid="a"
        />
        <video
          src="/videos/hero-water.mp4"
          muted
          playsInline
          preload="auto"
          aria-hidden="true"
          tabIndex={-1}
          data-vid="b"
        />
      </div>
      <h1 className="mark">HIVEN</h1>
    </section>
  );
}
