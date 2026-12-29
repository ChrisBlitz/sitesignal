import { z } from "zod";

export const profileSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(200, "Use 200 characters or fewer."),
});
