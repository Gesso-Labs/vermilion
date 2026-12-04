const name = "{{name}}";

export default function Home() {
  return (
    <main className="grid min-h-dvh place-items-center px-6">
      <div className="max-w-md text-center">
        <h1 className="text-3xl font-semibold tracking-tight text-balance">{name}</h1>
        <p className="mt-3 text-zinc-600">
          Start building in <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-sm">app/page.tsx</code>.
        </p>
      </div>
    </main>
  );
}
