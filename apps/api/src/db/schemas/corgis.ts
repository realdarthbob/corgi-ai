import { z } from 'zod';
import { corgiBreedSchema } from '@corgi-ai/shared';

export const corgiRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  normalized_name: z.string(),
  breed: corgiBreedSchema.nullable(),
  birth_date: z.string().nullable(),
  description: z.string(),
  created_at: z.date(),
  updated_at: z.date()
});

export type CorgiRow = z.infer<typeof corgiRowSchema>;
