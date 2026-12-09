import Image from "next/image";

export const photos = {
  hero: { src: "/images/hero-smoothie.avif", alt: "A glass of pink strawberry smoothie with a reusable straw" },
  strawberry: { src: "/images/flavour-strawberry.avif", alt: "Strawberry smoothie in a glass, garnished with a strawberry slice" },
  mango: { src: "/images/flavour-mango.avif", alt: "Bright orange mango smoothie in a glass" },
  matcha: { src: "/images/flavour-matcha.avif", alt: "Green matcha drink in a glass against a floral background" },
} as const;

export function ArchPhoto({
  photo,
  className = "",
  priority = false,
}: {
  photo: { src: string; alt: string };
  className?: string;
  priority?: boolean;
}) {
  return (
    <div className={`relative aspect-[2/3] overflow-hidden rounded-t-full rounded-b-[2rem] ring-4 ring-white/70 ${className}`}>
      <Image
        src={photo.src}
        alt={photo.alt}
        fill
        priority={priority}
        sizes="(min-width: 768px) 40vw, 80vw"
        className="object-cover"
      />
    </div>
  );
}

export function BerryPhoto({ className = "", position = "50% 50%" }: { className?: string; position?: string }) {
  return (
    <div className={`relative aspect-square overflow-hidden rounded-full ring-2 ring-white/80 ${className}`}>
      <Image
        src="/images/strawberries.avif"
        alt=""
        fill
        sizes="150px"
        className="scale-[1.8] object-cover"
        style={{ objectPosition: position }}
      />
    </div>
  );
}
