import Bento from "@/components/Bento";
import FinalCta from "@/components/FinalCta";
import Footer from "@/components/Footer";
import Header from "@/components/Header";
import Hero from "@/components/Hero";
import MadeWith from "@/components/MadeWith";
import OpenSource from "@/components/OpenSource";
import Steps from "@/components/Steps";

export default function Home() {
  return (
    <>
      <Header />
      <main>
        <Hero />
        <Steps />
        <Bento />
        <MadeWith />
        <OpenSource />
        <FinalCta />
      </main>
      <Footer />
    </>
  );
}
