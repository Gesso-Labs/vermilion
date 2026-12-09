import Chevrons from "@/components/Chevrons";
import CopyCard from "@/components/CopyCard";
import DecoLines from "@/components/DecoLines";
import HintPanel from "@/components/HintPanel";
import KitTags from "@/components/KitTags";
import MonsHero from "@/components/MonsHero";
import SiteHeader from "@/components/SiteHeader";
import Wordmark from "@/components/Wordmark";

export default function Home() {
  return (
    <main>
      <MonsHero
        backdrop={
          <>
            <Chevrons />
            <Wordmark />
          </>
        }
        overlay={
          <>
            <DecoLines />
            <KitTags />
          </>
        }
        hud={
          <>
            <SiteHeader />
            <CopyCard />
            <HintPanel />
          </>
        }
      />
    </main>
  );
}
