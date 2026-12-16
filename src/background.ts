import OBR from "@owlbear-rodeo/sdk";
import { listenForAdminCommands } from "./obr/integration";

if (OBR.isAvailable) {
  void OBR.onReady(() => {
    const stopListening = listenForAdminCommands(() => undefined);
    window.addEventListener("pagehide", stopListening, { once: true });
    console.info("Backpack background listener ready.");
  });
}
