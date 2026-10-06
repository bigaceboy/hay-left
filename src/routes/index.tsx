import { createFileRoute } from "@tanstack/react-router";
import { HaylineApp } from "@/components/hayline-app";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return <HaylineApp />;
}
