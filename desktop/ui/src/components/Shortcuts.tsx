import { Kbd, Modal, Button } from "./ui";

const ROWS: [string[], string][] = [
  [["Ctrl", "K"], "Command palette"],
  [["N"], "New session"],
  [["C"], "Run a command"],
  [["G", "H"], "Go to Home"],
  [["G", "S"], "Go to Sessions"],
  [["G", "J"], "Go to Jobs"],
  [["G", "D"], "Go to Devices"],
  [["G", "L"], "Go to Loom"],
  [["B"], "Switch Jobs between list and board"],
  [["Ctrl", "B"], "Show or hide the sidebar"],
  [["Esc"], "Close a panel or dialog"],
];

export function Shortcuts({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose} width={420} footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <ul className="space-y-2">
        {ROWS.map(([keys, what]) => (
          <li key={what} className="flex items-center justify-between">
            <span>{what}</span>
            <span className="flex gap-1">{keys.map((k) => <Kbd key={k}>{k}</Kbd>)}</span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
