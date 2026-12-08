import { z } from "zod";

export const postInputSchema = z.object({
  title: z.string().trim().min(1, "Enter a title").max(200, "The title is too long"),
  body: z.string().trim().min(1, "Enter the text").max(100_000, "The text is too long"),
});
