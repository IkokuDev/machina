import { z } from "zod";

/** Query filter for the background-jobs console. */
export const jobsQuerySchema = z.object({
  status: z
    .enum(["PENDING", "RUNNING", "SUCCEEDED", "FAILED", "DEAD_LETTER", "CANCELLED"])
    .optional(),
  type: z.string().min(1).max(120).optional(),
  queue: z.string().min(1).max(60).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export type JobsQuery = z.infer<typeof jobsQuerySchema>;
