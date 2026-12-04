"use client";

import { type FormEvent, type ReactNode, useCallback, useState } from "react";
import { Toast } from "@/components/toast";
import { pipelineStore, type Settings, settingsStore, useStore } from "@/lib/store";

const input =
  "h-9 w-full rounded-lg border border-zinc-200 bg-white px-3 text-sm focus:border-zinc-400 focus:outline-none aria-[invalid=true]:border-red-400";

function Section({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <section className="grid gap-6 border-b border-zinc-100 px-5 py-6 last:border-0 md:grid-cols-3">
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-zinc-500">{description}</p>
      </div>
      <div className="space-y-4 md:col-span-2">{children}</div>
    </section>
  );
}

function Field({ id, label, error, children }: { id: string; label: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-sm font-medium text-zinc-700">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="mt-1.5 text-xs text-red-600">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Toggle({ id, label, hint, checked, onChange }: { id: string; label: string; hint: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <label htmlFor={id} className="text-sm font-medium text-zinc-700">
          {label}
        </label>
        <p className="text-xs text-zinc-500">{hint}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? "bg-zinc-900" : "bg-zinc-200"}`}
      >
        <span
          aria-hidden="true"
          className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-5.5" : "translate-x-0.5"}`}
        />
      </button>
    </div>
  );
}

/** Settings saved in this browser (localStorage). The profile shows in the sidebar and the user menu and signs notes. */
export function SettingsForm() {
  const saved = useStore(settingsStore);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [errors, setErrors] = useState<Partial<Record<keyof Settings, string>>>({});
  const [toast, setToast] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const hideToast = useCallback(() => setToast(null), []);
  const value = draft ?? saved;

  function update<K extends keyof Settings>(key: K, next: Settings[K]) {
    setDraft({ ...value, [key]: next });
    setErrors((e) => ({ ...e, [key]: undefined }));
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found: Partial<Record<keyof Settings, string>> = {};
    if (!value.name.trim()) found.name = "Enter your name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email.trim())) found.email = "Enter a valid email address.";
    setErrors(found);
    if (Object.keys(found).length) return;
    settingsStore.set({ ...value, name: value.name.trim(), email: value.email.trim(), role: value.role.trim() });
    setDraft(null);
    setToast("Settings saved");
  }

  return (
    <>
      <form onSubmit={save} noValidate className="rounded-xl border border-zinc-200 bg-white shadow-xs">
        <Section title="Profile" description="How you appear across the app and on the notes you add.">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="name" label="Full name" error={errors.name}>
              <input
                id="name"
                className={input}
                value={value.name}
                autoComplete="name"
                aria-invalid={errors.name ? true : undefined}
                aria-describedby={errors.name ? "name-error" : undefined}
                onChange={(e) => update("name", e.target.value)}
              />
            </Field>
            <Field id="role" label="Role">
              <input id="role" className={input} value={value.role} onChange={(e) => update("role", e.target.value)} />
            </Field>
          </div>
          <Field id="email" label="Email" error={errors.email}>
            <input
              id="email"
              type="email"
              className={input}
              value={value.email}
              autoComplete="email"
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? "email-error" : undefined}
              onChange={(e) => update("email", e.target.value)}
            />
          </Field>
        </Section>

        <Section title="Board" description="How the pipeline board looks.">
          <Toggle
            id="show-won"
            label="Show won deals"
            hint="Keep the Won column on the board."
            checked={value.showWon}
            onChange={(v) => update("showWon", v)}
          />
          <Toggle
            id="compact-cards"
            label="Compact cards"
            hint="Smaller deal cards, to see more at once."
            checked={value.compactCards}
            onChange={(v) => update("compactCards", v)}
          />
        </Section>

        <div className="flex items-center justify-end gap-2 border-t border-zinc-100 bg-zinc-50/60 px-5 py-4">
          <button
            type="button"
            disabled={!draft}
            onClick={() => {
              setDraft(null);
              setErrors({});
            }}
            className="inline-flex h-9 items-center rounded-lg px-3.5 text-sm font-medium text-zinc-600 hover:bg-zinc-100 disabled:opacity-40"
          >
            Discard changes
          </button>
          <button
            type="submit"
            disabled={!draft}
            className="inline-flex h-9 items-center rounded-lg bg-zinc-900 px-4 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-40"
          >
            Save changes
          </button>
        </div>
      </form>
      <section className="mt-6 flex flex-col gap-4 rounded-xl border border-red-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-sm font-semibold">Reset the pipeline</h2>
          <p className="mt-1 text-sm text-zinc-500">Put every deal back in its original stage and delete the notes you added.</p>
        </div>
        {confirming ? (
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="inline-flex h-9 items-center rounded-lg px-3.5 text-sm font-medium text-zinc-600 hover:bg-zinc-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                pipelineStore.reset();
                setConfirming(false);
                setToast("Pipeline reset");
              }}
              className="inline-flex h-9 items-center rounded-lg bg-red-600 px-3.5 text-sm font-medium text-white hover:bg-red-700"
            >
              Yes, reset
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="inline-flex h-9 shrink-0 items-center rounded-lg border border-red-200 px-3.5 text-sm font-medium text-red-700 hover:bg-red-50"
          >
            Reset pipeline
          </button>
        )}
      </section>
      <Toast message={toast} onDone={hideToast} />
    </>
  );
}
