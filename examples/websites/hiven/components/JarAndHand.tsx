/* eslint-disable @next/next/no-img-element -- the engine swaps in a cleaned canvas blob and drives the transform every frame */
export function JarAndHand() {
  return (
    <>
      <img
        className="jar"
        src="/images/jar-cutout.webp"
        alt="A jar of HIVEN raw honey with a light wooden lid"
        draggable={false}
        decoding="async"
      />
      <img className="hand" src="/images/hand-cutout.webp" alt="" aria-hidden="true" draggable={false} decoding="async" />
    </>
  );
}
