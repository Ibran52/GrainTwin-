import { Leaf } from "lucide-react";

export function EmptyState({ text }: { text: string }) {
  return <div className="empty-state"><Leaf size={22} /><p>{text}</p></div>;
}
