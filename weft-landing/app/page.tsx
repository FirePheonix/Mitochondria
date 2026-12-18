import {
  DownloadSection,
  Developers,
  Faq,
  FinalCta,
  Footer,
  GetStarted,
  Header,
  Hero,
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
