// A real browser page for the panel's scrollbar checks (#108): the panel's own
// ScrollView, a narrow horizontal tab-strip scroll view and a scrollable dialog,
// in a page where CSS layout, real wheel input and native key scrolling exist.
// The scrollbar style comes from the adapter's UI kit, which the dialog imports.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ScrollView, Text, View } from "react-native";
import { Modal } from "@getpaseo/plugin/client/ui";

function Rows({ id, count }: { id: string; count: number }) {
  return (
    <View id={id}>
      {Array.from({ length: count }, (_, index) => (
        <Text key={index} style={{ height: 18 }}>
          {`Row ${index + 1}`}
        </Text>
      ))}
    </View>
  );
}

function App() {
  // The panel starts short so the check can watch a scrollbar-sized shift when
  // the list grows, then overflows and must still scroll.
  const [grown, setGrown] = useState(false);
  const [dialog, setDialog] = useState(false);
  return (
    <View style={{ padding: 8, gap: 8 }}>
      <ScrollView id="panel" style={{ height: 120, width: 240 }}>
        {grown ? <Rows id="panel-rows" count={40} /> : <View id="panel-short" style={{ height: 24 }} />}
      </ScrollView>
      <ScrollView id="strip" horizontal style={{ width: 160 }} contentContainerStyle={{ flexDirection: "row", gap: 8 }}>
        {Array.from({ length: 20 }, (_, index) => (
          <Text key={index} style={{ width: 60 }}>{`Tab ${index + 1}`}</Text>
        ))}
      </ScrollView>
      <button id="grow" onClick={() => setGrown(true)}>Grow</button>
      <button id="open-dialog" onClick={() => setDialog(true)}>Open dialog</button>
      <Modal title="Panel dialog" open={dialog} onOpenChange={setDialog}>
        <Modal.Content style={{ maxHeight: 160 }}>
          <Rows id="dialog-rows" count={40} />
        </Modal.Content>
      </Modal>
    </View>
  );
}

createRoot(document.getElementById("root")!).render(<App />);
