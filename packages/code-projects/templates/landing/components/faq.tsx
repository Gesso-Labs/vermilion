import { PlusIcon } from "@/components/icons";
import { site } from "@/lib/site";

const questions = [
  {
    question: "Is there really a free plan?",
    answer: "Yes. Starter is free forever for up to three projects. Upgrade only when you need more room or more people.",
  },
  {
    question: "Can I change plans later?",
    answer: "Any time. Upgrades take effect right away, and downgrades apply at the end of your billing period.",
  },
  {
    question: "How does the free trial work?",
    answer: "Pro comes with a 14-day trial with every feature unlocked. No credit card is needed to start.",
  },
  {
    question: "Where is my data stored?",
    answer: "Your data is encrypted at rest and in transit, and you can export everything whenever you like.",
  },
  {
    question: "Do you offer discounts for nonprofits and education?",
    answer: "We do: nonprofits, schools and students get 50% off any paid plan. Write to us to set it up.",
  },
];

export function Faq() {
  return (
    <section id="faq" aria-labelledby="faq-title" className="scroll-mt-16 border-t border-zinc-200 py-24">
      <div className="mx-auto grid max-w-6xl gap-12 px-6 lg:grid-cols-[1fr_2fr]">
        <div>
          <h2 id="faq-title" className="text-3xl font-semibold tracking-tight text-balance">
            Frequently asked questions
          </h2>
          <p className="mt-4 leading-7 text-zinc-600">
            Can&apos;t find what you&apos;re looking for?{" "}
            <a href={`mailto:${site.email}`} className="font-medium text-zinc-900 underline underline-offset-4 hover:text-zinc-600">
              Write to us
            </a>
            .
          </p>
        </div>
        <div className="divide-y divide-zinc-200 border-y border-zinc-200">
          {questions.map((item) => (
            <details key={item.question} className="group py-5">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-6 rounded-md font-medium [&::-webkit-details-marker]:hidden">
                {item.question}
                <PlusIcon className="size-5 shrink-0 text-zinc-500 transition-transform duration-200 group-open:rotate-45 motion-reduce:transition-none" />
              </summary>
              <p className="mt-3 pr-10 leading-7 text-zinc-600">{item.answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
