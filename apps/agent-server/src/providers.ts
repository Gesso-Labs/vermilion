/** The agents the server can run. Add an adapter here to support another agent. */
import type { AgentProvider } from "@design-studio/agent-core";
import { ompProvider } from "@design-studio/agent-omp";

export const providers: readonly AgentProvider[] = [ompProvider];
