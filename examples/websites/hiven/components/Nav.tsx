const LINKS: { label: string; scene: number }[] = [
  { label: "Home", scene: 0 },
  { label: "Products", scene: 1 },
  { label: "About", scene: 2 },
  { label: "Reviews", scene: 2 },
  { label: "Contact", scene: 3 },
];

export function Nav() {
  return (
    <header>
      <nav className="nav" aria-label="Main">
        {LINKS.map(({ label, scene }) => (
          <a key={label} href={`#${label.toLowerCase()}`} data-go={scene}>
            {label}
          </a>
        ))}
      </nav>
    </header>
  );
}
