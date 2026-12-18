import { FleetSection, IsoBand } from "@/components/iso/sections";
import { AgentsSection } from "@/components/agents-section";
import { Anatomy } from "@/components/anatomy";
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
        <FleetSection />
        <Anatomy />
        <AgentsSection />
        <LoomStage />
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
