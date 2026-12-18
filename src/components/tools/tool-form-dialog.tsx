"use client";

import { useState, type FormEvent } from "react";
import { useMutation } from "convex/react";
import { toast } from "sonner";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  LIMITS,
  TOOL_CATEGORIES,
  TOOL_CONDITIONS,
  type ToolCategory,
  type ToolCondition,
} from "../../../convex/lib/domain";
import { toolInputSchema } from "../../../convex/lib/validation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/errors";

export type ToolFormValues = {
  name: string;
  category: ToolCategory;
  condition: ToolCondition;
  description: string;
  availabilityStatus: "available" | "unavailable";
};

type FieldErrors = Partial<Record<"name" | "category" | "condition" | "description", string>>;

const EMPTY: ToolFormValues = {
  name: "",
  category: "Power Tools",
  condition: "Good",
  description: "",
  availabilityStatus: "available",
};

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="text-sm text-destructive">
      {message}
    </p>
  );
}

/**
 * Create or edit a listing. Uses the SAME Zod schema as the backend for
 * instant feedback; the backend still validates independently.
 */
export function ToolFormDialog({
  open,
  onOpenChange,
  toolId,
  initial,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  toolId?: Id<"tools">;
  initial?: ToolFormValues;
}) {
  const create = useMutation(api.tools.create);
  const update = useMutation(api.tools.update);
  const [values, setValues] = useState<ToolFormValues>(initial ?? EMPTY);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [saving, setSaving] = useState(false);
  const editing = !!toolId;

  function set<K extends keyof ToolFormValues>(key: K, value: ToolFormValues[K]) {
    setValues((v) => ({ ...v, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = toolInputSchema.safeParse(values);
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as keyof FieldErrors;
        next[key] ??= issue.message;
      }
      setErrors(next);
      return;
    }
    setSaving(true);
    try {
      if (editing) {
        await update({ toolId, ...parsed.data, availabilityStatus: values.availabilityStatus });
        toast.success("Listing updated.");
      } else {
        await create(parsed.data);
        toast.success("Your tool is now listed!");
        setValues(EMPTY);
      }
      onOpenChange(false);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !saving && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit listing" : "List a tool"}</DialogTitle>
            <DialogDescription>
              Only your first name is shown to other members. Your email is never shared.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <Label htmlFor="tool-name">Tool name</Label>
            <Input
              id="tool-name"
              value={values.name}
              maxLength={LIMITS.toolNameMax}
              onChange={(e) => set("name", e.target.value)}
              placeholder="e.g. Cordless drill"
              aria-invalid={!!errors.name}
              aria-describedby={errors.name ? "tool-name-error" : undefined}
              autoFocus
            />
            <FieldError id="tool-name-error" message={errors.name} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="tool-category">Category</Label>
              <Select value={values.category} onValueChange={(v) => set("category", v as ToolCategory)}>
                <SelectTrigger id="tool-category" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TOOL_CATEGORIES.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError id="tool-category-error" message={errors.category} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tool-condition">Condition</Label>
              <Select value={values.condition} onValueChange={(v) => set("condition", v as ToolCondition)}>
                <SelectTrigger id="tool-condition" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TOOL_CONDITIONS.map((c) => (
                    <SelectItem key={c} value={c}>
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldError id="tool-condition-error" message={errors.condition} />
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="tool-description">Description</Label>
              <span className="text-xs text-muted-foreground tabular-nums">
                {values.description.length}/{LIMITS.descriptionMax}
              </span>
            </div>
            <Textarea
              id="tool-description"
              rows={4}
              value={values.description}
              maxLength={LIMITS.descriptionMax}
              onChange={(e) => set("description", e.target.value)}
              placeholder="What's included? Anything borrowers should know?"
              aria-invalid={!!errors.description}
              aria-describedby={errors.description ? "tool-description-error" : undefined}
            />
            <FieldError id="tool-description-error" message={errors.description} />
          </div>

          {editing && (
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <Label htmlFor="tool-available">Available to borrow</Label>
                <p className="text-sm text-muted-foreground">Turn off to pause new requests.</p>
              </div>
              <Switch
                id="tool-available"
                checked={values.availabilityStatus === "available"}
                onCheckedChange={(on) => set("availabilityStatus", on ? "available" : "unavailable")}
              />
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" size="lg" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" size="lg" disabled={saving}>
              {saving ? "Saving…" : editing ? "Save changes" : "List tool"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
