import { FleetSection, IsoBand } from "@/components/iso/sections";
import { AgentsSection } from "@/components/agents-section";
import { Anatomy } from "@/components/anatomy";
import { CastBand } from "@/components/cast";
import { RunsSection } from "@/components/runs-section";
import {
  DownloadSection,
  Developers,
  Faq,
  FinalCta,
  Footer,
  GetStarted,
  Header,
  Hero,
  LoomStage,
  Honest,
  How,
  PhoneSection,
  Product,
  SmallThings,
  Terminals,
} from "@/components/landing";

export default function Home() {
  return (
    <>
      <Header />
      <main className="frame">
        <Hero />
        <LoomStage />
        <FleetSection />
        <CastBand />
        <Anatomy />
        <AgentsSection />
        <RunsSection />
        <IsoBand />
        <How />
        <Product />
        <Terminals />
        <PhoneSection />
        <SmallThings />
        <Developers />
        <Honest />
        <GetStarted />
        <DownloadSection />
        <Faq />
        <FinalCta />
        <Footer />
      </main>
    </>
  );
}
