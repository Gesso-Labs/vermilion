/**
 * The app's data: seed JSON in `lib/data/*.json`, checked once and exposed through typed accessors. There is no
 * backend; what the user changes in the browser lives in `lib/store.ts`.
 */
import activityJson from "./data/activity.json";
import customersJson from "./data/customers.json";
import ordersJson from "./data/orders.json";
import revenueJson from "./data/revenue.json";

export const PLANS = ["Starter", "Growth", "Scale"] as const;
export const CUSTOMER_STATUSES = ["active", "trial", "churned"] as const;
export const ORDER_STATUSES = ["paid", "pending", "refunded", "failed"] as const;
export const ACTIVITY_TYPES = ["signup", "upgrade", "order", "payment_failed", "churn"] as const;

export type Plan = (typeof PLANS)[number];
export type CustomerStatus = (typeof CUSTOMER_STATUSES)[number];
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export type ActivityType = (typeof ACTIVITY_TYPES)[number];

export interface Customer {
  id: string;
  name: string;
  email: string;
  company: string;
  plan: Plan;
  status: CustomerStatus;
  /** Monthly recurring revenue in USD (0 while on trial or after churning). */
  mrr: number;
  country: string;
  /** ISO date, e.g. "2026-03-14". */
  joinedAt: string;
}

export interface Order {
  id: string;
  customerId: string;
  date: string;
  amount: number;
  status: OrderStatus;
  items: number;
  description: string;
}

export interface MonthRevenue {
  /** "2026-04" */
  month: string;
  revenue: number;
  orders: number;
}

export interface Activity {
  id: string;
  type: ActivityType;
  customerId: string;
  orderId: string | null;
  /** ISO timestamp. */
  at: string;
  text: string;
}

function oneOf<T extends string>(values: readonly T[], value: string, what: string): T {
  const found = values.find((v) => v === value);
  if (!found) throw new Error(`Unknown ${what} "${value}" in lib/data: expected one of ${values.join(", ")}.`);
  return found;
}

const customers: Customer[] = customersJson.map((c) => ({
  ...c,
  plan: oneOf(PLANS, c.plan, "plan"),
  status: oneOf(CUSTOMER_STATUSES, c.status, "customer status"),
}));
const orders: Order[] = ordersJson.map((o) => ({ ...o, status: oneOf(ORDER_STATUSES, o.status, "order status") }));
const revenue: MonthRevenue[] = revenueJson;
const activity: Activity[] = activityJson.map((a) => ({ ...a, type: oneOf(ACTIVITY_TYPES, a.type, "activity type") }));

export const getCustomers = (): Customer[] => customers;
export const getCustomer = (id: string): Customer | undefined => customers.find((c) => c.id === id);
export const getOrders = (): Order[] => orders;
export const getOrdersOf = (customerId: string): Order[] => orders.filter((o) => o.customerId === customerId);
export const getRevenue = (): MonthRevenue[] => revenue;
export const getActivity = (limit?: number): Activity[] => (limit === undefined ? activity : activity.slice(0, limit));
export const getActivityOf = (customerId: string): Activity[] => activity.filter((a) => a.customerId === customerId);

export interface Kpi {
  label: string;
  value: number;
  format: "currency" | "number";
  /** Change against the previous period, as a fraction (0.12 = +12%); null when there is nothing to compare. */
  change: number | null;
  hint: string;
}

const change = (now: number, before: number | undefined) => (before ? (now - before) / before : null);

/** The overview's headline numbers, from the last two months of the revenue series and the customer list. */
export function getKpis(): Kpi[] {
  const last = revenue.at(-1);
  const previous = revenue.at(-2);
  const active = customers.filter((c) => c.status === "active");
  const mrr = active.reduce((sum, c) => sum + c.mrr, 0);
  const revenueNow = last?.revenue ?? 0;
  const ordersNow = last?.orders ?? 0;
  const aov = ordersNow ? revenueNow / ordersNow : 0;
  const aovBefore = previous?.orders ? previous.revenue / previous.orders : undefined;
  return [
    { label: "Revenue", value: revenueNow, format: "currency", change: change(revenueNow, previous?.revenue), hint: "this month" },
    { label: "Recurring revenue", value: mrr, format: "currency", change: null, hint: `${active.length} paying customers` },
    { label: "Orders", value: ordersNow, format: "number", change: change(ordersNow, previous?.orders), hint: "this month" },
    { label: "Average order", value: aov, format: "currency", change: change(aov, aovBefore), hint: "revenue per order" },
  ];
}
