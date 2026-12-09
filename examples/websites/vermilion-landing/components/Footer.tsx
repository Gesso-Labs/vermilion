import Logo from "./Logo";

export default function Footer() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-[1200px] flex-col gap-6 px-6 py-10 text-sm text-mute sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <span className="text-white"><Logo /></span>
          <span>MIT licensed</span>
        </div>
        <nav aria-label="Footer" className="flex gap-6">
          <a href="https://github.com/vermilion-studio/vermilion" className="hover:text-white">GitHub</a>
          <a href="https://github.com/vermilion-studio/vermilion/issues" className="hover:text-white">Issues</a>
          <a href="#top" className="hover:text-white">Back to top</a>
        </nav>
      </div>
    </footer>
  );
}
