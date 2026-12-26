import { BadRequestException, type PipeTransform } from '@nestjs/common';
import type { z } from 'zod';

/** `@Body(valid(schema)) input: z.infer<typeof schema>` */
export const valid = <S extends z.ZodType>(schema: S): PipeTransform<unknown, z.infer<S>> => ({
  transform(value) {
    const parsed = schema.safeParse(value ?? {});
    if (parsed.success) return parsed.data;
    const issues = parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    throw new BadRequestException({
      message: issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join(' / '),
      issues,
    });
  },
});
