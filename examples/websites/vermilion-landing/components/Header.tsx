import Logo from "./Logo";

const links = [
  { href: "#how", label: "How it works" },
  { href: "#features", label: "Features" },
  { href: "#made", label: "Examples" },
  { href: "#open-source", label: "Open source" },
];

export default function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-ink/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between px-6">
        <a href="#top" aria-label="Vermilion home">
          <Logo />
        </a>
        <nav aria-label="Primary" className="hidden items-center gap-8 md:flex">
          {links.map((l) => (
            <a key={l.href} href={l.href} className="text-sm text-mute transition-colors hover:text-white">
              {l.label}
            </a>
          ))}
        </nav>
        <a
          href="https://github.com/vermilion-studio/vermilion"
          className="rounded-full border border-line-strong px-4 py-2 text-sm font-medium transition-colors hover:bg-white/5"
        >
          GitHub
        </a>
      </div>
    </header>
  );
}
