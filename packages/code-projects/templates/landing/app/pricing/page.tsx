import type { Metadata } from "next";
import { Faq } from "@/components/faq";
import { PricingPlans } from "@/components/pricing";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { CheckIcon } from "@/components/icons";

export const metadata: Metadata = {
  title: "Pricing",
  description: "Simple plans for individuals, growing teams and companies. Start free and upgrade when you need to.",
};

const included = [
  "Unlimited viewers and guests",
  "Real-time collaboration",
  "Version history",
  "Export to every common format",
  "Two-factor authentication",
  "99.9% uptime commitment",
];

export default function PricingPage() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <section aria-labelledby="pricing-title" className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[480px] bg-[radial-gradient(60%_70%_at_50%_0%,var(--color-zinc-100),transparent)]"
          />
          <div className="mx-auto max-w-6xl px-6 pt-20 pb-16 text-center sm:pt-28">
            <p className="text-sm font-medium text-zinc-500">Pricing</p>
            <h1 id="pricing-title" className="mx-auto mt-3 max-w-3xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
              Pricing that grows with you
            </h1>
            <p className="mx-auto mt-6 max-w-2xl text-lg leading-8 text-pretty text-zinc-600">
              Start free, invite your team when you are ready, and only pay for the people who build with you.
            </p>
          </div>
          <div className="mx-auto max-w-6xl px-6 pb-20">
            <PricingPlans headingLevel="h2" />
          </div>
        </section>

        <section aria-labelledby="included-title" className="border-t border-zinc-200 bg-zinc-50/60 py-20">
          <div className="mx-auto max-w-6xl px-6">
            <h2 id="included-title" className="text-2xl font-semibold tracking-tight">
              Every plan includes
            </h2>
            <ul className="mt-8 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
              {included.map((item) => (
                <li key={item} className="flex items-start gap-3 text-zinc-700">
                  <CheckIcon className="mt-0.5 size-5 shrink-0 text-zinc-900" />
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <Faq />
      </main>
      <SiteFooter />
    </>
  );
}
