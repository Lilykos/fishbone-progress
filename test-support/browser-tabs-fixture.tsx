// A real browser page for the tabs, announcement and reduced-motion checks (#59):
// the adapter's actual TabStrip/TabPanel/ToastHost, not stand-ins.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { TabStrip, TabPanel } from "../client/tabs.tsx";
import { useReducedMotion } from "../client/motion.tsx";
import { ToastHost, useToast } from "@getpaseo/plugin/client/ui";

const colors = {
  surface0: "#ffffff",
  surface1: "#f4f4f5",
  surface2: "#e4e4e7",
  border: "#d4d4d8",
  foreground: "#18181b",
  foregroundMuted: "#71717a",
  accent: "#2563eb",
  accentForeground: "#ffffff",
  statusSuccess: "#15803d",
  statusWarning: "#b45309",
  statusDanger: "#b91c1c",
};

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
