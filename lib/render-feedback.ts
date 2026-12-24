export function renderBlockReason(input: {
  refError: string;
  ratioError: boolean;
  promptError: boolean;
  configured: boolean;
  cost: number;
}) {
  if (input.refError) return input.refError;
  if (input.ratioError) return "Choose an aspect ratio supported by this model.";
  if (input.promptError) return "Enter at least 3 characters within the model's prompt limit.";
  if (!input.configured) return "This video model is temporarily unavailable. Choose another model.";
  if (input.cost <= 0) return "Choose a supported resolution, duration and reference combination.";
  return "";
}

export function renderRequestError(status: number, error: unknown, credits: number) {
  if (status === 402) return `Insufficient credits. This scene requires ${credits.toLocaleString()} credits. Add credits, shorten the duration, or choose a lower-cost model.`;
  if (status === 401) return "Your session has expired. Sign in again before generating.";
  if (typeof error === "string" && error.trim()) return error;
  if (status >= 500) return "Unable to confirm the render. Check Review renders before trying again.";
  return "Unable to queue scene. Check your settings and try again.";
}
