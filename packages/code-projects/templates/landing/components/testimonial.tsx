import { site } from "@/lib/site";

export function Testimonial() {
  return (
    <section aria-labelledby="testimonial-title" className="py-24">
      <h2 id="testimonial-title" className="sr-only">
        What customers say
      </h2>
      <figure className="mx-auto max-w-3xl px-6 text-center">
        <svg aria-hidden="true" viewBox="0 0 32 24" className="mx-auto h-6 w-8 text-zinc-300" fill="currentColor">
          <path d="M0 24V14.4C0 6.4 4.27 1.6 12.8 0l1.6 3.2C9.6 4.8 7.2 7.47 7.2 11.2H12.8V24H0Zm17.6 0V14.4C17.6 6.4 21.87 1.6 30.4 0L32 3.2c-4.8 1.6-7.2 4.27-7.2 8H30.4V24H17.6Z" />
        </svg>
        <blockquote className="mt-8 text-2xl leading-snug font-medium tracking-tight text-balance sm:text-3xl">
          <p>
            &ldquo;We replaced four tools with {site.name}. Planning is calmer, launches are faster, and the whole team finally works from
            the same page.&rdquo;
          </p>
        </blockquote>
        <figcaption className="mt-10 flex items-center justify-center gap-4">
          <span
            aria-hidden="true"
            className="grid size-11 place-items-center rounded-full bg-linear-to-br from-zinc-200 to-zinc-400 text-sm font-semibold text-zinc-800"
          >
            MC
          </span>
          <span className="text-left text-sm">
            <span className="block font-semibold text-zinc-900">Maya Chen</span>
            <span className="block text-zinc-500">Head of Product, Northwind</span>
          </span>
        </figcaption>
      </figure>
    </section>
  );
}
