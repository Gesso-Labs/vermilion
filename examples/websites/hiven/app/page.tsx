import { BenefitsLayer } from "@/components/BenefitsLayer";
import { HeroLayer } from "@/components/HeroLayer";
import { HivenStage } from "@/components/HivenStage";
import { IngredientsLayer } from "@/components/IngredientsLayer";
import { JarAndHand } from "@/components/JarAndHand";
import { Nav } from "@/components/Nav";
import { SceneLayer } from "@/components/SceneLayer";

export default function Home() {
  return (
    <HivenStage>
      <Nav />
      <main className="stage">
        <HeroLayer />
        <IngredientsLayer />
        <BenefitsLayer />
        <SceneLayer />
        <JarAndHand />
      </main>
    </HivenStage>
  );
}
