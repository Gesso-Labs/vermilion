import { BerryPhoto } from "./Photo";

export default function OrderCta() {
  return (
    <>
      <section id="order" className="relative overflow-hidden bg-deep px-[6vw] py-28 text-center text-white md:py-40">
        <BerryPhoto position="25% 30%" className="absolute -left-6 top-10 w-24 md:left-[8%] md:w-40" />
        <BerryPhoto position="75% 70%" className="absolute -right-4 bottom-10 w-24 md:right-[10%] md:w-36" />
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#ffc9d4]">12 bottles · free chilled delivery</p>
        <h2 className="relative mt-6 font-display text-[clamp(3.5rem,12vw,11rem)] uppercase leading-[0.9]">
          Order your<br />first case
        </h2>
        <a href="#order" className="relative mt-12 inline-block rounded-full bg-berry px-10 py-5 text-lg font-bold shadow-xl shadow-berry/40 transition hover:scale-105 hover:bg-[#ff3d68] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
          Start my case — $48
        </a>
        <p className="relative mt-5 text-sm text-white/60">Skip, swap or cancel any time.</p>
      </section>
      <footer className="flex flex-col items-center justify-between gap-4 bg-deep px-[6vw] pb-10 pt-6 text-sm text-white/60 sm:flex-row">
        <span className="font-display text-2xl tracking-wide text-white">BLENDY</span>
        <nav className="flex gap-6">
          <a href="#flavours" className="hover:text-white">Flavours</a>
          <a href="#why" className="hover:text-white">Why Blendy</a>
          <a href="#order" className="hover:text-white">Order</a>
        </nav>
        <span>© 2026 Blendy Cold Press</span>
      </footer>
    </>
  );
}
