import { CheckIcon } from "@/components/icons";
import { site } from "@/lib/site";

interface Plan {
  name: string;
  price: string;
  period: string;
  description: string;
  features: string[];
  cta: string;
  featured?: boolean;
}

const plans: Plan[] = [
  {
    name: "Starter",
    price: "$0",
    period: "forever",
    description: "For individuals finding their rhythm.",
    features: ["Up to 3 projects", "Basic insights", "Community support"],
    cta: "Start for free",
  },
  {
    name: "Pro",
    price: "$19",
    period: "per user / month",
    description: "For growing teams that ship every week.",
    features: ["Unlimited projects", "Advanced insights", "All integrations", "Priority support"],
    cta: "Start a free trial",
    featured: true,
  },
  {
    name: "Team",
    price: "$49",
    period: "per user / month",
    description: "For companies with more people and more process.",
    features: ["Everything in Pro", "Single sign-on and roles", "Audit log", "A dedicated success manager"],
    cta: "Talk to us",
  },
];

/** The plan cards; `headingLevel` keeps the outline right on pages where they sit under an h1 or an h2. */
export function PricingPlans({ headingLevel = "h3" }: { headingLevel?: "h2" | "h3" }) {
  const Heading = headingLevel;
  return (
    <ul className="grid gap-6 lg:grid-cols-3">
      {plans.map((plan) => (
        <li
          key={plan.name}
          className={`relative flex flex-col rounded-2xl border p-8 ${
            plan.featured ? "border-zinc-900 bg-zinc-900 text-white shadow-2xl shadow-zinc-900/20" : "border-zinc-200 bg-white"
          }`}
        >
          <div className="flex items-center justify-between gap-4">
            <Heading className="text-lg font-semibold">{plan.name}</Heading>
            {plan.featured && (
              <span className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-white ring-1 ring-white/20">Most popular</span>
            )}
          </div>
          <p className={`mt-2 text-sm ${plan.featured ? "text-zinc-300" : "text-zinc-600"}`}>{plan.description}</p>
          <p className="mt-8 flex items-baseline gap-2">
            <span className="text-4xl font-semibold tracking-tight">{plan.price}</span>
            <span className={`text-sm ${plan.featured ? "text-zinc-400" : "text-zinc-500"}`}>{plan.period}</span>
          </p>
          <ul className={`mt-8 space-y-3 text-sm ${plan.featured ? "text-zinc-200" : "text-zinc-700"}`}>
            {plan.features.map((feature) => (
              <li key={feature} className="flex items-start gap-3">
                <CheckIcon className={`mt-0.5 size-4 shrink-0 ${plan.featured ? "text-white" : "text-zinc-900"}`} />
                {feature}
              </li>
            ))}
          </ul>
          <a
            href={`mailto:${site.email}?subject=${encodeURIComponent(`${site.name} ${plan.name}`)}`}
            className={`mt-10 inline-flex h-11 items-center justify-center rounded-full px-6 text-sm font-medium transition-colors ${
              plan.featured ? "bg-white text-zinc-900 hover:bg-zinc-200" : "bg-zinc-900 text-white hover:bg-zinc-700"
            }`}
          >
            {plan.cta}
            <span className="sr-only">: {plan.name} plan</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function Pricing() {
  return (
    <section id="pricing" aria-labelledby="pricing-title" className="scroll-mt-16 border-t border-zinc-200 bg-zinc-50/60 py-24">
      <div className="mx-auto max-w-6xl px-6">
        <div className="mx-auto max-w-2xl text-center">
          <p className="text-sm font-medium text-zinc-500">Pricing</p>
          <h2 id="pricing-title" className="mt-3 text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
            Simple, transparent pricing
          </h2>
          <p className="mt-4 text-lg leading-8 text-zinc-600">Start free. Upgrade when your team grows. Cancel anytime.</p>
        </div>
        <div className="mt-14">
          <PricingPlans />
        </div>
      </div>
    </section>
  );
}
