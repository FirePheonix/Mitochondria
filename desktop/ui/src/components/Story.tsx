import { scene, sceneVideo, type Scene } from "../lib/anatomy";
import { DropoutArt } from "./iso/dropout";
import { FLEET_LOOP, FleetArt, STILL } from "./iso/fleet";
import { useClock } from "./iso/kit";
import { PatchArt } from "./iso/patch";

/* One of the stories: its recorded video when it has a link (streamed from
   there, never shipped in the app), otherwise the live isometric drawing. */
export function Story({ id, className = "" }: { id: Scene["id"]; className?: string }) {
  const s = scene(id);
  const video = sceneVideo(s);
  if (video) return <video src={video} className={`block w-full rounded-lg ${className}`} autoPlay loop muted playsInline aria-label={s.title} />;
  return <div className={`iso ${className}`}>{id === "fleet" ? <Fleet /> : id === "dropout" ? <DropoutArt /> : <PatchArt />}</div>;
}

function Fleet() {
  const clock = useClock(FLEET_LOOP, STILL);
  return <FleetArt clock={clock} />;
}
