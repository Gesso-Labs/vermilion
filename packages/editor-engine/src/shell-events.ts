/* Requests from the engine to the React shell (StudioApi.onOpenOnboarding / onOpenAgentSettings). */
import { createEmitter } from "./store";

/** Help › Run setup again. */
export const openOnboarding = createEmitter();
/** Help › Agent settings…, the agent panel's settings button and its "choose an agent" state. */
export const openAgentSettings = createEmitter();
