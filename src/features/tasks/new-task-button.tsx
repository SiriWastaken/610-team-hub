"use client";

import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTaskDialog, type TaskDefaults } from "./task-dialog";

export function NewTaskButton({ defaults, label = "New task" }: { defaults?: TaskDefaults; label?: string }) {
  const { newTask } = useTaskDialog();
  return (
    <Button variant="primary" size="sm" onClick={() => newTask(defaults)}>
      <Plus />
      <span className="hidden sm:inline">{label}</span>
    </Button>
  );
}
