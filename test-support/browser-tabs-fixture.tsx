// A real browser page for the tabs, announcement and reduced-motion checks (#59):
// the adapter's actual TabStrip/TabPanel/ToastHost, not stand-ins.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { TabStrip, TabPanel } from "../client/tabs.tsx";
import { useReducedMotion } from "../client/motion.tsx";
import { ToastHost, useToast } from "@getpaseo/plugin/client/ui";
import { cssVariableTheme } from "./orca-fakes.ts";

// The real panel's theme is CSS variables, so the fixture uses the same values
// a panel receives (#90 fix round 1, originally #93).
const colors = cssVariableTheme.colors;

type Tab = "write-up" | "timeline" | "deliverables";
const tabs: Array<{ id: Tab; label: string; accessibilityLabel?: string }> = [
  { id: "write-up", label: "Write-up" },
  { id: "timeline", label: "Timeline", accessibilityLabel: "Timeline of work" },
  { id: "deliverables", label: "Deliverables" },
];

function MotionProbe() {
  return <span id="reduced-motion">{String(useReducedMotion())}</span>;
}

function App() {
  const [tab, setTab] = useState<Tab>("write-up");
  const [poll, setPoll] = useState(0);
  const toast = useToast();
  return (
    <div>
      <button id="before">Before</button>
      <span id="poll-count">{poll}</span>
      <MotionProbe />
      <TabStrip colors={colors} tabs={tabs} selected={tab} onSelect={(id) => setTab(id as Tab)} idBase="story" />
      <TabPanel idBase="story" selected={tab}>
        <button id="panel-action">Panel action</button>
        <p id="panel-text">Panel {tab}</p>
      </TabPanel>
      <button id="after">After</button>
      <button id="poll" onClick={() => setPoll((count) => count + 1)}>
        Poll
      </button>
      <button id="routine-toast" onClick={() => toast.show("Copied the run recap", { variant: "success" })}>
        Routine
      </button>
      <button id="failure-toast" onClick={() => toast.error("Copying isn't available here")}>
        Failure
      </button>
      <ToastHost />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
