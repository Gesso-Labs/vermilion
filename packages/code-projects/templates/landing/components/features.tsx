import type { ReactNode } from "react";
import { BoltIcon, ChartIcon, LifeBuoyIcon, PlugIcon, ShieldIcon, UsersIcon } from "@/components/icons";

const features: { title: string; description: string; icon: ReactNode }[] = [
  {
    title: "Set up in minutes",
    description: "Start from a template or import what you already have. Your workspace is ready before your coffee is.",
    icon: <BoltIcon className="size-5" />,
  },
  {
    title: "Built for teams",
    description: "Comments, mentions and live presence keep everyone on the same page, wherever they work.",
    icon: <UsersIcon className="size-5" />,
  },
  {
    title: "Insights that matter",
    description: "Clear dashboards show what is moving and what is stuck, without a spreadsheet in sight.",
    icon: <ChartIcon className="size-5" />,
  },
  {
    title: "Secure by default",
    description: "Encryption at rest and in transit, single sign-on and fine-grained roles on every plan that needs them.",
    icon: <ShieldIcon className="size-5" />,
  },
  {
    title: "Works with your tools",
    description: "Connect the apps your team already uses and keep work flowing between them automatically.",
    icon: <PlugIcon className="size-5" />,
  },
  {
    title: "Help when you need it",
    description: "Real people answer within hours, and the guides cover everything from first steps to advanced setups.",
    icon: <LifeBuoyIcon className="size-5" />,
  },
];

export function Features() {
  return (
    <section id="features" aria-labelledby="features-title" className="scroll-mt-16 border-t border-zinc-200 bg-zinc-50/60 py-24">
      <div className="mx-auto max-w-6xl px-6">
        <div className="max-w-2xl">
          <p className="text-sm font-medium text-zinc-500">Features</p>
          <h2 id="features-title" className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Everything you need, nothing you don&apos;t
          </h2>
          <p className="mt-4 text-lg leading-8 text-zinc-600">
            Thoughtful tools that stay out of the way, so the work itself gets your attention.
          </p>
        </div>
        <ul className="mt-14 grid gap-px overflow-hidden rounded-2xl border border-zinc-200 bg-zinc-200 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => (
            <li key={feature.title} className="bg-white p-8">
              <span className="grid size-10 place-items-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-900">
                {feature.icon}
              </span>
              <h3 className="mt-6 font-semibold">{feature.title}</h3>
              <p className="mt-2 text-sm leading-6 text-zinc-600">{feature.description}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
