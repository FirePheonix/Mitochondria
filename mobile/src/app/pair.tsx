// Pairing is part of the welcome; this address stays for links to it.
import { Redirect } from "expo-router";

export default function Pair() {
  return <Redirect href={{ pathname: "/welcome", params: { step: "connect" } }} />;
}
