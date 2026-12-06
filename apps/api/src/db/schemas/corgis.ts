import { z } from 'zod';
import { corgiBreedSchema } from '@corgi-ai/shared';

export const corgiRowSchema = z.object({
  id: z.string(),
  name: z.string(),
  normalized_name: z.string(),
  breed: corgiBreedSchema.nullable(),
  birth_date: z.string().nullable(),
  description: z.string(),
  image_path: z.string().nullable(),
  created_at: z.date(),
  updated_at: z.date()
});

export const corgiCountRowSchema = z.object({ total: z.number().int() });

export type CorgiRow = z.infer<typeof corgiRowSchema>;
