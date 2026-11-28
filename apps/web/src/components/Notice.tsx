import { X } from "lucide-react";
import "../styles/feedback.css";

export interface NoticeMessage {
  tone: "success" | "error";
  text: string;
}

export function Notice({ notice, onDismiss }: { notice: NoticeMessage | undefined; onDismiss: () => void }) {
  if (!notice) return null;
  return (
    <div className={`app-notice ${notice.tone}`} role={notice.tone === "error" ? "alert" : "status"}>
      <span>{notice.text}</span>
      <button className="icon-button" onClick={onDismiss} aria-label="Dismiss message">
        <X size={15} />
      </button>
    </div>
  );
}
