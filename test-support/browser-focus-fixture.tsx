// A real browser page for the headless focus checks: the adapter's actual Modal
// (not a stand-in), a background control, and a nested second dialog.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Modal } from "@getpaseo/plugin/client/ui";

function App() {
  const [outer, setOuter] = useState(false);
  const [inner, setInner] = useState(false);
  return (
    <>
      <button id="opener" onClick={() => setOuter(true)}>
        Open dialog
      </button>
      <button id="background">Background action</button>
      <Modal title="Outer dialog" open={outer} onOpenChange={setOuter}>
        <Modal.Content>
          <button id="outer-first">Outer first</button>
          <button id="outer-last" onClick={() => setInner(true)}>
            Open inner
          </button>
        </Modal.Content>
      </Modal>
      <Modal title="Inner dialog" open={inner} onOpenChange={setInner}>
        <Modal.Content>
          <input id="inner-field" aria-label="Inner field" />
          <button id="inner-last">Inner last</button>
        </Modal.Content>
      </Modal>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
