import OBR from "@owlbear-rodeo/sdk";
import { listenForDeliveries } from "./obr/integration";

if (OBR.isAvailable) {
  void OBR.onReady(() => {
    const stop = listenForDeliveries();
    window.addEventListener("pagehide", stop, { once: true });
    console.info("Backpack background listener ready.");
  });
}
