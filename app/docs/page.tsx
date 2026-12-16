import type { Metadata } from "next";
import { KiteDocsClient } from "@/components/docs/KiteDocsClient";

export const metadata: Metadata = {
  title: "Kite Docs — Complete Guide, Features & Setup",
  description:
    "Complete documentation for Kite: AI Workspace Agent, My Day, My Flo Study Studio, ProWrite, My Journey, Gemini Web Two-Way Sync, Canvas LMS, Obsidian, macOS Widgets, and MCP.",
};

export default function DocsPage() {
  return <KiteDocsClient />;
}
