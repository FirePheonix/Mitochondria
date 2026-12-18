import { ArrowLeft, Server, Wifi } from "lucide-react";
import { useState, type FormEvent } from "react";
import { app as appApi } from "../lib/api";
import { useStore } from "../lib/store";
import { navigate } from "../lib/router";
import { Button, Field, Input } from "../components/ui";
import { DotField } from "../components/DotField";

export const Mark = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 32 32" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M9 11h14M9 16h14M9 21h14M13 7v18M19 7v18" /></svg>
);

export function Onboarding() {
  const { app, setApp, toast, fail, refresh } = useStore();
  const [step, setStep] = useState<"choose" | "join">("choose");
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ address: "", code: "", name: "" });

  const host = async () => {
    setBusy(true);
    try {
      setApp(await appApi.host(null));
      navigate("settings", "network");
      toast("Your Mitochondria network is running. Add your other devices.");
      void refresh();
    } catch (e) { fail(e); setBusy(false); }
  };
  const join = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      setApp(await appApi.join(f.address, f.code, f.name || null));
      navigate("home");
      toast("Joined. This computer is now sharing with your network.");
      void refresh();
    } catch (err) { fail(err); setBusy(false); }
  };

  return (
    <div className="drag relative isolate flex h-full items-center justify-center overflow-auto g-canvas p-6">
      <DotField variant="full" className="inset-0 h-full w-full" />
      <div className="no-drag w-full max-w-[640px]">
        <div className="mb-6 flex items-center gap-2"><Mark /><span className="text-xl font-semibold">mito</span></div>
        {step === "choose" ? (
          <>
            <h1 className="g-title text-2xl font-semibold">Your devices, working as one computer</h1>
            <p className="mt-2 max-w-[520px] text-muted">Agents and jobs run wherever there is room, and you choose how much of this machine to share.</p>
            <div className="mt-8 grid gap-3 sm:grid-cols-2">
              <button type="button" disabled={busy} onClick={host} className="rounded-xl border border-line-strong g-tile p-4 text-left hover:border-ink disabled:opacity-50">
                <Server size={18} className="mb-3" /><h3 className="text-base font-semibold">Start a network here</h3>
                <p className="mt-1 text-muted">This computer keeps track of your devices and jobs. Pick the machine that is on the most, like your desktop.</p>
              </button>
              <button type="button" onClick={() => setStep("join")} className="rounded-xl border border-line-strong g-tile p-4 text-left hover:border-ink">
                <Wifi size={18} className="mb-3" /><h3 className="text-base font-semibold">Join a network</h3>
                <p className="mt-1 text-muted">Mitochondria is already running on another computer? Get a code there under Add a device and enter it here.</p>
              </button>
            </div>
          </>
        ) : (
          <form onSubmit={join} className="space-y-4">
            <button type="button" onClick={() => setStep("choose")} className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft size={13} />Back</button>
            <h1 className="g-title text-2xl font-semibold">Join a network</h1>
            <p className="text-muted">On the computer running Mitochondria, open Settings, then Network, choose Mitochondria app (laptop or phone) under Add a device, and enter what it shows.</p>
            <Field label="Address" hint="Leave empty to search this Wi-Fi."><Input value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} placeholder="192.168.1.20:7070" autoComplete="off" spellCheck={false} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Code"><Input required value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="123 456" inputMode="numeric" autoComplete="off" className="font-mono tracking-widest" /></Field>
              <Field label="Name for this computer"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={app?.machine?.hostname ?? ""} autoComplete="off" /></Field>
            </div>
            <Button variant="primary" size="lg" type="submit" disabled={busy}>{busy ? (f.address.trim() ? "Joining" : "Searching this Wi-Fi") : "Join network"}</Button>
          </form>
        )}
      </div>
    </div>
  );
}
