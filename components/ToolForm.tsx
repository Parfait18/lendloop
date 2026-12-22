"use client";

import { useState, type FormEvent } from "react";
import {
  CATEGORIES,
  CATEGORY_LABELS,
  CONDITIONS,
  CONDITION_LABELS,
  LIMITS,
  type Category,
  type Condition,
} from "@/convex/lib/constants";
import { Button, ErrorText, Input, Select, TextArea } from "./ui";
import { toErrorMessage } from "@/lib/errors";

export type ToolFormValues = { name: string; category: Category; condition: Condition; description: string };

const EMPTY: ToolFormValues = { name: "", category: "power_tools", condition: "good", description: "" };

export default function ToolForm({
  initialValues,
  submitLabel,
  onSubmit,
  onCancel,
  resetOnSuccess = false,
}: {
  initialValues?: ToolFormValues;
  submitLabel: string;
  onSubmit: (values: ToolFormValues) => Promise<unknown>;
  onCancel?: () => void;
  resetOnSuccess?: boolean;
}) {
  const [values, setValues] = useState<ToolFormValues>(
    initialValues
      ? {
          name: initialValues.name,
          category: initialValues.category,
          condition: initialValues.condition,
          description: initialValues.description,
        }
      : EMPTY,
  );
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await onSubmit(values);
      if (resetOnSuccess) setValues(EMPTY);
    } catch (e) {
      setError(toErrorMessage(e));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
        Name
        <Input
          required
          maxLength={LIMITS.toolNameMax}
          value={values.name}
          onChange={(e) => setValues({ ...values, name: e.target.value })}
          placeholder="Cordless drill"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Category
        <Select value={values.category} onChange={(e) => setValues({ ...values, category: e.target.value as Category })}>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_LABELS[c]}
            </option>
          ))}
        </Select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Condition
        <Select
          value={values.condition}
          onChange={(e) => setValues({ ...values, condition: e.target.value as Condition })}
        >
          {CONDITIONS.map((c) => (
            <option key={c} value={c}>
              {CONDITION_LABELS[c]}
            </option>
          ))}
        </Select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
        Short description
        <TextArea
          rows={3}
          maxLength={LIMITS.descriptionMax}
          value={values.description}
          onChange={(e) => setValues({ ...values, description: e.target.value })}
          placeholder="18V, two batteries, comes with a bit set."
        />
      </label>
      {error && (
        <div className="sm:col-span-2">
          <ErrorText>{error}</ErrorText>
        </div>
      )}
      <div className="flex gap-2 sm:col-span-2">
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? "Saving…" : submitLabel}
        </Button>
        {onCancel && (
          <Button type="button" variant="secondary" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}
