import Reveal from "./Reveal";

export default function SectionHeading({ eyebrow, title, body }: { eyebrow: string; title: string; body?: string }) {
  return (
    <Reveal className="max-w-[720px]">
      <p className="flex items-center gap-2 text-xs font-medium uppercase tracking-[0.14em] text-mute">
        <span aria-hidden className="h-px w-6 bg-vermilion" />
        {eyebrow}
      </p>
      <h2 className="mt-5 text-4xl font-semibold leading-[1.02] tracking-[-0.04em] text-balance sm:text-5xl">{title}</h2>
      {body && <p className="mt-5 max-w-[560px] text-lg leading-7 text-mute text-pretty">{body}</p>}
    </Reveal>
  );
}
